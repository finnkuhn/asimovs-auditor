// Draws the example comments in the README from the bot's default messages. Needs macOS with Chrome.
// Run: node --experimental-strip-types docs/examples/render.ts
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fillIn } from "../../src/match.ts";
import { TEXT_DEFAULTS } from "../../src/settings.ts";

const text = (message: string) => fillIn(message, { subreddit: "example", hours: "3", months: "3", flair: "Meme", days: "Saturday, Sunday" })
    .replace(/&/g, "&amp;").replace(/</g, "&lt;");
interface Comment { by: string, bot?: boolean, body: string, locked?: boolean, reply?: Comment }
const comment = (c: Comment): string => `
  <div class="comment">
    <div class="avatar ${c.bot ? "bot" : ""}"></div>
    <div><p class="by"><b>${c.by}</b>${c.bot ? `<span class="tag">APP</span><span class="mod">MOD</span>` : `<span class="op">OP</span>`}${c.locked ? "<i>Locked</i>" : ""}</p>
    <p>${c.body}</p>${c.reply ? comment(c.reply) : ""}</div>
  </div>`;
const bot = (body: string, more: Partial<Comment> = {}): Comment => ({ by: "asimovs-auditor", bot: true, body: text(body), ...more });

const EXAMPLES: Record<string, { title: string, flair: string, status: string, kind: string, comment: Comment }> = {
    "question": { title: "I built a recipe manager for my family", flair: "Release", status: "Removed until answered", kind: "wait", comment: bot(TEXT_DEFAULTS.aiQuestionAsk) },
    "answered": { title: "I built a recipe manager for my family", flair: "Release", status: "Approved", kind: "good", comment: bot(TEXT_DEFAULTS.aiQuestionAnswered, { locked: true, reply: { by: "breadcrumbs42", body: "I used it to write the tests and to fix my English in the docs. The rest is mine.", locked: true } }) },
    "too-new": { title: "Uptime monitor I made this weekend", flair: "Release", status: "Removed", kind: "bad", comment: bot(TEXT_DEFAULTS.projectTooNewMsg, { locked: true }) },
    "wrong-day": { title: "My server rack, day 1 vs. day 365", flair: "Meme", status: "Removed", kind: "bad", comment: bot(TEXT_DEFAULTS.wednesdayExceptionMsg, { locked: true }) },
};
const HEIGHTS: Record<string, number> = { "question": 324, "answered": 294, "too-new": 270, "wrong-day": 270 };

const page = (e: (typeof EXAMPLES)[string]) => `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; } body { width: 780px; padding: 28px 32px; background: #fff; color: #0f1a1c; font: 17px/1.5 -apple-system, sans-serif; }
  h1 { font-size: 25px; line-height: 1.25; margin-bottom: 12px; } .head { display: flex; gap: 10px; padding-bottom: 20px; margin-bottom: 20px; border-bottom: 1px solid #0000001a; font-size: 14px; font-weight: 600; }
  .head span { padding: 4px 12px; border-radius: 20px; background: #e5ebee; } .head .good { background: #0a7a43; color: #fff; } .head .bad { background: #fbe3e1; color: #a3231c; } .head .wait { background: #fff0cf; color: #7a4d00; }
  .comment { display: grid; grid-template-columns: 36px 1fr; gap: 12px; } .comment .comment { margin-top: 18px; } .avatar { width: 36px; height: 36px; border-radius: 50%; background: #c9d5da; }
  .bot { background: #1d3f8f; border: 7px solid #ff9d5c; } .by { display: flex; align-items: center; gap: 8px; font-size: 14px; margin-bottom: 4px; } .by i { color: #576f76; margin-left: auto; }
  .by span { font-size: 11px; font-weight: 700; } .tag { background: #e5ebee; border-radius: 4px; padding: 1px 6px; } .mod { color: #0a7a43; } .op { color: #0b5bd3; }
</style><h1>${e.title}</h1><div class="head"><span>${e.flair}</span><span class="${e.kind}">${e.status}</span></div>${comment(e.comment)}`;

const temp = mkdtempSync(path.join(tmpdir(), "examples-"));
// Chrome sometimes doesn't quit by itself, so it's stopped once the picture is there
await Promise.all(Object.entries(EXAMPLES).map(async ([name, example]) => {
    const [file, picture] = [path.join(temp, `${name}.html`), path.join(import.meta.dirname, `${name}.png`)];
    writeFileSync(file, page(example));
    rmSync(picture, { force: true });
    const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=2",
        `--user-data-dir=${temp}/chrome-${name}`, `--window-size=780,${HEIGHTS[name]}`, `--screenshot=${picture}`, file], { stdio: "ignore" });
    for (let i = 0; i < 100 && !(existsSync(picture) && statSync(picture).size > 0); i++) await new Promise(resolve => setTimeout(resolve, 200));
    await new Promise(resolve => setTimeout(resolve, 500));
    chrome.kill();
}));
rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
