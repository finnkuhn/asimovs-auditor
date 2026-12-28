// Asimov's Auditor: moderation bot, made for r/selfhosted and set up for other subreddits in its settings. Every push to main that touches the app is published
// to Devvit automatically by .github/workflows/publish.yml.
import { Devvit, type Comment, type Post, type RedditAPIClient, type TriggerContext } from "@devvit/public-api";
import { Scope } from "@devvit/protos";
import { detectUnrenderedMarkdown, isUnrenderedMarkdown } from "./lowEffort";
import { isNoAiAnswer } from "./answers";
import { exemptionReason } from "./exempt";
import { fillIn, hasFlair, hasLinkTo, plainFlair, unescapeMarkdown } from "./match";
import { ANYWHERE, isContentAllowed, type Days } from "./schedule";
import { LINK_DEFAULTS, SETTINGS, loadSettings, type AppSettings, type RepoHost } from "./settings";

Devvit.configure({
    redditAPI: true,
    userActions: { scopes: [Scope.SUBMIT_COMMENT] },
    http: true,
    redis: true,
});

// Mod-editable settings: switches, limits, removal reasons and every message the bot posts (see settings.ts)
Devvit.addSettings(SETTINGS);

// The handlers' context, minus the parts that only exist in the UI
type Ctx = Pick<TriggerContext, "reddit" | "redis" | "settings" | "scheduler" | "subredditName">;

// Settings are read fresh for every event, so changes apply right away
async function getSettings(ctx: Ctx): Promise<AppSettings> {
    const subredditName = ctx.subredditName || await withRetry("getCurrentSubredditName", () => ctx.reddit.getCurrentSubredditName());
    return loadSettings({ getAll: () => withRetry("settings.getAll", () => ctx.settings.getAll()) }, subredditName);
}

// --- Tracking the bot's comments ---
// Since the messages can be changed in the settings, the bot's AI question and review notice are tracked by
// comment ID in Redis instead of by their text. Keys expire after 30 days.
const TRACKING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const aiQuestionKey = (commentId: string) => `aiq:${commentId}`;  // "pending" | "pending:up" (the post wasn't removed) | "done"
const postQuestionKey = (postId: string) => `aiq_post:${postId}`; // ID of the post's AI question comment
const reviewNoticeKey = (postId: string) => `notice:${postId}`;   // ID of the post's review notice comment
const reapproveKey = (postId: string) => `reapprove:${postId}`;   // set while the bot's approval may still need a recheck
const takedownKey = (id: string) => `takedown:${id}`;             // set once the bot tried to clear it from the mod queue
const earlyEditKey = (postId: string) => `early_edit:${postId}`;  // the original body (JSON) while early_edit_check is scheduled

// Edits in a post's first minute are checked together once that minute is over, so the check can't collide with
// delayed_post_check, which may still be running
const EARLY_EDIT_MS = 60 * 1000;

// How long after approving a post the bot checks that the approval stuck (see verify_approval)
const VERIFY_APPROVAL_DELAY_MS = 2 * 60 * 1000;

// Texts of comments posted before the IDs were tracked (up to 0.0.47), so those are still recognized
const LEGACY_AI_QUESTION_MARKERS = [
    "If AI was used to create the project you mention",
    "how AI was used in the creation of your post/project",
];
const LEGACY_REVIEW_PENDING_MARKER = "will be reviewed by a moderator in due course";

// removedByCategory values for posts held by a filter and waiting in the mod queue (not removed by a person):
// "reddit" = Reddit's spam / reputation filters, "automod_filtered" = AutoModerator `action: filter`
const FILTER_REMOVAL_CATEGORIES = ["reddit", "automod_filtered"];

// removedByCategory values for content Reddit itself took down (shown as "[ Removed by Reddit ]"). Mods can't
// approve these, so the bot removes them from the mod queue (see queue_cleanup).
const REDDIT_TAKEDOWN_CATEGORIES = ["content_takedown", "anti_evil_ops", "community_ops", "copyright_takedown"];
const QUEUE_CLEANUP_CRON = "*/15 * * * *"; // every 15 minutes

// Code hosts whose repo age is checked. `path` is "owner/repo" (GitLab may also have subgroups: "group/sub/repo").
interface RepoRef { host: RepoHost, path: string }

// First path segments that are site pages, not users/groups (e.g. "github.com/orgs/foo", "gitlab.com/explore/projects")
const RESERVED_OWNERS = new Set(["orgs", "users", "user", "explore", "topics", "marketplace", "settings", "sponsors",
    "features", "apps", "collections", "search", "dashboard", "groups", "help", "api", "-", "login", "about", "notifications"]);

const REPO_HOST_PATTERNS: { host: RepoHost, regex: RegExp }[] = [
    // Made https:// optional so it catches "github.com/owner/repo".
    // The lookbehind stops subdomains like "gist.github.com" from matching.
    // Repo names may contain dots (e.g. "owner/my.app"), so they are allowed here.
    { host: "GitHub", regex: /(?<![a-z0-9.-])(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z0-9_-]+\/[a-z0-9_.-]+)/gi },
    // GitLab projects can be nested in subgroups; anything after "/-/" (files, issues, ...) is cut off below
    { host: "GitLab", regex: /(?<![a-z0-9.-])(?:https?:\/\/)?(?:www\.)?gitlab\.com\/([a-z0-9_.-]+(?:\/[a-z0-9_.-]+)+)/gi },
    { host: "Codeberg", regex: /(?<![a-z0-9.-])(?:https?:\/\/)?(?:www\.)?codeberg\.org\/([a-z0-9_.-]+\/[a-z0-9_.-]+)/gi },
];

// Helper function to extract GitHub / GitLab / Codeberg repos from text
function getRepos(text: string): RepoRef[] {
    if (!text) return [];

    text = unescapeMarkdown(text);

    const repos: RepoRef[] = [];
    for (const { host, regex } of REPO_HOST_PATTERNS) {
        for (const match of text.matchAll(regex)) {
            let segments = match[1].split("/");
            if (host === "GitLab") {
                // Cut at "/-/" and at old-style page paths without it (".../project/tree/main", ".../project/issues/1")
                const cut = segments.findIndex((seg, i) => i >= 2 && ["-", "tree", "blob", "issues", "merge_requests", "wikis", "commits", "releases", "raw"].includes(seg));
                if (cut !== -1) segments = segments.slice(0, cut);
            }
            // Remove trailing dots (end of a sentence) and ".git" extensions
            segments[segments.length - 1] = (segments[segments.length - 1] ?? "").replace(/\.+$/, "").replace(/\.git$/i, "");
            segments = segments.filter(seg => seg !== "");
            if (segments.length < 2 || RESERVED_OWNERS.has(segments[0].toLowerCase())) continue;
            if (segments.some(seg => seg === "." || seg === "..")) continue;
            repos.push({ host, path: segments.join("/") });
        }
    }
    return repos;
}

