import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { validateSetting } from "../src/settings.ts";
import { settingsConfig } from "../tools/settings.ts";
import { loadApp } from "./harness.ts";

const config = JSON.parse(readFileSync("devvit.json", "utf8"));

test("the settings page in devvit.json is up to date (if not, run: npm run settings)", () => {
    assert.deepEqual(config.settings, JSON.parse(JSON.stringify(settingsConfig())));
});

test("devvit.json has an address for every trigger and job, and no others", async () => {
    const app = await loadApp();
    assert.deepEqual(config.triggers, Object.fromEntries(Object.keys(app.triggers).map(name => [name, `/internal/triggers/${name}`])));
    assert.deepEqual(config.scheduler.tasks, Object.fromEntries(Object.keys(app.jobs).map(name => [name, { endpoint: `/internal/jobs/${name}` }])));
});

test("settings are checked when a moderator saves them", () => {
    assert.equal(validateSetting("wednesdayFlairDays", "Friday to Sunday"), undefined);
    assert.match(validateSetting("wednesdayFlairDays", "Freitag")!, /Freitag/);
    assert.match(validateSetting("aiQuestionAsk", " ")!, /empty/);
    assert.match(validateSetting("minRepoAgeMonths", 99)!, /0 to 36/);
    assert.equal(validateSetting("unknown", "x"), undefined);
});
