import assert from "node:assert/strict";
import { test } from "node:test";
import { TEXT_DEFAULTS, loadSettings } from "../src/settings.ts";

test("a changed message is used the next time the settings are loaded", async () => {
    const saved: Record<string, unknown> = {};
    const settings = { getAll: async () => ({ ...saved }) };
    assert.equal((await loadSettings(settings)).texts.projectTooNewMsg, TEXT_DEFAULTS.projectTooNewMsg);
    saved.projectTooNewMsg = "Removed: the project is too new.";
    assert.equal((await loadSettings(settings)).texts.projectTooNewMsg, "Removed: the project is too new.");
});

test("the default message contains a phrase that Asimov's Awards looks for", () => {
    assert.ok(TEXT_DEFAULTS.projectTooNewMsg.includes("New Project Megathread"));
});

test("exempt lists have defaults, can be changed and can be emptied", async () => {
    const load = (saved: Record<string, unknown>) => loadSettings({ getAll: async () => saved });
    const defaults = await load({});
    assert.deepEqual([defaults.exemptUsernames, defaults.exemptFlairs], [["asimovs-awards"], ["Asimov's Apps"]]);
    assert.deepEqual((await load({ exemptUsernames: "a, b ,", exemptFlairs: "X" })).exemptUsernames, ["a", "b"]);
    assert.deepEqual((await load({ exemptFlairs: "" })).exemptFlairs, []);
});