// Deduplicate repos (names are case-insensitive) so an API isn't hit twice for the same repo
function repoKey(r: RepoRef): string {
    return `${r.host}:${r.path}`.toLowerCase();
}
function dedupeRepos(repos: RepoRef[]): RepoRef[] {
    const uniqueRepos = new Map<string, RepoRef>();
    for (const r of repos) {
        if (!uniqueRepos.has(repoKey(r))) uniqueRepos.set(repoKey(r), r);
    }
    return Array.from(uniqueRepos.values());
}

const isRateLimitError = (message: string) => message.includes("RESOURCE_EXHAUSTED");
const isTransientError = (message: string) =>
    isRateLimitError(message) || message.includes("13 INTERNAL") || message.includes("500 Internal Server Error") ||
    message.includes("14 UNAVAILABLE") || message.includes("connection reset by peer");
const retryDelayMs = (message: string, attempt: number) => isRateLimitError(message) ? 6000 : 1000 * attempt;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Helper: Retry a Reddit API call on transient errors (gRPC "13 INTERNAL" / 500s and "8 RESOURCE_EXHAUSTED" rate limits).
// Only use this for calls that are safe to repeat (reads, approve, remove, lock, edit, distinguish) — NOT submitComment,
// which can fail with a 500 *after* the comment was created and would then post a duplicate (see submitCommentOnce).
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 3): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fn();
        } catch (error) {
            const message = String((error as Error)?.message ?? error);
            if (!isTransientError(message) || attempt >= attempts) throw error;
            const delayMs = retryDelayMs(message, attempt);
            console.warn(`[RETRY] ${label} failed (attempt ${attempt}/${attempts}), retrying in ${delayMs}ms: ${message}`);
            await sleep(delayMs);
        }
    }
}

// Like withRetry, but a final failure is only logged. For finishing touches (pin, lock, ...) that must not stop what comes after them.
async function bestEffort(label: string, fn: () => Promise<unknown>): Promise<void> {
    try {
        await withRetry(label, fn);
    } catch (e) {
        console.error(`[ERROR] ${label} failed, continuing:`, e);
    }
}

