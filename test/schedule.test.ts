import assert from "node:assert/strict";
import { test } from "node:test";
import { isWednesdayContentAllowed, isWednesdaySomewhere } from "../src/schedule.ts";

const at = (iso: string) => new Date(iso);

test("Wednesday lasts from UTC+14 to UTC-12", () => {
    // 2026-12-23 is a Wednesday
    assert.equal(isWednesdaySomewhere(at("2026-12-22T09:59:59Z")), false);
    assert.equal(isWednesdaySomewhere(at("2026-12-22T10:00:00Z")), true);
    assert.equal(isWednesdaySomewhere(at("2026-12-23T12:00:00Z")), true);
    assert.equal(isWednesdaySomewhere(at("2026-12-24T11:59:59Z")), true);
    assert.equal(isWednesdaySomewhere(at("2026-12-24T12:00:00Z")), false);
});

test("a link added later is fine if the post was created on a Wednesday", () => {
    assert.equal(isWednesdayContentAllowed(at("2026-12-23T12:00:00Z"), at("2026-12-26T12:00:00Z")), true);
    assert.equal(isWednesdayContentAllowed(at("2026-12-24T11:00:00Z"), at("2026-12-24T13:00:00Z")), true);
});

test("a link added on another day to a post from another day is not", () => {
    assert.equal(isWednesdayContentAllowed(at("2026-12-21T12:00:00Z"), at("2026-12-26T12:00:00Z")), false);
});

test("a link added on a Wednesday is fine, as before", () => {
    assert.equal(isWednesdayContentAllowed(at("2026-12-21T12:00:00Z"), at("2026-12-23T12:00:00Z")), true);
});
