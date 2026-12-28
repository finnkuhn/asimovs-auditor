// The app's settings: which checks run, their limits, days, flairs and removal reasons, and every message the bot posts.
// Mods can change them in the app's settings for the subreddit
// (developers.reddit.com → the subreddit → Asimov's Auditor → Settings) without a new release.
// The values here are the defaults, used for settings that were never saved (and for empty messages).
//
// The settings page itself is in devvit.json. After changing SETTINGS, run "npm run settings" to update it.
//
// Setting names and their defaults must stay as they are: the app can't change saved settings, so renaming one resets it,
// and another default changes the bot in every subreddit where the setting was never saved.

import { fillIn } from "./match.ts";
import { ANYWHERE, isTimeZone, parseDays, type Days } from "./schedule.ts";

// A field on the settings page
interface BaseField<Type extends string, Value> {
    type: Type;
    name: string;
    label: string;
    helpText?: string;
    defaultValue: Value;
    // Returns what's wrong with a value. Called when a moderator saves the settings.
    onValidate?: (event: { value: Value | undefined }) => string | undefined;
}
interface Options { options: { label: string, value: string }[] }
export type SettingsField = BaseField<"string" | "paragraph", string> | BaseField<"number", number> | BaseField<"boolean", boolean>
    | (BaseField<"select", string> & Options) | (BaseField<"multiSelect", string[]> & Options);
export interface SettingsGroup { type: "group", label: string, helpText?: string, fields: SettingsField[] }

// remove: remove the post until OP answers. keep: leave it up, and remove it if OP doesn't answer in time.
// ask: leave it up either way.
export type AiMode = "remove" | "keep" | "ask";

// Subreddits that used the bot before it could be set up for others. Defaults that only make sense there (their own
// wording, removal reasons and the "Active" setting) keep working for them without anyone having to save the settings.
const ORIGINAL_SUBREDDITS = ["selfhosted", "selfhostedtbot", "asimovs_auditor_dev"];
export function isOriginalSubreddit(subredditName: string): boolean {
    return ORIGINAL_SUBREDDITS.includes(subredditName.toLowerCase());
}

export const PINNED_POST_URL = "https://www.reddit.com/r/selfhosted/comments/1sey9ch/quarter_2_update_revisiting_rules_again/";

// The messages shown in the settings, for any subreddit
export const TEXT_DEFAULTS = {
    aiQuestionAsk: `Thanks for posting to r/{subreddit}. Your post has been temporarily removed until you reply to this comment. If AI was used to create the project you mention, or to write this post, please reply here explaining how. Otherwise, please reply "No AI". Once you reply, your post will be approved automatically. If you don't reply within {hours} hours, your post will be removed.`,
    aiQuestionAnswered: "OP has replied below about whether and how AI was used in this post/project.",
    aiQuestionNoAi: "OP stated that no AI was used for this post/project.",
    aiQuestionExpired: "This question wasn't answered within {hours} hours.",
    aiQuestionWithdrawn: "This question no longer applies because the post was removed for breaking a rule.",
    reviewPendingMsg: "Thanks for your reply! Your post (or your reply) was caught by Reddit's filters, so it can't be approved automatically. It is now in the mod queue and will be reviewed by a moderator in due course. This can take a while, so please don't repost it in the meantime. This comment will be removed once your post has been approved.",
    aiNoAnswerMsg: `Thanks for posting to r/{subreddit}. Your post has been removed because you didn't reply to the bot's question about AI use within {hours} hours. You're welcome to post it again as long as it complies with all of our rules. Just make sure to reply to the bot's question when you do.`,
    projectTooNewMsg: `Thanks for posting to r/{subreddit}. Your post has been removed because the project is too new. Projects need to be at least {months} months old. Please see our rules for more information.`,
    lowEffortFormattingMsg: `Thanks for posting to r/{subreddit}. Your post has been removed as low effort because its formatting is broken: it contains Markdown that wasn't rendered, so things like \`**bold**\` or \`## Heading\` show up as literal asterisks and hashes. This usually happens when AI-generated text is pasted into the default Rich Text editor.

You're welcome to post it again (as long as it complies with all of our rules) after fixing the formatting. Either:

* click **Markdown Editor** when creating your post and paste your text there, so the Markdown is rendered, or
* stay in the Rich Text editor, remove the \`*\` and \`#\` characters, and use the editor's formatting buttons instead.

Please check the preview before posting. See Reddit's [Formatting Guide](https://support.reddithelp.com/hc/en-us/articles/360043033952-Formatting-Guide) for more information.`,
    wednesdayExceptionMsg: `Thanks for posting to r/{subreddit}. Your post has been removed because posts with the flair "{flair}" are only allowed on certain days ({days}). Please see our rules for more information.`,
    appStoreLinkMsg: `Thanks for posting to r/{subreddit}. Your post has been removed because it contains a link that is only allowed on certain days ({days}). Please see our rules for more information.`,
};

