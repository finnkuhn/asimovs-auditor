import assert from "node:assert/strict";
import { test } from "node:test";
import { loadApp, makeWorld, settingDefaults } from "./harness.ts";

const app = await loadApp();
const FRIDAY = "2026-12-25T12:00:00Z";
const WEDNESDAY = "2026-12-23T12:00:00Z";
const repoCreatedAt = { "/new": "2026-12-01T00:00:00Z", "/old": "2020-01-01T00:00:00Z" };
const world = (settings: object, post: object = {}, subreddit = "example") => makeWorld(app, {
    subreddit, createdAt: FRIDAY, repoCreatedAt, settings: { ...settingDefaults(app.settings), botActive: ["on"], ...settings }, ...post,
});
const did = (w: { log: string[] }, what: string) => w.log.some(line => line.startsWith(what));
const APP_LINK = "https://apps.apple.com/app/id1";

test("does nothing in a new subreddit until it's turned on", async () => {
    const w = world({ botActive: ["auto"] }, { body: `github.com/a/new ${APP_LINK}` });
    await w.submit();
    await w.edit("github.com/b/new");
    assert.deepEqual(w.log, []);
});

test("an app store link added later: fine for a Wednesday post, removed for others", async () => {
    for (const [createdAt, removed] of [[WEDNESDAY, false], [FRIDAY, true]] as const) {
        const w = world({ enableAiQuestion: false }, { createdAt }, "selfhosted");
        await w.submit();
        (await import("node:test")).mock.timers.setTime(new Date("2026-12-28T12:00:00Z").getTime());
        await w.edit(APP_LINK);
        assert.equal(did(w, "post.remove"), removed, createdAt);
    }
});

test("each flair rule has its own days, message and removal reason", async () => {
    const settings = {
        flair2Flairs: "Meme", flair2Days: "Saturday, Sunday", flair2Reason: "Weekend only", flair2Message: "{flair}: only {days} in r/{subreddit}",
        flair3Flairs: "Showcase", flair3Days: "Friday", dayTimeZone: "UTC",
    };
    const reasons = [{ id: "r1", title: "Weekend Only" }];
    const meme = world(settings, { flair: { text: "Meme" }, reasons });
    await meme.submit();
    assert.ok(did(meme, "comment Meme: only Saturday, Sunday in r/example"));
    assert.ok(meme.log.some(line => line.startsWith("post.addRemovalNote") && line.includes('"r1"') && line.includes("Not Saturday, Sunday,")));

    const showcase = world({ ...settings, enableAiQuestion: false }, { flair: { text: "Showcase" } });
    await showcase.submit();
    assert.equal(did(showcase, "post.remove"), false);
});

test("a removal reason that doesn't exist becomes a mod note", async () => {
    const w = world({ reasonRepoTooNew: "Nope" }, { body: "github.com/a/new" });
    await w.submit();
    assert.ok(did(w, "post.remove") && did(w, "modnote") && !did(w, "post.addRemovalNote"));
});

test("new projects: sites, allowed days and flairs can be chosen", async () => {
    const removed = async (settings: object, post: object) => {
        const w = world({ enableAiQuestion: false, ...settings }, post);
        await w.submit();
        return did(w, "post.remove");
    };
    const body = "github.com/a/new";
    assert.equal(await removed({}, { body }), true);
    assert.equal(await removed({ projectHosts: ["GitLab"] }, { body }), false);
    assert.equal(await removed({ projectDays: "Friday" }, { body }), false);
    assert.equal(await removed({ projectDays: "Monday" }, { body }), true);
    assert.equal(await removed({ projectSkipFlairs: "Beta" }, { body, flair: { text: "Beta" } }), false);
});

test("AI question with the post staying up", async () => {
    const answered = world({ aiMode: ["keep"] });
    await answered.submit();
    await answered.answer("I used it for tests");
    await answered.run("ai_answer_timeout");
    assert.equal(did(answered, "post.remove") || did(answered, "post.approve"), false);

    const ignored = world({ aiMode: ["keep"] });
    await ignored.submit();
    assert.equal(did(ignored, "post.remove"), false);
    await ignored.run("ai_answer_timeout");
    assert.equal(did(ignored, "post.remove"), true);

    const approved = world({ aiMode: ["keep"] });
    await approved.submit();
    await approved.post.approve(); // by a moderator
    await approved.run("ai_answer_timeout");
    assert.equal(did(approved, "post.remove"), false);

    const ask = world({ aiMode: ["ask"] });
    await ask.submit();
    assert.ok(did(ask, "comment ") && !did(ask, "job ai_answer_timeout") && !did(ask, "post.remove"));
});

test("AI question only for some flairs, with own answers and visible replies", async () => {
    const asks = async (settings: object, text: string) => {
        const w = world(settings, { flair: { text } });
        await w.submit();
        return did(w, "comment ");
    };
    assert.deepEqual([await asks({ aiOnlyFlairs: "Release" }, "Release"), await asks({ aiOnlyFlairs: "Release" }, "Help")], [true, false]);
    assert.deepEqual([await asks({ aiSkipFlairs: "Help" }, "Release"), await asks({ aiSkipFlairs: "Help" }, "Help")], [true, false]);

    const w = world({ noAiAnswers: "Keine KI\nOhne KI", hideNoAiReply: false });
    await w.submit();
    await w.answer("Ohne KI.");
    assert.ok(w.log.some(line => line.includes("no AI was used")) && did(w, "post.approve") && did(w, "t1_2.approve") && !did(w, "t1_2.remove"));
});

const DENIED = "7 PERMISSION_DENIED: cannot remove content protected by an admin takedown";

test("queue: ignores the reports of a takedown that can't be removed, and only tries once", async () => {
    const w = world({}, { category: "content_takedown", failures: { remove: [DENIED, DENIED] } });
    await w.cleanQueue();
    await w.cleanQueue();
    assert.deepEqual(w.log, ["post.remove failed", "post.ignoreReports"]);
});

test("queue: other errors are tried again next time, and normal posts stay", async () => {
    const failing = world({}, { category: "content_takedown", failures: { remove: ["5 NOT_FOUND"] } });
    await failing.cleanQueue();
    await failing.cleanQueue();
    assert.deepEqual(failing.log, ["post.remove failed", "post.remove"]);

    const filtered = world({}, { category: "reddit" });
    await filtered.cleanQueue();
    assert.deepEqual(filtered.log, []);
});

test("no answer in time: leaves a post alone that Reddit took down", async () => {
    const w = world({}, { category: "reddit" });
    await w.submit();
    w.post.removedByCategory = "content_takedown";
    const before = w.log.length;
    await w.run("ai_answer_timeout");
    assert.deepEqual(w.log.slice(before), ["run ai_answer_timeout"]);
});

test("a dropped connection is tried again", async () => {
    const w = world({}, { failures: { remove: ["2 UNKNOWN: read: connection reset by peer"] } });
    await w.submit();
    assert.deepEqual(w.log.filter(line => line.startsWith("post.remove")), ["post.remove failed", "post.remove"]);
});
