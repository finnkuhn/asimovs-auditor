import assert from "node:assert/strict";
import { test } from "node:test";
import { ORIGINAL_TEXTS, REASON_DEFAULTS, SETTINGS, TEXT_DEFAULTS, changedSettings, loadSettings } from "../src/settings.ts";
import { settingDefaults } from "./harness.ts";

const load = (saved: Record<string, unknown>, subreddit = "selfhosted") => loadSettings({ getAll: async () => saved }, subreddit);
const DEFAULTS = settingDefaults(SETTINGS);

test("a changed message is used the next time the settings are loaded", async () => {
    assert.equal((await load({})).texts.projectTooNewMsg, ORIGINAL_TEXTS.projectTooNewMsg);
    assert.equal((await load({ projectTooNewMsg: "Removed: the project is too new." })).texts.projectTooNewMsg, "Removed: the project is too new.");
});

test("both default messages contain a phrase that Asimov's Awards looks for", () => {
    assert.ok(ORIGINAL_TEXTS.projectTooNewMsg!.includes("New Project Megathread"));
    assert.ok(TEXT_DEFAULTS.projectTooNewMsg.includes("the project is too new"));
});

test("exempt lists have defaults, can be changed and can be emptied", async () => {
    const defaults = await load({});
    assert.deepEqual([defaults.exemptUsernames, defaults.exemptFlairs], [["asimovs-awards"], ["Asimov's Apps"]]);
    assert.deepEqual((await load({ exemptUsernames: "a, b ,", exemptFlairs: "X" })).exemptUsernames, ["a", "b"]);
    assert.deepEqual((await load({ exemptFlairs: "" })).exemptFlairs, []);
});

test("r/selfhosted keeps its own setup, whether or not the settings were saved", async () => {
    for (const saved of [{}, DEFAULTS]) {
        const config = await load(saved, "SelfHosted");
        assert.equal(config.active, true);
        assert.equal(config.texts.wednesdayExceptionMsg, ORIGINAL_TEXTS.wednesdayExceptionMsg);
        assert.deepEqual(config.reasons, REASON_DEFAULTS);
        assert.equal(config.reasonLink, REASON_DEFAULTS.reasonWednesday);
        assert.equal(config.flairRules.length, 1);
    }
});

test("other subreddits start turned off and get nothing that belongs to r/selfhosted", async () => {
    for (const saved of [{}, DEFAULTS]) {
        const config = await load(saved, "example");
        assert.equal(config.active, false);
        assert.deepEqual([...new Set([...Object.values(config.reasons), config.reasonLink])], [""]);
        for (const text of Object.values(config.texts)) assert.doesNotMatch(text, /selfhosted|\{(subreddit|hours|months)\}/i);
        assert.match(config.texts.aiQuestionAsk, /posting to r\/example/);
    }
    assert.equal((await load({ botActive: ["on"] }, "example")).active, true);
    assert.equal((await load({ botActive: ["off"] })).active, false);
});

test("the default question matches what happens to the post", async () => {
    const question = async (aiMode: string) => (await load({ ...DEFAULTS, aiMode: [aiMode] }, "example")).texts.aiQuestionAsk;
    assert.match(await question("remove"), /temporarily removed/);
    assert.match(await question("keep"), /^(?!.*temporarily removed).*within 3 hours/);
    assert.doesNotMatch(await question("ask"), /removed/);
});

test("rules without flairs or days are off", async () => {
    const rules = async (saved: object) => (await load({ ...DEFAULTS, ...saved }, "example")).flairRules.length;
    assert.equal(await rules({ flair2Flairs: "Meme", flair2Days: "Friday" }), 2);
    assert.equal(await rules({ flair2Flairs: "Meme" }), 1);
    assert.equal(await rules({ flair2Days: "Friday" }), 1);
    assert.equal(await rules({ wednesdayFlairDays: "" }), 0);
});

test("setting names are unique and every default is valid", () => {
    const fields = (list: any[]): any[] => list.flatMap(f => f.type === "group" ? fields(f.fields) : [f]);
    const names = fields(SETTINGS).map(f => f.name);
    assert.equal(new Set(names).size, names.length);
    for (const field of fields(SETTINGS)) assert.equal(field.onValidate?.({ value: field.defaultValue }), undefined, field.name);
});

test("changed settings are recognized, whatever format they're saved in", () => {
    assert.deepEqual(changedSettings({}), []);
    assert.deepEqual(changedSettings({ ...DEFAULTS, botActive: ["auto"], projectHosts: ["Codeberg", "GitHub", "GitLab"] }), []);
    assert.deepEqual(changedSettings({ ...DEFAULTS, aiMode: ["ask"], minRepoAgeMonths: 6 }).sort(), ["aiMode", "minRepoAgeMonths"]);
});