// r/selfhosted's own wording. Used there as long as the message in the settings is still the default above.
export const ORIGINAL_TEXTS: Partial<Record<TextKey, string>> = {
    aiQuestionAsk: `Thanks for posting to r/selfhosted. Your post has been temporarily removed until you reply to this comment. If AI was used to create the project you mention, or to write this post, please reply here explaining how. Otherwise, please reply "No AI". Once you reply, your post will be approved automatically. If you don't reply within {hours} hours, your post will be removed. To learn more about why this is required, please see our [pinned post](${PINNED_POST_URL}).`,
    aiNoAnswerMsg: `Thanks for posting to r/selfhosted. Your post has been removed because you didn't reply to the bot's question about AI use within {hours} hours. You're welcome to post it again as long as it complies with all of our rules. Just make sure to reply to the bot's question when you do. To learn more about why this is required, please see our [pinned post](${PINNED_POST_URL}).`,
    projectTooNewMsg: `Thanks for posting to r/selfhosted. Your post has been removed. Please share your project in the [current New Project Megathread](https://www.reddit.com/r/selfhosted/search/?q="New%20Project%20Megathread%20-"&type=posts&sort=new) instead or see rule 6 for more information.`,
    lowEffortFormattingMsg: `Thanks for posting to r/selfhosted. Your post has been removed as low effort because its formatting is broken: it contains Markdown that wasn't rendered, so things like \`**bold**\` or \`## Heading\` show up as literal asterisks and hashes. This usually happens when AI-generated text is pasted into the default Rich Text editor.

You're welcome to post it again (as long as it complies with all of our rules) after fixing the formatting. Either:

* click **Markdown Editor** when creating your post and paste your text there, so the Markdown is rendered, or
* stay in the Rich Text editor, remove the \`*\` and \`#\` characters, and use the editor's formatting buttons instead.

Please check the preview before posting. See Reddit's [Formatting Guide](https://support.reddithelp.com/hc/en-us/articles/360043033952-Formatting-Guide) for more information.`,
    wednesdayExceptionMsg: "Thanks for posting to r/selfhosted. Your post has been removed. Please check the day of the week and make sure it is Wednesday (see rule 5 for more information).",
    appStoreLinkMsg: "Thanks for posting to r/selfhosted. Your post has been removed because it links to an app store (App Store / Google Play). Posts like this are only allowed on Wednesdays, so please post it again on a Wednesday (see rule 5 for more information).",
};

// The question's default if posts stay up while OP is asked, since the normal one says that the post was removed
const ASK_WHILE_UP = `Thanks for posting to r/{subreddit}. If AI was used to create the project you mention, or to write this post, please reply to this comment explaining how. Otherwise, please reply "No AI".`;
const AI_QUESTION_KEPT_UP: Record<Exclude<AiMode, "remove">, string> = {
    keep: `${ASK_WHILE_UP} If you don't reply within {hours} hours, your post will be removed.`,
    ask: ASK_WHILE_UP,
};

export type TextKey = keyof typeof TEXT_DEFAULTS;
export type Texts = Record<TextKey, string>;

// Switches for each check. All on by default.
export const SWITCH_DEFAULTS = {
    enableAiQuestion: true,
    enableWednesdayFlairCheck: true,
    enableAppStoreCheck: true,
    enableFormattingCheck: true,
    enableRepoAgeCheck: true,
    enableEditRechecks: true,
    enableQueueCleanup: true,
    hideNoAiReply: true,
};
export type SwitchKey = keyof typeof SWITCH_DEFAULTS;

export const LIMIT_DEFAULTS = {
    aiAnswerTimeoutHours: 3,
    minRepoAgeMonths: 3,
    formattingMinMarks: 2,
};

