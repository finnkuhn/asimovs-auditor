import assert from "node:assert/strict";
import { test } from "node:test";
import { isNoAiAnswer } from "../src/answers.ts";
import { fillIn, hasFlair, hasLinkTo, plainFlair } from "../src/match.ts";

test("flairs match by part of their text or by template ID", () => {
    assert.equal(hasFlair({ text: ":x: Meme Monday" }, ["meme"]), true);
    assert.equal(hasFlair({ text: "Renamed", templateId: "abc" }, ["ABC"]), true);
    assert.equal(hasFlair({ text: "Release" }, ["meme", ""]), false);
    assert.equal(hasFlair(undefined, ["meme"]), false);
});

test("links match by address, not by similar ones", () => {
    const links = ["example.com", "https://www.shop.net/deals"];
    for (const text of ["example.com", "[x](https://www.example.com/a)", "see example.com.", "http://shop.net/deals/1", "https://example\\.com"]) {
        assert.equal(hasLinkTo(text, links), true, text);
    }
    for (const text of ["notexample.com", "sub.example.com", "example.com.evil.net", "example.community", "shop.net/other", ""]) {
        assert.equal(hasLinkTo(text, links), false, text);
    }
    assert.equal(hasLinkTo("anything", [""]), false);
});

test("messages are filled in, and unknown names stay", () => {
    assert.equal(fillIn("{days} {other} {constructor}", { days: "$& Friday" }), "$& Friday {other} {constructor}");
});

test("a flair can't add links or formatting to a message", () => {
    assert.equal(plainFlair("[click](https://evil.example) **now**\n# x"), "clickevil.example now x");
});

test("a subreddit's own answers count as No AI, but only as a whole", () => {
    assert.equal(isNoAiAnswer("Keine KI!", ["keine ki"]), true);
    assert.equal(isNoAiAnswer("**Без ИИ**", ["без ии"]), true);
    assert.equal(isNoAiAnswer("Keine KI, außer für die README", ["keine ki"]), false);
    assert.equal(isNoAiAnswer("!!!", ["???"]), false);
    assert.equal(isNoAiAnswer("No AI"), true);
});
