// Which posts the bot leaves alone completely: no checks, no removal, no AI question, no timeout.
// Pure functions without imports, so they can be tested without Reddit (see test/exempt.test.ts).

// AccountTypeV2.ACCOUNT_TYPE_APP in @devvit/protos. Events may carry the number or the enum's name.
const APP_ACCOUNT_TYPES = ["3", "ACCOUNT_TYPE_APP", "APP"];

export interface PostFacts {
    authorName: string | undefined;
    // Only trigger events have this. Leave it out where it isn't known (scheduled jobs).
    accountType?: unknown;
    flairText?: string | undefined;
    flairTemplateId?: string | undefined;
}

export interface ExemptionRules {
    exemptUsernames: string[]; // with or without "u/"
    exemptFlairs: string[];    // names or template IDs
}

export function isAppAccount(accountType: unknown): boolean {
    return APP_ACCOUNT_TYPES.includes(String(accountType).trim().toUpperCase());
}

function normalizeUsername(name: string): string {
    return name.trim().toLowerCase().replace(/^\/?u\//, "");
}

// Phones and Macs like to turn ' into ’
function normalizeFlair(flair: string): string {
    return flair.trim().toLowerCase().replace(/[‘’]/g, "'");
}

// Why the post is exempt (for the log), or undefined if it has to be checked like any other post
export function exemptionReason(post: PostFacts, rules: ExemptionRules): string | undefined {
    const author = normalizeUsername(post.authorName ?? "");
    if (author === "automoderator") return "by AutoModerator";
    if (isAppAccount(post.accountType)) return `by an app (u/${post.authorName ?? "unknown"})`;
    if (author !== "" && rules.exemptUsernames.some(name => normalizeUsername(name) === author)) {
        return `by the exempt account u/${post.authorName}`;
    }

    // The whole name has to match, so "Not Asimov's Apps" isn't exempt
    const postFlairs = [post.flairText, post.flairTemplateId].map(flair => normalizeFlair(flair ?? "")).filter(flair => flair !== "");
    if (rules.exemptFlairs.some(flair => postFlairs.includes(normalizeFlair(flair)))) {
        return `exempt flair "${post.flairText || post.flairTemplateId}"`;
    }
    return undefined;
}