// Comma-separated lists, and the days the first flair rule applies to
export const FLAIR_DEFAULTS = {
    wednesdayFlairIds: "587d404a-7e68-11e9-bd12-0eb480af1d48", // Personal Dashboard in r/selfhosted
    wednesdayFlairTexts: "Wednesday Exception",
    wednesdayFlairDays: "Wednesday",
};
// The other flair rules. They have the settings flair2Flairs, flair2Days, flair2Reason and flair2Message, and so on.
const EXTRA_FLAIR_RULES = [2, 3, 4];

export const LINK_DEFAULTS = {
    appLinkAddresses: "apps.apple.com/, itunes.apple.com/, testflight.apple.com/, play.google.com/store/apps",
    appLinkDays: "Wednesday",
};

export type RepoHost = "GitHub" | "GitLab" | "Codeberg";
export const REPO_HOSTS: RepoHost[] = ["GitHub", "GitLab", "Codeberg"];

// Posts the bot leaves alone completely (see exempt.ts). Comma-separated lists.
export const EXEMPT_DEFAULTS = {
    exemptUsernames: "asimovs-awards",
    exemptFlairs: "Asimov's Apps",
};

// Titles or IDs of removal reasons. Empty = a normal mod note. The IDs are r/selfhosted's and ignored everywhere else.
export const REASON_DEFAULTS = {
    reasonWednesday: "b82f1872-23b1-468e-8b5d-d2514110fcc2",
    reasonLowEffort: "736f99f9-fcef-49b3-8078-ef9ab306c34f",
    reasonRepoTooNew: "015176e6-83e3-4b30-8258-47fbb4d2ed16",
    reasonNoAnswer: "",
};
export type ReasonKey = keyof typeof REASON_DEFAULTS;

// Posts with one of these flairs are only allowed on these days
export interface FlairRule {
    flairs: string[]; // texts or template IDs
    days: Days;
    reason: string;
    message: string;
}

export interface AppSettings {
    enabled: Record<SwitchKey, boolean>;
    aiAnswerTimeoutHours: number;
    minRepoAgeMonths: number;
    active: boolean;
    timeZone: string;           // or "anywhere"
    flairRules: FlairRule[];
    linkAddresses: string[];
    linkDays: Days | undefined; // undefined = no rule
    reasonLink: string;
    repoHosts: RepoHost[];
    projectDays: Days | undefined; // when new projects are allowed. undefined = never
    projectSkipFlairs: string[];
    aiMode: AiMode;
    aiOnlyFlairs: string[];     // empty = every post
    aiSkipFlairs: string[];
    noAiAnswers: string[];
    formattingMinMarks: number;
    exemptUsernames: string[];
    exemptFlairs: string[]; // names or template IDs
    reasons: Record<ReasonKey, string>;
    texts: Texts;
}

const COMMON_HINT = " You can use {subreddit} and {hours} (the time to answer).";
const REMOVAL_HINT = " You can use {subreddit}";
const FLAIR_LIST_HINT = "Comma-separated flair texts or template IDs. A text also matches flairs that contain it.";
const DAYS_HINT = "Weekdays, dates or ranges, separated by commas: \"Wednesday\", \"Friday to Sunday\", \"1st\", \"12-24 to 12-26\" (month-day), \"2027-01-15\" or \"never\".";
const REASON_HINT = "Title or ID of one of your subreddit's removal reasons. Empty, or not found: the bot leaves a normal mod note instead.";

function textField(name: string, label: string, helpText: string, defaultValue: string): SettingsField {
    return {
        type: "paragraph",
        name,
        label,
        helpText,
        defaultValue,
        onValidate: ({ value }) => (value ?? "").trim() === "" ? "This message can't be empty." : undefined,
    };
}

function messageField(name: TextKey, label: string, helpText: string): SettingsField {
    return textField(name, label, helpText, TEXT_DEFAULTS[name]);
}

function stringField(name: string, label: string, helpText: string, defaultValue = ""): SettingsField {
    return { type: "string", name, label, helpText, defaultValue };
}

function daysField(name: string, label: string, helpText: string, defaultValue = ""): SettingsField {
    return {
        type: "string",
        name,
        label,
        helpText,
        defaultValue,
        onValidate: ({ value }) => {
            const { invalid } = parseDays(value ?? "");
            return invalid.length > 0 ? `I don't understand "${invalid[0]}". Try "Wednesday", "Friday to Sunday" or "12-24 to 12-26".` : undefined;
        },
    };
}

