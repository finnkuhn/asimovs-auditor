// Recognizes a plain "No AI" answer to the bot's AI question.
// Deliberately strict: only short answers that say nothing but "no AI was used" match, so a reply like
// "No AI, except for the README" is treated as an explanation (kept visible) instead.

const NO_AI_PATTERNS: RegExp[] = [
    // "No AI", "No", "Nope", "None", "Zero AI", "No AI was used", "No AI used at all", "No AI involved"
    /^(?:no|nope|none|nah|zero|0)(?: ai)?(?: (?:was|is|has been|were))?(?: (?:used|involved))?(?: (?:at all|whatsoever))?$/,
    // "I didn't use AI", "I did not use any AI", "We never used AI at all", "Didn't use AI"
    /^(?:i |we )?(?:did not|didnt|have not|havent|never) (?:use|used) (?:any )?ai(?: at all| whatsoever)?$/,
    // "AI was not used", "AI wasn't used", "No AI was used for this", "No AI was used in this project/post"
    /^ai (?:was not|wasnt|is not|isnt) used(?: at all)?$/,
    /^no ai (?:was |is )?used (?:for|in) (?:this|the|my) (?:post|project|post project|project post|app|tool)$/,
    // "Not used", "Not at all"
    /^not (?:used|at all)$/,
];

export function normalizeAnswer(text: string): string {
    return (text ?? "")
        .toLowerCase()
        .replace(/[’']/g, "")       // didn't -> didnt
        .replace(/[^a-z0-9]+/g, " ")     // markdown, punctuation, emoji, line breaks -> spaces
        .trim()
        .replace(/\s+/g, " ");
}

// For the subreddit's own answers, which may be in any language: ignores case, punctuation and formatting
function plainText(text: string): string {
    return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// `moreAnswers`: whole answers from the settings that also mean "No AI"
export function isNoAiAnswer(text: string, moreAnswers: string[] = []): boolean {
    const plain = plainText(text ?? "");
    if (plain !== "" && moreAnswers.some(answer => plainText(answer) === plain)) return true;
    const answer = normalizeAnswer(text);
    if (!answer || answer.length > 60) return false;
    return NO_AI_PATTERNS.some(pattern => pattern.test(answer));
}
