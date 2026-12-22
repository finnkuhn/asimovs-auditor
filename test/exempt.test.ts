import assert from "node:assert/strict";
import { test } from "node:test";
import { exemptionReason, isAppAccount, type PostFacts } from "../src/exempt.ts";

const FLAIR_ID = "0a1b2c3d-1111-2222-3333-444455556666";
const RULES = { exemptUsernames: ["asimovs-awards"], exemptFlairs: ["Asimov's Apps", FLAIR_ID] };
const isExempt = (post: Partial<PostFacts>, rules = RULES) => exemptionReason({ authorName: "some_user", ...post }, rules) !== undefined;

test("posts by apps are exempt, whether the type is a number or a name", () => {
    for (const accountType of [3, "3", "ACCOUNT_TYPE_APP", "app"]) {
        assert.equal(isExempt({ authorName: "another-app", accountType }), true, String(accountType));
    }
});

test("other account types are not apps", () => {
    for (const accountType of [undefined, null, "", 0, 1, 2, 4, 5, 6, -1, "ACCOUNT_TYPE_USER", "UNRECOGNIZED"]) {
        assert.equal(isAppAccount(accountType), false, String(accountType));
    }
});

test("AutoModerator is exempt, even with empty settings", () => {
    const none = { exemptUsernames: [], exemptFlairs: [] };
    assert.equal(isExempt({ authorName: "AutoModerator" }, none), true);
    assert.equal(isExempt({ authorName: "AutoModerator", accountType: 1 }, none), true);
});

test("exempt usernames work without an account type, in any case and with u/", () => {
    assert.equal(isExempt({ authorName: "asimovs-awards" }), true);
    assert.equal(isExempt({ authorName: "Asimovs-Awards", accountType: 0 }), true);
    assert.equal(isExempt({ authorName: "asimovs-awards" }, { exemptUsernames: ["/u/Asimovs-Awards"], exemptFlairs: [] }), true);
    assert.equal(isExempt({ authorName: "asimovs-awards-fan" }), false);
});

test("exempt flairs match by name, with both apostrophes on either side", () => {
    for (const flairText of ["Asimov's Apps", "Asimov’s Apps", " asimov's apps "]) {
        assert.equal(isExempt({ flairText }), true, flairText);
        assert.equal(isExempt({ flairText }, { exemptUsernames: [], exemptFlairs: ["Asimov’s Apps"] }), true, flairText);
    }
});

test("exempt flairs match by template ID", () => {
    assert.equal(isExempt({ flairText: "Renamed", flairTemplateId: FLAIR_ID.toUpperCase() }), true);
});

test("only the whole flair name counts", () => {
    assert.equal(isExempt({ flairText: "Not Asimov's Apps" }), false);
    assert.equal(isExempt({ flairText: "Asimov" }), false);
});

test("normal users are not exempt, with or without an account type or flair", () => {
    assert.equal(isExempt({}), false);
    assert.equal(isExempt({ accountType: 1 }), false);
    assert.equal(isExempt({ accountType: "ACCOUNT_TYPE_USER", flairText: "Release", flairTemplateId: "x" }), false);
    assert.equal(isExempt({ flairText: "", flairTemplateId: "" }, { exemptUsernames: [""], exemptFlairs: [""] }), false);
    assert.equal(isExempt({ authorName: undefined }, { exemptUsernames: [""], exemptFlairs: [] }), false);
});