function switchField(name: SwitchKey, label: string, helpText: string): SettingsField {
    return { type: "boolean", name, label, helpText, defaultValue: SWITCH_DEFAULTS[name] };
}

function numberField(name: keyof typeof LIMIT_DEFAULTS, label: string, helpText: string, min: number, max: number): SettingsField {
    return {
        type: "number",
        name,
        label,
        helpText,
        defaultValue: LIMIT_DEFAULTS[name],
        onValidate: ({ value }) =>
            value === undefined || !Number.isFinite(value) || value < min || value > max ? `Enter a number from ${min} to ${max}.` : undefined,
    };
}

function flairRuleGroup(n: number): SettingsGroup {
    return {
        type: "group",
        label: `Flair rule ${n}`,
        helpText: "Another set of flairs with its own days, removal reason and message. Not used while the flairs or days are empty.",
        fields: [
            stringField(`flair${n}Flairs`, "Flairs", FLAIR_LIST_HINT),
            daysField(`flair${n}Days`, "Allowed days", DAYS_HINT),
            stringField(`flair${n}Reason`, "Removal reason", REASON_HINT),
            textField(`flair${n}Message`, "Message", `Posted when a post is removed.${REMOVAL_HINT}, {flair} and {days}.`, TEXT_DEFAULTS.wednesdayExceptionMsg),
        ],
    };
}