// Compares only letters and digits, since Reddit may return a comment with other whitespace or encoded characters ("&amp;")
function isSameText(a: string, b: string): boolean {
    const plain = (text: string) => text.replace(/&(?:amp|lt|gt);/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
    return plain(a) === plain(b);
}

// Post a top-level comment exactly once. submitComment can report an error *after* the comment was created, so
// after an error this looks for the comment first and only tries again if it isn't there.
async function submitCommentOnce(ctx: Ctx, postId: string, text: string): Promise<Comment> {
    const startedAt = Date.now();
    for (let attempt = 1; ; attempt++) {
        try {
            return await ctx.reddit.submitComment({ id: postId, text });
        } catch (error) {
            const message = String((error as Error)?.message ?? error);
            console.warn(`[RETRY] submitComment on ${postId} failed (attempt ${attempt}/3): ${message}`);
            await sleep(Math.max(2000, retryDelayMs(message, attempt))); // new comments take a moment to be listed

            // If this lookup fails, it throws: without knowing whether the comment exists, trying again could post it twice
            const appUser = await withRetry("getAppUser", () => ctx.reddit.getAppUser());
            const [created] = await findBotComments(ctx.reddit, postId, appUser.username.toLowerCase(),
                c => c.createdAt.getTime() >= startedAt - 10_000 && isSameText(c.body, text), "new");
            if (created) {
                console.log(`[COMMENT FOUND] ${created.id} on ${postId} was created despite the error.`);
                return created;
            }
            if (!isTransientError(message) || attempt >= 3) throw error;
        }
    }
}

// API URL that returns the repo's metadata (all three include "created_at")
function repoApiUrl(repo: RepoRef): string {
    switch (repo.host) {
        case "GitHub": return `https://api.github.com/repos/${repo.path}`;
        case "GitLab": return `https://gitlab.com/api/v4/projects/${encodeURIComponent(repo.path)}`;
        case "Codeberg": return `https://codeberg.org/api/v1/repos/${repo.path}`;
    }
}

// Is the repo younger than `minMonths`? Returns "rate_limited" when the host stops answering.
async function isRepoTooNew(repo: RepoRef, minMonths: number): Promise<boolean | "rate_limited"> {
    const name = `${repo.host} repo ${repo.path}`;
    try {
        const response = await fetch(repoApiUrl(repo), {
            headers: {
                'User-Agent': 'Devvit-Selfhosted-Bot',
                'Accept': repo.host === "GitHub" ? 'application/vnd.github.v3+json' : 'application/json'
            }
        });

        if (response.ok) {
            const data = await response.json();
            if (data.created_at) {
                const createdAt = new Date(data.created_at);
                const minCreatedAt = new Date();
                minCreatedAt.setMonth(minCreatedAt.getMonth() - minMonths);

                if (createdAt > minCreatedAt) {
                    console.log(`[REPO CHECK] ${name} is too new (${data.created_at}).`);
                    return true;
                }
                console.log(`[REPO CHECK] ${name} is old enough.`);
            }
        } else {
            // THIS LOG WILL TELL YOU IF THE HOST IS RATE LIMITING YOU
            console.error(`[REPO API ERROR] Failed to fetch ${name}. Status: ${response.status} ${response.statusText}`);
            // If rate limited (403/429), stop querying this host to avoid permanent bans
            if (response.status === 403 || response.status === 429) return "rate_limited";
        }
    } catch (apiError) {
        console.error(`[ERROR] Failed to fetch API for ${name}:`, apiError);
    }
    return false;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The settings take a removal reason's ID or its title
async function findRemovalReasonId(ctx: Ctx, post: Post, reason: string): Promise<string | undefined> {
    if (reason === "" || UUID_RE.test(reason)) return reason || undefined;
    try {
        const reasons = await withRetry("getSubredditRemovalReasons", () => ctx.reddit.getSubredditRemovalReasons(post.subredditName));
        const found = reasons.find(r => r.title.trim().toLowerCase() === reason.toLowerCase());
        if (!found) console.warn(`[MOD NOTE] There is no removal reason "${reason}" in r/${post.subredditName}.`);
        return found?.id;
    } catch (e) {
        console.error(`[ERROR] Failed to read the removal reasons:`, e);
        return undefined;
    }
}

// Tell the other mods why a post was removed: with the removal reason, or as a normal mod note if there is no removal
// reason or Reddit rejects it (the IDs are different in every subreddit). Never throws.
async function leaveRemovalNote(ctx: Ctx, post: Post, reason: string, note: string): Promise<void> {
    const reasonId = await findRemovalReasonId(ctx, post, reason);
    const modNote = `${note} [Asimov's Auditor]`;
    if (reasonId) {
        try {
            await withRetry("addRemovalNote", () => post.addRemovalNote({ reasonId, modNote }));
            console.log(`[MOD NOTE ADDED] for post ${post.id}`);
            return;
        } catch (e) {
            console.warn(`[MOD NOTE] Removal reason ${reasonId} didn't work for ${post.id}, leaving a normal mod note instead:`, e);
        }
    }
    try {
        await ctx.reddit.addModNote({
            subreddit: post.subredditName,
            user: post.authorName,
            redditId: post.id,
            note: modNote.slice(0, 250), // Reddit's limit
        });
        console.log(`[MOD NOTE ADDED] for post ${post.id} (without a removal reason)`);
    } catch (e) {
        if (String(e).includes("user doesn't exist")) {
            console.log(`[MOD NOTE SKIPPED] u/${post.authorName} (post ${post.id}) was deleted, suspended or shadowbanned.`);
            return;
        }
        console.error(`[MOD NOTE ERROR] Failed to add a mod note for ${post.id}:`, e);
    }
}

// Remove a post for breaking a rule: a distinguished, locked comment explaining why, and a removal reason + mod note.
// The comment comes first, so a failed call can't leave the post removed without an explanation. It's also how
// Asimov's Awards notices that a project was removed for being too new.
async function removeForRule(
    ctx: Ctx,
    post: Post,
    rule: { reason: string, modNote: string, message: string, log: string },
): Promise<void> {
    // A rule removal is deliberate: verify_approval must not undo it
    await ctx.redis.del(reapproveKey(post.id));
    const comment = await submitCommentOnce(ctx, post.id, rule.message);
    await withRetry("post.remove", () => post.remove());
    console.log(`[POST REMOVED] Post ${post.id} removed: ${rule.log}`);

    await bestEffort("comment.distinguish", () => comment.distinguish(true));
    await bestEffort("comment.lock", () => comment.lock()); // Lock the comment so users can't reply to it
    await bestEffort("comment.approve", () => comment.approve()); // Keep it out of the mod queue
    await leaveRemovalNote(ctx, post, rule.reason, rule.modNote);
}

// For mod notes: "Not Wednesday anywhere", "Not Friday to Sunday"
function notAllowedNow(days: Days, timeZone: string): string {
    if (days.matchers.length === 0) return "Never allowed";
    return `Not ${days.label}${timeZone.toLowerCase() === ANYWHERE ? " anywhere" : ""}`;
}

const describeLinks = (config: AppSettings) =>
    config.linkAddresses.join(", ") === LINK_DEFAULTS.appLinkAddresses ? "app store link" : "restricted link";

// The rule checks (flairs and links for certain days, broken AI formatting, too-new GitHub/GitLab/Codeberg repo). Removes the post and returns
// true if one of them fails. When `previousBody` is given (the post was edited), only content that is new in the
// edit is checked, so a moderator's earlier approval of the existing content isn't undone.
async function runRuleChecks(ctx: Ctx, config: AppSettings, post: Post, previousBody?: string): Promise<boolean> {
    const isEdit = previousBody !== undefined;
    const { texts, enabled, reasons } = config;
    const body = post.body ?? "";
    const bodyHtml = post.bodyHtml ?? "";

    const now = new Date();
    const isAllowed = (days: Days) => isContentAllowed(days, post.createdAt, now, config.timeZone);

    // --- 1. FLAIRS AND LINKS FOR CERTAIN DAYS ---
    // For example posts with the "Wednesday Exception" flair, and posts linking to the Apple App Store / Google Play
    const flair = post.flair;
    const flairRules = enabled.enableWednesdayFlairCheck && !isEdit ? config.flairRules.filter(rule => hasFlair(flair, rule.flairs)) : [];
    const isRestrictedLink = (text: string | undefined) => hasLinkTo(text, config.linkAddresses);
    const linkDays = enabled.enableAppStoreCheck &&
        [post.url ?? "", body, bodyHtml].some(isRestrictedLink) && !(isEdit && isRestrictedLink(previousBody)) ? config.linkDays : undefined;

    // --- 3. GITHUB / GITLAB / CODEBERG REPOS (collected here so they can be logged) ---
    // Also scan the rendered HTML, which contains the link target (href) of every link behind text
    const oldRepoKeys = new Set(getRepos(previousBody ?? "").map(repoKey));
    const allRepos = dedupeRepos([...getRepos(post.url || ""), ...getRepos(body), ...getRepos(bodyHtml)])
        .filter(r => !oldRepoKeys.has(repoKey(r)) && config.repoHosts.includes(r.host));

    console.log(`[CHECK] Post ${post.id}${isEdit ? " (edited)" : ""}: body ${body.length} chars, ${allRepos.length} ${isEdit ? "new " : ""}repo(s) [${allRepos.map(r => `${r.host}:${r.path}`).join(", ")}], restricted link: ${linkDays !== undefined}, flair: "${post.flair?.text ?? ""}".`);

    const brokenFlairRule = flairRules.find(rule => !isAllowed(rule.days));
    if (brokenFlairRule) {
        const { days, reason, message } = brokenFlairRule;
        const what = `${days.label}-only flair ("${flair?.text ?? ""}")`;
        await removeForRule(ctx, post, {
            reason,
            modNote: `${notAllowedNow(days, config.timeZone)}, ${what}`,
            message: fillIn(message, { flair: plainFlair(flair?.text ?? ""), days: days.label }),
            log: `${what} posted on another day.`,
        });
        return true;
    }
    if (linkDays && !isAllowed(linkDays)) {
        await removeForRule(ctx, post, {
            reason: config.reasonLink,
            modNote: `${notAllowedNow(linkDays, config.timeZone)}, ${describeLinks(config)}${isEdit ? " (added in edit)" : ""}`,
            message: fillIn(texts.appStoreLinkMsg, { days: linkDays.label }),
            log: `${describeLinks(config)} posted outside ${linkDays.label}${isEdit ? " (added in edit)" : ""}.`,
        });
        return true;
    }
    if (flairRules.length > 0 || linkDays) {
        console.log(`[DAY CHECK] Passed. The post was created on an allowed day, or today is one.`);
    }

    // --- 2. LOW EFFORT CHECK: AI-formatted text with unrendered markdown (literal **bold** / ## headings) ---
    const markdown = detectUnrenderedMarkdown(body, bodyHtml);
    const wasAlreadyBroken = isEdit && isUnrenderedMarkdown(detectUnrenderedMarkdown(previousBody, undefined), config.formattingMinMarks);
    if (enabled.enableFormattingCheck && isUnrenderedMarkdown(markdown, config.formattingMinMarks) && !wasAlreadyBroken) {
        await removeForRule(ctx, post, {
            reason: reasons.reasonLowEffort,
            modNote: `Unrendered markdown (${markdown.bold}x **, ${markdown.headings}x #)${isEdit ? " after edit" : ""}`,
            message: texts.lowEffortFormattingMsg,
            log: `low effort, unrendered markdown (bold: ${markdown.bold}, headings: ${markdown.headings})${isEdit ? " after edit" : ""}.`,
        });
        return true;
    }

    // --- 3. REPO AGE CHECK (GitHub / GitLab / Codeberg) ---
    if (!enabled.enableRepoAgeCheck || hasFlair(flair, config.projectSkipFlairs)) return false;
    if (config.projectDays && isAllowed(config.projectDays)) return false;
    if (allRepos.length > 0) {
        console.log(`[REPO CHECK] Found ${allRepos.length} unique ${isEdit ? "new " : ""}repo links to check.`);
    }
    const rateLimitedHosts = new Set<RepoHost>();
    for (const repo of allRepos) {
        if (rateLimitedHosts.has(repo.host)) continue;
        const tooNew = await isRepoTooNew(repo, config.minRepoAgeMonths);
        if (tooNew === "rate_limited") {
            rateLimitedHosts.add(repo.host);
            continue;
        }
        if (tooNew) {
            await removeForRule(ctx, post, {
                reason: reasons.reasonRepoTooNew,
                modNote: `${repo.host} project too new (< ${config.minRepoAgeMonths} months)${isEdit ? ", added in edit" : ""}`,
                message: fillIn(texts.projectTooNewMsg, { repo: repo.path, days: config.projectDays?.label ?? "never" }),
                log: `${repo.host} project ${repo.path} too new${isEdit ? " (added in edit)" : ""}.`,
            });
            return true;
        }
    }

    return false;
}

// Why the bot leaves this post alone, or undefined for normal posts. Only trigger events know the author's account type.
function getExemption(post: Post, config: AppSettings, accountType?: unknown): string | undefined {
    return exemptionReason({
        authorName: post.authorName,
        accountType,
        flairText: post.flair?.text,
        flairTemplateId: post.flair?.templateId,
    }, config);
}

// 1. Define the background job that runs AFTER the 5 seconds
Devvit.addSchedulerJob({
    name: 'delayed_post_check',
    onRun: async (event, context) => {
        try {
            const postId = event.data!.postId as string;
            const post = await withRetry("getPostById", () => context.reddit.getPostById(postId));

            // Posts by apps never get here (see PostSubmit). The flair has to be checked now, on the freshly loaded post:
            // Asimov's Awards sets it right after posting.
            const config = await getSettings(context);
            if (!config.active) return;
            const exempt = getExemption(post, config);
            if (exempt) {
                console.log(`[SKIPPED] Post ${post.id} is exempt: ${exempt}.`);
                return;
            }

            // Posts held by Reddit's filters (e.g. reputation/spam filter) or AutoModerator's filter are waiting in the
            // mod queue. We still run the full routine on them (so OP gets the AI question), but never remove them for
            // the AI question (a mod removal would take them out of the queue) and never approve them later.
            // Anything else that is already removed (by a moderator, the author, Reddit admins, ...) is left alone.
            const isFiltered = FILTER_REMOVAL_CATEGORIES.includes(post.removedByCategory ?? "");
            if (!isFiltered && (post.isRemoved() || post.isSpam() || post.removedByCategory)) {
                console.log(`[SKIPPED] Post ${post.id} was already removed (Category: ${post.removedByCategory ?? "none"}, spam: ${post.isSpam()}, removedBy: ${post.removedBy ?? "none"}). Not interacting.`);
                return;
            }
            if (isFiltered) {
                console.log(`[FILTERED] Post ${post.id} is held by a filter (Category: ${post.removedByCategory}, spam: ${post.isSpam()}). Running checks, but it will stay in the mod queue.`);
            }

            // Rule checks (Wednesday-only content, broken formatting, too-new GitHub/GitLab/Codeberg repo)
            if (await runRuleChecks(context, config, post)) return; // EXIT EARLY: Don't ask the AI question if removed

            if (!config.enabled.enableAiQuestion) {
                console.log(`[AI QUESTION OFF] Post ${post.id} passed the rule checks; the AI question is turned off in the settings.`);
                return;
            }

            if ((config.aiOnlyFlairs.length > 0 && !hasFlair(post.flair, config.aiOnlyFlairs)) || hasFlair(post.flair, config.aiSkipFlairs)) {
                console.log(`[AI QUESTION SKIPPED] Post ${post.id} isn't asked because of its flair ("${post.flair?.text ?? ""}").`);
                return;
            }

            // --- AI QUESTION CHECK (Runs only if the rule checks pass) ---
            // Ask first, remove second, so a failed call can't leave the post removed without an explanation
            const hours = config.aiAnswerTimeoutHours;
            const comment = await submitCommentOnce(context, post.id, config.texts.aiQuestionAsk);
            const staysUp = config.aiMode !== "remove";
            await trackAiQuestion(context, post.id, comment.id, staysUp);

            // Remove the post for good if OP doesn't answer in time
            if (config.aiMode !== "ask") {
                try {
                    await context.scheduler.runJob({
                        name: 'ai_answer_timeout',
                        data: { postId: post.id, commentId: comment.id, hours, staysUp },
                        runAt: new Date(Date.now() + hours * 60 * 60 * 1000),
                    });
                    console.log(`[TIMEOUT SCHEDULED] Post ${post.id} will be removed in ${hours}h if OP doesn't answer.`);
                } catch (e) {
                    console.error(`[ERROR] Failed to schedule ai_answer_timeout for ${post.id}:`, e);
                }
            }

            if (isFiltered) {
                // Already removed by the filter. Don't remove it again, or it would leave the mod queue.
                console.log(`[POST KEPT IN QUEUE] Post ${post.id} is filtered (Category: ${post.removedByCategory}); not removing, only asking the AI question.`);
            } else if (staysUp) {
                console.log(`[POST KEPT UP] Post ${post.id} stays up while OP is asked (mode: ${config.aiMode}).`);
            } else {
                await withRetry("post.remove", () => post.remove());
                console.log(`[POST REMOVED] Post ${post.id} removed pending AI explanation.`);
            }

            await bestEffort("comment.distinguish", () => comment.distinguish(true));
            console.log(`[COMMENT PINNED] Pinned comment added to post ${post.id}`);

        } catch (error) {
            console.error(`[ERROR] in delayed_post_check:`, error);
        }
    }
});

// The bot's top-level comments on a post that match (used for comments whose ID isn't tracked in Redis)
async function findBotComments(
    reddit: RedditAPIClient,
    postId: string,
    appUsername: string,
    matches: (comment: Comment) => boolean,
    sort: "old" | "new" = "old",
): Promise<Comment[]> {
    const comments = await withRetry("getComments", () => reddit.getComments({ postId: postId as `t3_${string}`, limit: 100, sort }).all());
    return comments.filter(c =>
        c.parentId.startsWith("t3_") &&
        c.authorName.toLowerCase() === appUsername &&
        matches(c));
}

// Remember the bot's AI question comment, so it's recognized whatever its text is
async function trackAiQuestion(ctx: Ctx, postId: string, commentId: string, staysUp: boolean): Promise<void> {
    const expiration = new Date(Date.now() + TRACKING_TTL_MS);
    try {
        await ctx.redis.set(aiQuestionKey(commentId), staysUp ? "pending:up" : "pending", { expiration });
        await ctx.redis.set(postQuestionKey(postId), commentId, { expiration });
    } catch (e) {
        console.error(`[REDIS ERROR] Failed to track AI question ${commentId} on ${postId}:`, e);
    }
}

// Mark the AI question as handled (answered, expired or withdrawn), so a later reply does nothing
async function closeAiQuestion(ctx: Ctx, commentId: string): Promise<void> {
    try {
        await ctx.redis.set(aiQuestionKey(commentId), "done", { expiration: new Date(Date.now() + TRACKING_TTL_MS) });
    } catch (e) {
        console.error(`[REDIS ERROR] Failed to close AI question ${commentId}:`, e);
    }
}

// Is this the bot's AI question, still waiting for OP's answer? (The caller checks that the bot wrote it.)
async function isPendingAiQuestion(ctx: Ctx, comment: Comment): Promise<boolean> {
    const state = await ctx.redis.get(aiQuestionKey(comment.id));
    if (state) return state.startsWith("pending");
    // Not tracked (posted before 0.0.48, or Redis failed): recognized by its (unedited) text
    if (LEGACY_AI_QUESTION_MARKERS.some(marker => comment.body.includes(marker))) return true;
    return isSameText(comment.body, (await getSettings(ctx)).texts.aiQuestionAsk);
}

// The post's AI question, if it's still waiting for OP's answer
async function getPendingAiQuestions(ctx: Ctx, postId: string, appUsername: string): Promise<Comment[]> {
    const commentId = await ctx.redis.get(postQuestionKey(postId));
    const candidates = commentId
        ? [await withRetry("getCommentById", () => ctx.reddit.getCommentById(commentId))]
        : await findBotComments(ctx.reddit, postId, appUsername, () => true);
    const pending: Comment[] = [];
    for (const comment of candidates) {
        if (await isPendingAiQuestion(ctx, comment)) pending.push(comment);
    }
    return pending;
}

// The bot's "waiting for manual review" notice(s) on a post
async function getReviewNotices(ctx: Ctx, postId: string, appUsername: string): Promise<Comment[]> {
    const commentId = await ctx.redis.get(reviewNoticeKey(postId));
    if (commentId) return [await withRetry("getCommentById", () => ctx.reddit.getCommentById(commentId))];
    const { texts } = await getSettings(ctx);
    return findBotComments(ctx.reddit, postId, appUsername,
        c => c.body.includes(LEGACY_REVIEW_PENDING_MARKER) || isSameText(c.body, texts.reviewPendingMsg));
}

async function deleteReviewNotices(ctx: Ctx, postId: string, appUsername: string, reason: string): Promise<void> {
    try {
        for (const notice of await getReviewNotices(ctx, postId, appUsername)) {
            await withRetry("notice.delete", () => notice.delete());
            console.log(`[REVIEW NOTICE REMOVED] Post ${postId}: ${reason}; deleted notice ${notice.id}.`);
        }
    } catch (e) {
        console.error(`[ERROR] Failed to delete the review notice on ${postId}:`, e);
    }
    await ctx.redis.del(reviewNoticeKey(postId));
}

// Tell OP that the post is waiting in the mod queue (posted once per post). Deleted again by the
// ModAction trigger as soon as the post gets approved.
async function postReviewPendingNotice(ctx: Ctx, post: Post, appUsername: string): Promise<void> {
    try {
        if ((await getReviewNotices(ctx, post.id, appUsername)).length > 0) return;
        const { texts } = await getSettings(ctx);
        const notice = await submitCommentOnce(ctx, post.id, texts.reviewPendingMsg);
        await bestEffort("track notice", () => ctx.redis.set(reviewNoticeKey(post.id), notice.id, { expiration: new Date(Date.now() + TRACKING_TTL_MS) }));
        await bestEffort("notice.distinguish", () => notice.distinguish(false));
        await bestEffort("notice.lock", () => notice.lock());
        await bestEffort("notice.approve", () => notice.approve()); // Keep it out of the mod queue
        console.log(`[REVIEW NOTICE] Told OP that post ${post.id} is waiting for manual review.`);
    } catch (e) {
        console.error(`[ERROR] Failed to post the review notice on ${post.id}:`, e);
    }
}

// Process OP's answer to the bot's AI question: approve the post (unless filtered / removed by someone else),
// mark the question as answered, and lock both comments. Used by the CommentSubmit trigger and as a fallback
// by the timeout job (e.g. when processing the reply failed because of a Reddit API error).
async function handleOpAnswer(
    ctx: Ctx,
    post: Post,
    botComment: Comment,
    opReply: Comment,
    appUsername: string,
    replyFlaggedSpam = false,
): Promise<void> {
    console.log(`[MATCH FOUND] OP replied (${opReply.id}) to the bot's AI question on post ${post.id}. Post status: removed=${post.isRemoved()}, spam=${post.isSpam()}, removedBy=${post.removedBy ?? "none"}, category=${post.removedByCategory ?? "none"}, approved=${post.isApproved()}. Reply status: removed=${opReply.isRemoved()}, spam=${opReply.isSpam()}.`);

    // SAFEGUARD: If OP's reply itself was caught by Reddit's spam filters or AutoModerator,
    // don't approve anything. Leave the reply and the post removed for manual review.
    if (opReply.isSpam() || opReply.isRemoved() || replyFlaggedSpam) {
        console.log(`[NOT APPROVED] OP's reply ${opReply.id} was filtered/removed. Leaving post ${post.id} and the reply for manual review.`);
        await postReviewPendingNotice(ctx, post, appUsername);
        return;
    }

    // SAFEGUARD: Only approve if the removal category is 'moderator' (which includes our bot).
    // If it is 'reddit' (spam/reputation) or 'automod_filtered', leave it in the mod queue.
    // Also don't undo a removal made by a human moderator or AutoModerator.
    const removedByOtherMod = post.isRemoved() && typeof post.removedBy === "string" && post.removedBy !== "" && post.removedBy.toLowerCase() !== appUsername;
    if (post.isSpam() || (post.removedByCategory && post.removedByCategory !== 'moderator')) {
        console.log(`[NOT APPROVED] Post ${post.id} was caught by Reddit's filters (spam: ${post.isSpam()}, Category: ${post.removedByCategory}, removedBy: ${post.removedBy ?? "none"}). Leaving it for manual review.`);
        await postReviewPendingNotice(ctx, post, appUsername);
    } else if (removedByOtherMod) {
        console.log(`[NOT APPROVED] Post ${post.id} was removed by u/${post.removedBy}, not the bot. Leaving it for manual review.`);
    } else if (!post.isRemoved() && await ctx.redis.get(aiQuestionKey(botComment.id)) === "pending:up") {
        console.log(`[NOT APPROVED] Post ${post.id} was never removed for the question, so there is nothing to approve.`);
    } else {
        // Safe to approve
        await withRetry("post.approve", () => post.approve());
        console.log(`[POST APPROVED] Post ${post.id} successfully approved.`);
        await scheduleApprovalCheck(ctx, post.id);
    }

    // Update and lock the bot's comment. A plain "No AI" answer is summarized in the bot's comment and the reply
    // itself is hidden (removed), so readers don't have to expand the replies to find out that no AI was used.
    const { texts, noAiAnswers, enabled } = await getSettings(ctx);
    const noAi = isNoAiAnswer(opReply.body, noAiAnswers);
    await withRetry("botComment.edit", () => botComment.edit({ text: noAi ? texts.aiQuestionNoAi : texts.aiQuestionAnswered }));
    await closeAiQuestion(ctx, botComment.id);
    await bestEffort("botComment.lock", () => botComment.lock());
    await bestEffort("botComment.approve", () => botComment.approve());
    console.log(`[COMMENT LOCKED] Bot comment updated (${noAi ? "no AI" : "AI explanation"}) and locked.`);

    await bestEffort("opReply.lock", () => opReply.lock());
    if (noAi && enabled.hideNoAiReply) {
        await bestEffort("opReply.remove", () => opReply.remove());
        console.log(`[OP REPLY HIDDEN] OP's "No AI" reply was locked and removed.`);
    } else {
        await bestEffort("opReply.approve", () => opReply.approve());
        console.log(`[OP REPLY LOCKED] OP's reply to the bot was locked.`);
    }
}

// When OP answers within seconds, Reddit can apply the bot's earlier "remove" after its "approve", leaving the post
// removed (seen on 1yjwegm). So a couple of minutes after approving, check that the approval stuck.
async function scheduleApprovalCheck(ctx: Ctx, postId: string): Promise<void> {
    try {
        await ctx.redis.set(reapproveKey(postId), "1", { expiration: new Date(Date.now() + 60 * 60 * 1000) });
        await ctx.scheduler.runJob({
            name: 'verify_approval',
            data: { postId },
            runAt: new Date(Date.now() + VERIFY_APPROVAL_DELAY_MS),
        });
    } catch (e) {
        console.error(`[ERROR] Failed to schedule verify_approval for ${postId}:`, e);
    }
}

Devvit.addSchedulerJob({
    name: 'verify_approval',
    onRun: async (event, context) => {
        const postId = event.data!.postId as string;
        try {
            // Cleared by a rule removal in the meantime (e.g. after an edit): leave the post removed
            if (!(await context.redis.get(reapproveKey(postId)))) return;
            await context.redis.del(reapproveKey(postId));

            const post = await withRetry("getPostById", () => context.reddit.getPostById(postId));
            const appUser = await withRetry("getAppUser", () => context.reddit.getAppUser());
            const removedByBot = post.isRemoved() && (post.removedBy ?? "").toLowerCase() === appUser.username.toLowerCase();
            if (!removedByBot) {
                console.log(`[APPROVAL OK] Post ${postId} is still approved (removed: ${post.isRemoved()}, removedBy: ${post.removedBy ?? "none"}, category: ${post.removedByCategory ?? "none"}).`);
                return;
            }
            await withRetry("post.approve", () => post.approve());
            console.log(`[RE-APPROVED] Post ${postId} was removed by the bot after its approval (remove/approve race). Approved it again.`);
        } catch (error) {
            console.error(`[ERROR] in verify_approval for ${postId}:`, error);
        }
    }
});

// Runs the configured number of hours after the AI question was asked. Removes the post for good if OP never answered.
Devvit.addSchedulerJob({
    name: 'ai_answer_timeout',
    onRun: async (event, context) => {
        try {
            const postId = event.data!.postId as string;
            const commentId = event.data!.commentId as string;
            const post = await withRetry("getPostById", () => context.reddit.getPostById(postId));

            // The question may have been asked before the post was exempt (or before the bot knew about exempt posts)
            const config = await getSettings(context);
            const exempt = getExemption(post, config);
            if (exempt) {
                console.log(`[TIMEOUT] Post ${post.id} is exempt: ${exempt}. Not interacting.`);
                return;
            }

            const botComment = await withRetry("getCommentById", () => context.reddit.getCommentById(commentId));

            // Already answered, expired or withdrawn
            if (!(await isPendingAiQuestion(context, botComment))) {
                console.log(`[TIMEOUT] Post ${post.id}: AI question was already handled. Nothing to do.`);
                return;
            }

            const appUser = await withRetry("getAppUser", () => context.reddit.getAppUser());
            const appUsername = appUser.username.toLowerCase();

            // OP replied, but the reply was never processed (e.g. Reddit API error) or is waiting for manual review
            const replies = await withRetry("botComment.replies", () => botComment.replies.all());
            const opReply = replies.find(reply => reply.authorId === post.authorId);
            if (opReply) {
                console.log(`[TIMEOUT] Post ${post.id}: OP did reply (${opReply.id}) but it wasn't processed yet. Processing it now instead of removing.`);
                await handleOpAnswer(context, post, botComment, opReply, appUsername);
                return;
            }

            // Reddit took the post down in the meantime. Nobody can approve it anymore, and OP can't fix it either.
            if (isRemovedByReddit(post)) {
                await closeAiQuestion(context, botComment.id);
                console.log(`[TIMEOUT] Post ${post.id} was taken down by Reddit (Category: ${post.removedByCategory}). Not interacting.`);
                return;
            }

            // Leave the post alone if someone else already dealt with it
            const isFiltered = FILTER_REMOVAL_CATEGORIES.includes(post.removedByCategory ?? "");
            const removedByOtherMod = post.isRemoved() && !isFiltered && typeof post.removedBy === "string" && post.removedBy !== "" && post.removedBy.toLowerCase() !== appUsername;
            const isUp = !post.isRemoved() && !post.removedByCategory;
            if (isUp && !(event.data?.staysUp === true && !post.isApproved())) {
                console.log(`[TIMEOUT] Post ${post.id} is no longer removed (approved by a moderator?). Not removing.`);
                return;
            }
            if (post.removedByCategory === "deleted" || post.removedByCategory === "author" || removedByOtherMod) {
                console.log(`[TIMEOUT] Post ${post.id} was deleted or removed by someone else (Category: ${post.removedByCategory}, removedBy: ${post.removedBy ?? "none"}). Not interacting.`);
                return;
            }

            // Filtered posts and posts that stayed up were never removed by the bot. Remove them now (this also takes
            // them out of the mod queue).
            if (isFiltered || isUp) {
                await withRetry("post.remove", () => post.remove());
            }

            const texts = config.texts;
            const hours = typeof event.data?.hours === "number" ? event.data.hours : config.aiAnswerTimeoutHours;

            // Expire the question so a late reply can't approve the post
            await closeAiQuestion(context, botComment.id);
            await bestEffort("botComment.edit", () => botComment.edit({ text: texts.aiQuestionExpired }));
            await bestEffort("botComment.lock", () => botComment.lock());
            // Approve so the edited comment doesn't show up in (or is cleared from) the mod queue
            await bestEffort("botComment.approve", () => botComment.approve());
            await leaveRemovalNote(context, post, config.reasons.reasonNoAnswer, `No answer to AI question within ${hours}h`);

            // New comment (instead of an edit) so OP gets notified
            const comment = await submitCommentOnce(context, post.id, texts.aiNoAnswerMsg);
            await bestEffort("comment.distinguish", () => comment.distinguish(true));
            await bestEffort("comment.lock", () => comment.lock());
            await bestEffort("comment.approve", () => comment.approve()); // Keep it out of the mod queue

            console.log(`[POST REMOVED] Post ${post.id} removed: AI question not answered within ${hours}h.`);
        } catch (error) {
            console.error(`[ERROR] in ai_answer_timeout:`, error);
        }
    }
});

// Was this post/comment taken down by Reddit ("[ Removed by Reddit ]")?
function isRemovedByReddit(item: Post | Comment): boolean {
    const category = "removedByCategory" in item ? item.removedByCategory : undefined;
    if (REDDIT_TAKEDOWN_CATEGORIES.includes(category ?? "")) return true;
    return /^\[\s*removed by reddit\s*\]$/i.test((item.body ?? "").trim());
}

// Take something that Reddit took down out of the mod queue. Reddit usually doesn't let mods remove it ("protected by an
// admin takedown"). Then its reports are ignored instead, which is the only other thing that can take it out of the queue
// without approving it. Each item is only tried once, so one that Reddit keeps there doesn't cause errors forever.
async function clearFromQueue(ctx: Ctx, item: Post | Comment): Promise<void> {
    const tried = await ctx.redis.get(takedownKey(item.id)); // "1" | "stuck"
    if (tried) {
        if (tried === "stuck") return;
        await ctx.redis.set(takedownKey(item.id), "stuck", { expiration: new Date(Date.now() + TRACKING_TTL_MS) });
        console.warn(`[QUEUE CLEANUP] ${item.id} is still in the mod queue. Reddit keeps it there, so it won't be tried again.`);
        return;
    }
    const category = "removedByCategory" in item ? item.removedByCategory : undefined;
    let how = "removed it";
    try {
        await withRetry("queueItem.remove", () => item.remove());
    } catch (e) {
        if (!String(e).includes("admin takedown")) throw e;
        await withRetry("queueItem.ignoreReports", () => item.ignoreReports());
        how = "Reddit doesn't allow removing it, so ignored its reports";
    }
    await ctx.redis.set(takedownKey(item.id), "1", { expiration: new Date(Date.now() + TRACKING_TTL_MS) });
    console.log(`[QUEUE CLEANUP] ${item.id} was taken down by Reddit (Category: ${category ?? "none"}): ${how}.`);
}

// Runs every 15 minutes: re-reads the mod queue and removes everything Reddit already took down,
// so "[ Removed by Reddit ]" items don't sit in the queue
Devvit.addSchedulerJob({
    name: 'queue_cleanup',
    onRun: async (_event, context) => {
        try {
            const { active, enabled } = await getSettings(context);
            if (!active || !enabled.enableQueueCleanup) return;
            const subreddit = await withRetry("getCurrentSubreddit", () => context.reddit.getCurrentSubreddit());
            const queue = await withRetry("getModQueue", () => subreddit.getModQueue({ type: "all", limit: 100 }).all());
            for (const item of queue.filter(isRemovedByReddit)) {
                try {
                    await clearFromQueue(context, item);
                } catch (e) {
                    console.error(`[ERROR] Failed to remove ${item.id} (removed by Reddit) from the mod queue:`, e);
                }
            }
        } catch (error) {
            console.error(`[ERROR] in queue_cleanup:`, error);
        }
    }
});

// (Re)start the queue_cleanup cron job whenever the app is installed or upgraded
async function scheduleQueueCleanup(context: { scheduler: Devvit.Context["scheduler"] }): Promise<void> {
    try {
        for (const job of await context.scheduler.listJobs()) {
            if (job.name === "queue_cleanup") await context.scheduler.cancelJob(job.id);
        }
        await context.scheduler.runJob({ name: "queue_cleanup", cron: QUEUE_CLEANUP_CRON });
        console.log(`[QUEUE CLEANUP] Scheduled (${QUEUE_CLEANUP_CRON}).`);
    } catch (e) {
        console.error(`[ERROR] Failed to schedule queue_cleanup:`, e);
    }
}
Devvit.addTrigger({ event: "AppInstall", onEvent: async (_event, context) => scheduleQueueCleanup(context) });
Devvit.addTrigger({ event: "AppUpgrade", onEvent: async (_event, context) => scheduleQueueCleanup(context) });

// 2. TRIGGER: When a new post is submitted
Devvit.addTrigger({
    event: "PostSubmit",
    async onEvent(event, context) {
        const postV2 = event.post;
        if (!postV2) return;

        try {
            // Decided here because only the event knows the author's account type. The value is logged to find out
            // whether Reddit really fills it in; if it doesn't, the exempt accounts in the settings still work.
            const { name: authorName, accountType } = event.author ?? {};
            console.log(`[NEW POST] ${postV2.id} by u/${authorName ?? "unknown"}, account type: ${JSON.stringify(accountType)}.`);
            const config = await getSettings(context);
            if (!config.active) {
                console.log(`[INACTIVE] Not checking ${postV2.id}. Turn the bot on in its settings.`);
                return;
            }
            const exempt = exemptionReason({ authorName, accountType }, config);
            if (exempt) {
                console.log(`[SKIPPED] Post ${postV2.id} is exempt: ${exempt}.`);
                return;
            }

            console.log(`[SCHEDULING] Sending post ${postV2.id} to background queue. Waiting 5 seconds...`);
            
            // This schedules the background job to run 5 seconds from right now.
            await context.scheduler.runJob({
                name: 'delayed_post_check',
                data: { postId: postV2.id },
                runAt: new Date(Date.now() + 5000) 
            });

        } catch (error) {
            console.error(`[ERROR] Failed to schedule job for ${postV2.id}:`, error);
        }
    }
});

// 3. TRIGGER: When a new comment is submitted
Devvit.addTrigger({
    event: "CommentSubmit",
    async onEvent(event, context) {
        const commentEvent = event.comment;
        if (!commentEvent) return;

        // Cheap pre-filters using the event payload, so we don't make API calls for every comment in the sub.
        // Only replies to other comments (parent ID starts with "t1_") can be answers to the bot's question.
        if (!commentEvent.parentId?.startsWith("t1_")) return;
        // Only the Original Poster (OP) can answer the question.
        // (IDs are normalized because the event payload may or may not include the "t2_" prefix.)
        const stripT2 = (id: string) => id.replace(/^t2_/, "");
        if (event.author?.id && event.post?.authorId && stripT2(event.author.id) !== stripT2(event.post.authorId)) return;

        try {
            const fullComment = await withRetry("getCommentById", () => context.reddit.getCommentById(commentEvent.id));
            const post = await withRetry("getPostById", () => context.reddit.getPostById(fullComment.postId));

            // Check if the person commenting is the Original Poster (OP)
            if (fullComment.authorId === post.authorId) {

                // Check if the OP is replying to a comment (parent ID starts with "t1_")
                if (fullComment.parentId.startsWith("t1_")) {
                    const parentComment = await withRetry("getCommentById(parent)", () => context.reddit.getCommentById(fullComment.parentId));

                    // SECURITY: Only the bot's own AI question counts. Otherwise OP could post a comment
                    // containing the question text and reply to it to self-approve.
                    const appUser = await withRetry("getAppUser", () => context.reddit.getAppUser());
                    const appUsername = appUser.username.toLowerCase();
                    if (parentComment.authorName.toLowerCase() === appUsername && await isPendingAiQuestion(context, parentComment)) {
                        await handleOpAnswer(context, post, parentComment, fullComment, appUsername, commentEvent.spam);
                    }
                }
            }
        } catch (error) {
            console.error(`[ERROR] Failed to process CommentSubmit for ${commentEvent.id}:`, error);
        }
    }
});

// Run the rule checks again on whatever was added since `previousBody`. The caller checks that the post isn't exempt.
async function recheckEditedPost(ctx: Ctx, config: AppSettings, post: Post, previousBody: string): Promise<void> {
    const appUser = await withRetry("getAppUser", () => ctx.reddit.getAppUser());
    const appUsername = appUser.username.toLowerCase();

    // Leave posts alone that were deleted, removed by Reddit admins, or removed by a human moderator
    const isFiltered = FILTER_REMOVAL_CATEGORIES.includes(post.removedByCategory ?? "");
    if (["deleted", "author", "content_takedown"].includes(post.removedByCategory ?? "")) return;
    const removedByBot = post.isRemoved() && (post.removedBy ?? "").toLowerCase() === appUsername;
    if (post.isRemoved() && !isFiltered && !removedByBot) {
        console.log(`[EDIT SKIPPED] Post ${post.id} was removed by u/${post.removedBy ?? "unknown"}. Not interacting.`);
        return;
    }

    // Removed by the bot: only re-check while it's waiting for the AI answer (not after a rule removal or timeout)
    const aiQuestions = await getPendingAiQuestions(ctx, post.id, appUsername);
    if (removedByBot && aiQuestions.length === 0) return;

    if (!(await runRuleChecks(ctx, config, post, previousBody))) return;

    // The post is gone for good now: answering the AI question must no longer approve it
    for (const question of aiQuestions) {
        await closeAiQuestion(ctx, question.id);
        await bestEffort("aiQuestion.edit", () => question.edit({ text: config.texts.aiQuestionWithdrawn }));
        await bestEffort("aiQuestion.lock", () => question.lock());
        await bestEffort("aiQuestion.approve", () => question.approve());
    }
    await deleteReviewNotices(ctx, post.id, appUsername, "removed after an edit");
}

// Check an edit from the post's first minute later. Only the first edit schedules the job: it compares the original
// body with the body at that time, so it covers all edits until then.
async function scheduleEarlyEditCheck(ctx: Ctx, post: Post, previousBody: string): Promise<void> {
    await ctx.redis.set(earlyEditKey(post.id), JSON.stringify(previousBody), { nx: true, expiration: new Date(Date.now() + 10 * 60 * 1000) });
    try {
        await ctx.scheduler.runJob({
            name: 'early_edit_check',
            data: { postId: post.id },
            runAt: new Date(post.createdAt.getTime() + EARLY_EDIT_MS + 5000),
        });
        console.log(`[EARLY EDIT] Post ${post.id} was edited in its first minute. Checking it again after that.`);
    } catch (e) {
        await ctx.redis.del(earlyEditKey(post.id)); // so the next edit is checked
        throw e;
    }
}

Devvit.addSchedulerJob({
    name: 'early_edit_check',
    onRun: async (event, context) => {
        const postId = event.data!.postId as string;
        try {
            const saved = await context.redis.get(earlyEditKey(postId));
            if (!saved) return;
            // Deleted before the post is loaded: edits from now on are checked by the trigger again
            await context.redis.del(earlyEditKey(postId));

            const previousBody = JSON.parse(saved) as string;
            const post = await withRetry("getPostById", () => context.reddit.getPostById(postId));
            if ((post.body ?? "") === previousBody) return;
            const config = await getSettings(context);
            if (!config.active || !config.enabled.enableEditRechecks) return;
            // Posts by apps never get here (see PostUpdate), but the flair may be new
            const exempt = getExemption(post, config);
            if (exempt) {
                console.log(`[EDIT SKIPPED] Post ${post.id} is exempt: ${exempt}.`);
                return;
            }
            await recheckEditedPost(context, config, post, previousBody);
        } catch (error) {
            console.error(`[ERROR] in early_edit_check for ${postId}:`, error);
        }
    }
});

// 4. TRIGGER: When a post is edited, run the rule checks again on whatever the edit added
// (e.g. a link to a brand-new GitHub repo added after the bot's first check)
Devvit.addTrigger({
    event: "PostUpdate",
    async onEvent(event, context) {
        const postId = event.post?.id;
        if (!postId) return;

        try {
            const post = await withRetry("getPostById", () => context.reddit.getPostById(postId));
            // Only body edits matter (title and links can't be edited)
            if ((post.body ?? "") === (event.previousBody ?? "")) return;
            const config = await getSettings(context);
            if (!config.active || !config.enabled.enableEditRechecks) return;
            const accountType = event.author?.accountType;
            const exempt = getExemption(post, config, accountType);
            if (exempt) {
                console.log(`[EDIT SKIPPED] Post ${post.id} is exempt: ${exempt} (account type: ${JSON.stringify(accountType)}).`);
                return;
            }

            // An early edit is still waiting for its check, which will cover this edit too
            if (await context.redis.get(earlyEditKey(post.id))) return;
            const previousBody = event.previousBody ?? "";
            if (Date.now() - post.createdAt.getTime() < EARLY_EDIT_MS) {
                await scheduleEarlyEditCheck(context, post, previousBody);
                return;
            }
            await recheckEditedPost(context, config, post, previousBody);
        } catch (error) {
            console.error(`[ERROR] Failed to process PostUpdate for ${postId}:`, error);
        }
    }
});

// 5. TRIGGER: When a post gets approved, delete the bot's "waiting for manual review" notice
Devvit.addTrigger({
    event: "ModAction",
    async onEvent(event, context) {
        if (event.action !== "approvelink") return;
        const postId = event.targetPost?.id;
        if (!postId) return;

        try {
            const appUser = await withRetry("getAppUser", () => context.reddit.getAppUser());
            await deleteReviewNotices(context, postId, appUser.username.toLowerCase(), `approved by u/${event.moderator?.name ?? "unknown"}`);
        } catch (error) {
            console.error(`[ERROR] Failed to process ModAction for ${postId}:`, error);
        }
    }
});

export default Devvit;