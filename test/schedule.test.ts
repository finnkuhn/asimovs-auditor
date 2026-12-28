import assert from "node:assert/strict";
import { test } from "node:test";
import { isContentAllowed, isDayAllowed, isTimeZone, parseDays } from "../src/schedule.ts";

const at = (iso: string) => new Date(iso);
const allowed = (days: string, iso: string, timeZone = "UTC") => isDayAllowed(parseDays(days).days!, at(iso), timeZone);
// 2026-12-23 is a Wednesday

test("anywhere: Wednesday lasts from UTC+14 to UTC-12", () => {
    for (const [iso, expected] of [["2026-12-22T09:59:59Z", false], ["2026-12-22T10:00:00Z", true], ["2026-12-23T12:00:00Z", true],
        ["2026-12-24T11:59:59Z", true], ["2026-12-24T12:00:00Z", false]] as const) {
        assert.equal(allowed("Wednesday", iso, "anywhere"), expected, iso);
    }
});

test("a time zone uses its own date", () => {
    assert.equal(allowed("Wednesday", "2026-12-22T23:30:00Z", "Europe/Berlin"), true);
    assert.equal(allowed("Wednesday", "2026-12-22T23:30:00Z", "America/New_York"), false);
    assert.deepEqual(["Europe/Berlin", "UTC", "Anywhere", "Mars/Base", ""].map(isTimeZone), [true, true, true, false, false]);
});

test("weekdays: short names, plurals, lists and ranges over the weekend", () => {
    for (const days of ["wed", "Wednesdays", "Mon, Wed", "Tuesday and Wednesday", "Mon-Fri", "Monday to Thursday", "Tue – Thu", "Mon\nWed"]) {
        assert.equal(allowed(days, "2026-12-23T12:00:00Z"), true, days);
    }
    for (const days of ["Friday to Monday", "Thursday, Friday"]) assert.equal(allowed(days, "2026-12-23T12:00:00Z"), false, days);
    assert.equal(allowed("Friday to Monday", "2026-12-27T12:00:00Z"), true);
});

test("dates, days of the month, and ranges over New Year", () => {
    assert.equal(allowed("12-24 to 12-26", "2026-12-26T23:00:00Z"), true);
    assert.equal(allowed("12-24 to 12-26", "2026-12-27T00:00:00Z"), false);
    assert.equal(allowed("12-20 to 01-05", "2027-01-03T12:00:00Z"), true);
    assert.equal(allowed("2026-12-23", "2027-12-23T12:00:00Z"), false);
    assert.equal(allowed("1st, 15th", "2026-12-15T12:00:00Z"), true);
});

test("empty means not set, never means no day", () => {
    assert.equal(parseDays(" ").days, undefined);
    assert.equal(allowed("never", "2026-12-23T12:00:00Z"), false);
});

test("what can't be understood is reported and never turns into a rule", () => {
    for (const days of ["Mittwoch", "13-01", "02-30", "32nd", "12-24 to Friday", "2026-12-24 to 12-26", "2026-12-26 to 2026-12-24", "a to b to c", "we"]) {
        assert.deepEqual([parseDays(days).days, parseDays(days).invalid.length], [undefined, 1], days);
    }
});

test("content added later is fine if the post was created on an allowed day, or if today is one", () => {
    const { days } = parseDays("Wednesday");
    const check = (created: string, now: string) => isContentAllowed(days!, at(created), at(now), "anywhere");
    assert.equal(check("2026-12-23T12:00:00Z", "2026-12-26T12:00:00Z"), true);
    assert.equal(check("2026-12-21T12:00:00Z", "2026-12-23T12:00:00Z"), true);
    assert.equal(check("2026-12-21T12:00:00Z", "2026-12-26T12:00:00Z"), false);
});