// The settings page, grouped by feature
export const SETTINGS: SettingsGroup[] = [
    {
        type: "group",
        label: "General",
        fields: [
            {
                type: "select",
                name: "botActive",
                label: "Active",
                helpText: "Go through the settings first: once active, the bot removes posts. Turning it off stops new checks and questions, but answers to questions it already asked still count.",
                options: [
                    { label: "Default (on in r/selfhosted, off everywhere else)", value: "auto" },
                    { label: "On", value: "on" },
                    { label: "Off", value: "off" },
                ],
                defaultValue: "auto",
            },
            {
                type: "string",
                name: "dayTimeZone",
                label: "Time zone for allowed days",
                helpText: "For example Europe/Berlin, America/New_York or UTC. \"anywhere\" allows a day as long as it is that day anywhere on Earth.",
                defaultValue: ANYWHERE,
                onValidate: ({ value }) => isTimeZone(value ?? "") ? undefined : "This isn't a time zone. Use a name like Europe/Berlin, or \"anywhere\".",
            },
            switchField("enableEditRechecks", "Recheck edited posts", "Run the checks again on content added by editing a post. Added links are fine if the post was created on an allowed day."),
            switchField("enableQueueCleanup", "Clear \"Removed by Reddit\" from the queue", "Every 15 minutes, remove items Reddit already took down from the mod queue."),
        ],
    },
    {
        type: "group",
        label: "Exempt posts",
        helpText: "The bot leaves these posts alone: no checks and no AI question. Posts by AutoModerator and by other apps are always exempt.",
        fields: [
            stringField("exemptUsernames", "Exempt accounts", "Comma-separated usernames. Only needed for apps that aren't recognized as apps automatically.", EXEMPT_DEFAULTS.exemptUsernames),
            stringField("exemptFlairs", "Exempt post flairs", "Comma-separated post flair names or template IDs. These flairs must be mod-only, or anyone could use them to skip all checks. Asimov's Awards uses \"Asimov's Apps\" for winners' posts.", EXEMPT_DEFAULTS.exemptFlairs),
        ],
    },
    {
        type: "group",
        label: "New projects",
        helpText: "Removes posts that link to a code repository younger than the minimum age.",
        fields: [
            switchField("enableRepoAgeCheck", "Check the age of linked repositories", "Works with public repositories on GitHub. GitLab and Codeberg don't work yet, because Reddit hasn't approved these two sites."),
            {
                type: "multiSelect",
                name: "projectHosts",
                label: "Sites to check",
                helpText: "GitLab and Codeberg start working once Reddit approves them.",
                options: REPO_HOSTS.map(host => ({ label: host, value: host })),
                defaultValue: [...REPO_HOSTS],
            },
            numberField("minRepoAgeMonths", "Minimum repo age (months)", "Posts linking to younger repositories are removed.", 0, 36),
            daysField("projectDays", "Days when new projects are allowed", `Empty: never. ${DAYS_HINT}`),
            stringField("projectSkipFlairs", "Flairs without this check", FLAIR_LIST_HINT),
            stringField("reasonRepoTooNew", "Removal reason", `${REASON_HINT} The default ID belongs to r/selfhosted.`, REASON_DEFAULTS.reasonRepoTooNew),
            messageField("projectTooNewMsg", "Message", `${REMOVAL_HINT.trim()}, {months}, {repo} and {days}. Asimov's Awards finds these posts by a phrase in this message: keep "New Project Megathread" or "the project is too new" in it, or add the new wording in the settings of Asimov's Awards.`),
        ],
    },
    {
        type: "group",
        label: "AI question",
        helpText: "Asks OP under every new post whether and how AI was used. You can also ask something else: change the messages below.",
        fields: [
            switchField("enableAiQuestion", "Ask the AI question", "Posts are only asked about if they pass all other checks."),
            {
                type: "select",
                name: "aiMode",
                label: "What happens to the post",
                helpText: "If you change the question below, make sure it says the same.",
                options: [
                    { label: "Removed until OP answers", value: "remove" },
                    { label: "Stays up, but removed if OP doesn't answer in time", value: "keep" },
                    { label: "Always stays up", value: "ask" },
                ],
                defaultValue: "remove",
            },
            numberField("aiAnswerTimeoutHours", "Time to answer (hours)", "The post is removed if OP doesn't answer within this time.", 1, 72),
            stringField("aiOnlyFlairs", "Only ask posts with these flairs", `Empty: ask every post. ${FLAIR_LIST_HINT}`),
            stringField("aiSkipFlairs", "Don't ask posts with these flairs", FLAIR_LIST_HINT),
            {
                type: "paragraph",
                name: "noAiAnswers",
                label: "More answers that mean \"No AI\"",
                helpText: "One per line, for example in another language. The whole reply has to match. Common English answers are always recognized.",
                defaultValue: "",
            },
            switchField("hideNoAiReply", "Hide \"No AI\" replies", "The bot's comment says it instead."),
            stringField("reasonNoAnswer", "Removal reason: no answer", REASON_HINT, REASON_DEFAULTS.reasonNoAnswer),
            messageField("aiQuestionAsk", "Question", "Posted and pinned under the post." + COMMON_HINT),
            messageField("aiQuestionAnswered", "After OP explained AI use", "The question is edited to this after OP replies with anything other than \"No AI\"." + COMMON_HINT),
            messageField("aiQuestionNoAi", "After OP replied \"No AI\"", "The question is edited to this." + COMMON_HINT),
            messageField("aiQuestionExpired", "After no answer in time", "The question is edited to this when OP didn't answer in time." + COMMON_HINT),
            messageField("aiNoAnswerMsg", "Removal: no answer in time", "New comment telling OP the post was removed because they didn't answer." + COMMON_HINT),
            messageField("aiQuestionWithdrawn", "After a rule removal on edit", "The question is edited to this when an edit to the post breaks a rule." + COMMON_HINT),
            messageField("reviewPendingMsg", "Waiting for manual review", "Posted when Reddit's filters stop the bot from approving the post. Deleted once the post is approved." + COMMON_HINT),
        ],
    },
    {
        type: "group",
        label: "Flair rule 1",
        helpText: "Posts with these flairs are only allowed on certain days. There are more rules like this below, for other flairs and days.",
        fields: [
            switchField("enableWednesdayFlairCheck", "Use the flair rules", "Turns all flair rules on or off."),
            stringField("wednesdayFlairTexts", "Flair texts", "Comma-separated. Applies to every post flair that contains one of these texts.", FLAIR_DEFAULTS.wednesdayFlairTexts),
            stringField("wednesdayFlairIds", "Flair template IDs", "Comma-separated. The default ID belongs to r/selfhosted.", FLAIR_DEFAULTS.wednesdayFlairIds),
            daysField("wednesdayFlairDays", "Allowed days", `Empty: any day. ${DAYS_HINT}`, FLAIR_DEFAULTS.wednesdayFlairDays),
            stringField("reasonWednesday", "Removal reason", `${REASON_HINT} The default ID belongs to r/selfhosted.`, REASON_DEFAULTS.reasonWednesday),
            messageField("wednesdayExceptionMsg", "Message", `Posted when a post is removed.${REMOVAL_HINT}, {flair} and {days}.`),
        ],
    },
    ...EXTRA_FLAIR_RULES.map(flairRuleGroup),
    {
        type: "group",
        label: "Links allowed on certain days",
        helpText: "By default, links to app stores.",
        fields: [
            switchField("enableAppStoreCheck", "Check links", "Remove posts with these links outside the allowed days."),
            stringField("appLinkAddresses", "Links", "Comma-separated addresses, for example \"example.com\" or \"example.com/shop\". Everything below them counts, too.", LINK_DEFAULTS.appLinkAddresses),
            daysField("appLinkDays", "Allowed days", `Empty: any day. ${DAYS_HINT}`, LINK_DEFAULTS.appLinkDays),
            stringField("reasonAppLink", "Removal reason", "Title or ID of one of your subreddit's removal reasons. Empty: the same as for flair rule 1. Enter \"none\" for a normal mod note."),
            messageField("appStoreLinkMsg", "Message", `Posted when a post is removed.${REMOVAL_HINT} and {days}.`),
        ],
    },
    {
        type: "group",
        label: "Broken formatting",
        helpText: "Removes posts with literal **bold** or ## headings from unrendered Markdown, usually pasted from an AI.",
        fields: [
            switchField("enableFormattingCheck", "Check the formatting", "Asterisks and hashes in code are fine."),
            numberField("formattingMinMarks", "How many are too many", "Remove posts with at least this many literal **bold** texts and ## headings.", 1, 100),
            stringField("reasonLowEffort", "Removal reason", `${REASON_HINT} The default ID belongs to r/selfhosted.`, REASON_DEFAULTS.reasonLowEffort),
            messageField("lowEffortFormattingMsg", "Message", `Posted when a post is removed.${REMOVAL_HINT}.`),
        ],
    },
];

// The names of the settings a moderator changed. Logged on every update, to notice if saved settings got lost.
export function changedSettings(saved: Record<string, unknown>): string[] {
    const normalize = (value: unknown) => JSON.stringify([value].flat().map(item => String(item).replace(/\s+/g, " ").trim()).sort());
    return SETTINGS.flatMap(group => group.fields)
        .filter(field => saved[field.name] !== undefined && normalize(saved[field.name]) !== normalize(field.defaultValue))
        .map(field => field.name);
}

// Used by server.ts: what's wrong with the new value of a setting
export function validateSetting(name: string, value: unknown): string | undefined {
    const field = SETTINGS.flatMap(group => group.fields).find(f => f.name === name);
    return (field?.onValidate as ((event: { value: unknown }) => string | undefined) | undefined)?.({ value });
}

function list(value: string): string[] {
    return value.split(",").map(item => item.trim()).filter(item => item !== "");
}

// Saving the settings may change line breaks and spaces
function isUnchanged(text: string, defaultText: string): boolean {
    const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
    return normalize(text) === normalize(defaultText);
}

// Load all settings, falling back to the defaults for settings that were never saved (and empty messages)
export async function loadSettings(settings: { getAll(): Promise<Record<string, unknown>> }, subredditName: string): Promise<AppSettings> {
    const isOriginal = isOriginalSubreddit(subredditName);
    let saved: Record<string, unknown> = {};
    try {
        saved = await settings.getAll();
    } catch (e) {
        console.error(`[SETTINGS ERROR] Couldn't load settings, using the defaults:`, e);
    }
    const str = (key: string, fallback: string) => typeof saved[key] === "string" ? (saved[key] as string).trim() : fallback;

    // Select fields come back as an array
    const select = (key: string): string | undefined => {
        const value = Array.isArray(saved[key]) ? (saved[key] as unknown[])[0] : saved[key];
        return typeof value === "string" && value !== "" ? value : undefined;
    };
    const days = (key: string, fallback = "") => parseDays(str(key, fallback)).days;

    const enabled = {} as Record<SwitchKey, boolean>;
    for (const key of Object.keys(SWITCH_DEFAULTS) as SwitchKey[]) {
        enabled[key] = typeof saved[key] === "boolean" ? saved[key] as boolean : SWITCH_DEFAULTS[key];
    }

    const num = (key: keyof typeof LIMIT_DEFAULTS, min: number, max: number) => {
        const value = Number(saved[key]);
        return saved[key] !== undefined && saved[key] !== "" && Number.isFinite(value) && value >= min && value <= max ? value : LIMIT_DEFAULTS[key];
    };
    const aiAnswerTimeoutHours = num("aiAnswerTimeoutHours", 1, 72);

    const minRepoAgeMonths = num("minRepoAgeMonths", 0, 36);

    const reasons = {} as Record<ReasonKey, string>;
    for (const key of Object.keys(REASON_DEFAULTS) as ReasonKey[]) {
        const reason = str(key, REASON_DEFAULTS[key]);
        reasons[key] = !isOriginal && reason === REASON_DEFAULTS[key] ? "" : reason;
    }
    const reasonAppLink = str("reasonAppLink", "");

    const aiMode = select("aiMode");
    const mode: AiMode = aiMode === "keep" || aiMode === "ask" ? aiMode : "remove";

    // {flair}, {days} and {repo} are filled in when a post is removed
    const values = { subreddit: subredditName, hours: String(aiAnswerTimeoutHours), months: String(minRepoAgeMonths) };
    const texts = {} as Texts;
    for (const key of Object.keys(TEXT_DEFAULTS) as TextKey[]) {
        const value = saved[key];
        let text = typeof value === "string" && value.trim() !== "" ? value : TEXT_DEFAULTS[key];
        if (isUnchanged(text, TEXT_DEFAULTS[key])) {
            if (key === "aiQuestionAsk" && mode !== "remove") text = AI_QUESTION_KEPT_UP[mode];
            else if (isOriginal) text = ORIGINAL_TEXTS[key] ?? text;
        }
        texts[key] = fillIn(text, values);
    }

    const flairRules: FlairRule[] = [];
    const addFlairRule = (flairs: string[], allowed: Days | undefined, reason: string, message: string) => {
        if (flairs.length > 0 && allowed) flairRules.push({ flairs, days: allowed, reason, message });
    };
    addFlairRule(
        [...list(str("wednesdayFlairTexts", FLAIR_DEFAULTS.wednesdayFlairTexts)), ...list(str("wednesdayFlairIds", FLAIR_DEFAULTS.wednesdayFlairIds))],
        days("wednesdayFlairDays", FLAIR_DEFAULTS.wednesdayFlairDays), reasons.reasonWednesday, texts.wednesdayExceptionMsg);
    for (const n of EXTRA_FLAIR_RULES) {
        addFlairRule(list(str(`flair${n}Flairs`, "")), days(`flair${n}Days`), str(`flair${n}Reason`, ""),
            fillIn(str(`flair${n}Message`, "") || TEXT_DEFAULTS.wednesdayExceptionMsg, values));
    }

    const botActive = select("botActive");
    const timeZone = str("dayTimeZone", ANYWHERE);
    const hosts = saved.projectHosts;

    return {
        active: botActive === "on" || (botActive !== "off" && isOriginal),
        enabled,
        timeZone: isTimeZone(timeZone) ? timeZone : ANYWHERE,
        flairRules,
        linkAddresses: list(str("appLinkAddresses", LINK_DEFAULTS.appLinkAddresses)),
        linkDays: days("appLinkDays", LINK_DEFAULTS.appLinkDays),
        reasonLink: reasonAppLink.toLowerCase() === "none" ? "" : reasonAppLink || reasons.reasonWednesday,
        repoHosts: Array.isArray(hosts) ? REPO_HOSTS.filter(host => hosts.includes(host)) : REPO_HOSTS,
        projectDays: days("projectDays"),
        projectSkipFlairs: list(str("projectSkipFlairs", "")),
        aiMode: mode,
        aiOnlyFlairs: list(str("aiOnlyFlairs", "")),
        aiSkipFlairs: list(str("aiSkipFlairs", "")),
        noAiAnswers: str("noAiAnswers", "").split("\n").map(answer => answer.trim()).filter(answer => answer !== ""),
        formattingMinMarks: num("formattingMinMarks", 1, 100),
        aiAnswerTimeoutHours,
        minRepoAgeMonths,
        exemptUsernames: list(str("exemptUsernames", EXEMPT_DEFAULTS.exemptUsernames)),
        exemptFlairs: list(str("exemptFlairs", EXEMPT_DEFAULTS.exemptFlairs)),
        reasons,
        texts,
    };
}
