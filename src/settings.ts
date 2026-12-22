// The app's settings: which checks run, their limits, the removal reasons, and every message the bot posts.
// Mods can change them in the app's settings for the subreddit
// (developers.reddit.com → r/selfhosted → Asimov's Auditor → Settings) without a new release.
// The values here are the defaults, used for settings that were never saved (and for empty messages).
// "{hours}" in a message is replaced with how long OP has to answer the AI question.

import type { SettingsFormField } from "@devvit/public-api";

export const PINNED_POST_URL = "https://www.reddit.com/r/selfhosted/comments/1sey9ch/quarter_2_update_revisiting_rules_again/";

export const TEXT_DEFAULTS = {
    aiQuestionAsk: `Thanks for posting to r/selfhosted. Your post has been temporarily removed until you reply to this comment. If AI was used to create the project you mention, or to write this post, please reply here explaining how. Otherwise, please reply "No AI". Once you reply, your post will be approved automatically. If you don't reply within {hours} hours, your post will be removed. To learn more about why this is required, please see our [pinned post](${PINNED_POST_URL}).`,
    aiQuestionAnswered: "OP has replied below about whether and how AI was used in this post/project.",
    aiQuestionNoAi: "OP stated that no AI was used for this post/project.",
    aiQuestionExpired: "This question wasn't answered within {hours} hours.",
    aiNoAnswerMsg: `Thanks for posting to r/selfhosted. Your post has been removed because you didn't reply to the bot's question about AI use within {hours} hours. You're welcome to post it again as long as it complies with all of our rules. Just make sure to reply to the bot's question when you do. To learn more about why this is required, please see our [pinned post](${PINNED_POST_URL}).`,
    aiQuestionWithdrawn: "This question no longer applies because the post was removed for breaking a rule.",
    reviewPendingMsg: "Thanks for your reply! Your post (or your reply) was caught by Reddit's filters, so it can't be approved automatically. It is now in the mod queue and will be reviewed by a moderator in due course. This can take a while, so please don't repost it in the meantime. This comment will be removed once your post has been approved.",
    projectTooNewMsg: `Thanks for posting to r/selfhosted. Your post has been removed. Please share your project in the [current New Project Megathread](https://www.reddit.com/r/selfhosted/search/?q="New%20Project%20Megathread%20-"&type=posts&sort=new) instead or see rule 6 for more information.`,
    lowEffortFormattingMsg: `Thanks for posting to r/selfhosted. Your post has been removed as low effort because its formatting is broken: it contains Markdown that wasn't rendered, so things like \`**bold**\` or \`## Heading\` show up as literal asterisks and hashes. This usually happens when AI-generated text is pasted into the default Rich Text editor.

You're welcome to post it again (as long as it complies with all of our rules) after fixing the formatting. Either:

* click **Markdown Editor** when creating your post and paste your text there, so the Markdown is rendered, or
* stay in the Rich Text editor, remove the \`*\` and \`#\` characters, and use the editor's formatting buttons instead.

Please check the preview before posting. See Reddit's [Formatting Guide](https://support.reddithelp.com/hc/en-us/articles/360043033952-Formatting-Guide) for more information.`,
    wednesdayExceptionMsg: "Thanks for posting to r/selfhosted. Your post has been removed. Please check the day of the week and make sure it is Wednesday (see rule 5 for more information).",
    appStoreLinkMsg: "Thanks for posting to r/selfhosted. Your post has been removed because it links to an app store (App Store / Google Play). Posts like this are only allowed on Wednesdays, so please post it again on a Wednesday (see rule 5 for more information).",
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
};
export type SwitchKey = keyof typeof SWITCH_DEFAULTS;

export const LIMIT_DEFAULTS = {
    aiAnswerTimeoutHours: 3,
    minRepoAgeMonths: 3,
};

// Comma-separated lists
export const FLAIR_DEFAULTS = {
    wednesdayFlairIds: "587d404a-7e68-11e9-bd12-0eb480af1d48", // Personal Dashboard
    wednesdayFlairTexts: "Wednesday Exception",
};

// Posts the bot leaves alone completely (see exempt.ts). Comma-separated lists.
export const EXEMPT_DEFAULTS = {
    exemptUsernames: "asimovs-awards",
    exemptFlairs: "Asimov's Apps",
};

// Removal reason IDs (from https://developers.reddit.com/apps/removalreasonids). Empty = a normal mod note.
export const REASON_DEFAULTS = {
    reasonWednesday: "b82f1872-23b1-468e-8b5d-d2514110fcc2",
    reasonLowEffort: "736f99f9-fcef-49b3-8078-ef9ab306c34f",
    reasonRepoTooNew: "015176e6-83e3-4b30-8258-47fbb4d2ed16",
    reasonNoAnswer: "",
};
export type ReasonKey = keyof typeof REASON_DEFAULTS;

export interface AppSettings {
    enabled: Record<SwitchKey, boolean>;
    aiAnswerTimeoutHours: number;
    minRepoAgeMonths: number;
    wednesdayFlairIds: string[];
    wednesdayFlairTexts: string[]; // lowercase
    exemptUsernames: string[];
    exemptFlairs: string[]; // names or template IDs
    reasons: Record<ReasonKey, string>;
    texts: Texts;
}

const HOURS_HINT = " {hours} is replaced with the answer time limit.";

function textField(name: TextKey, label: string, helpText: string): SettingsFormField {
    return {
        type: "paragraph",
        name,
        label,
        helpText,
        defaultValue: TEXT_DEFAULTS[name],
        onValidate: ({ value }) => (value ?? "").trim() === "" ? "This message can't be empty." : undefined,
    };
}

function switchField(name: SwitchKey, label: string, helpText: string): SettingsFormField {
    return { type: "boolean", name, label, helpText, defaultValue: SWITCH_DEFAULTS[name] };
}

function numberField(name: keyof typeof LIMIT_DEFAULTS, label: string, helpText: string, min: number, max: number): SettingsFormField {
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reasonField(name: ReasonKey, label: string): SettingsFormField {
    return {
        type: "string",
        name,
        label,
        helpText: "Removal reason ID (see developers.reddit.com/apps/removalreasonids). If it's empty or doesn't exist in this subreddit, the bot leaves a normal mod note instead.",
        defaultValue: REASON_DEFAULTS[name],
        onValidate: ({ value }) => (value ?? "").trim() === "" || UUID_RE.test((value ?? "").trim()) ? undefined : "This doesn't look like a removal reason ID.",
    };
}

// The settings page, grouped by feature
export const SETTINGS: SettingsFormField[] = [
    {
        type: "group",
        label: "Checks",
        fields: [
            switchField("enableAiQuestion", "Ask the AI question", "Remove new posts until OP explains AI use (or replies \"No AI\")."),
            switchField("enableWednesdayFlairCheck", "Wednesday-only flairs", "Remove posts with a Wednesday-only flair outside Wednesday."),
            switchField("enableAppStoreCheck", "App store links (Wednesday only)", "Remove posts linking to the App Store, TestFlight or Google Play outside Wednesday."),
            switchField("enableFormattingCheck", "Broken formatting (low effort)", "Remove posts with literal **bold** or ## headings from unrendered Markdown."),
            switchField("enableRepoAgeCheck", "Repo age", "Remove posts linking a GitHub, GitLab or Codeberg repo younger than the minimum age."),
            switchField("enableEditRechecks", "Recheck edited posts", "Run the checks above again on content added by editing a post."),
            switchField("enableQueueCleanup", "Clear \"Removed by Reddit\" from the queue", "Every 15 minutes, remove items Reddit already took down from the mod queue."),
        ],
    },
    {
        type: "group",
        label: "Limits",
        fields: [
            numberField("aiAnswerTimeoutHours", "Time to answer the AI question (hours)", "The post is removed if OP doesn't answer within this time.", 1, 72),
            numberField("minRepoAgeMonths", "Minimum repo age (months)", "Repos younger than this are sent to the New Project Megathread.", 0, 36),
        ],
    },
    {
        type: "group",
        label: "Wednesday-only flairs",
        fields: [
            { type: "string", name: "wednesdayFlairIds", label: "Flair template IDs", helpText: "Comma-separated post flair template IDs that are only allowed on Wednesdays.", defaultValue: FLAIR_DEFAULTS.wednesdayFlairIds },
            { type: "string", name: "wednesdayFlairTexts", label: "Flair texts", helpText: "Comma-separated; any post flair containing one of these texts is only allowed on Wednesdays.", defaultValue: FLAIR_DEFAULTS.wednesdayFlairTexts },
        ],
    },
    {
        type: "group",
        label: "Exempt posts",
        helpText: "The bot leaves these posts alone: no checks and no AI question. Posts by AutoModerator and by other apps are always exempt.",
        fields: [
            { type: "string", name: "exemptUsernames", label: "Exempt accounts", helpText: "Comma-separated usernames. Only needed for apps that aren't recognized as apps automatically.", defaultValue: EXEMPT_DEFAULTS.exemptUsernames },
            { type: "string", name: "exemptFlairs", label: "Exempt post flairs", helpText: "Comma-separated post flair names or template IDs. These flairs must be mod-only, or anyone could use them to skip all checks. Asimov's Awards uses \"Asimov's Apps\" for winners' posts.", defaultValue: EXEMPT_DEFAULTS.exemptFlairs },
        ],
    },
    {
        type: "group",
        label: "Removal reasons",
        fields: [
            reasonField("reasonWednesday", "Wednesday-only (flairs and app store links)"),
            reasonField("reasonLowEffort", "Broken formatting (low effort)"),
            reasonField("reasonRepoTooNew", "Repo too new"),
            reasonField("reasonNoAnswer", "AI question not answered"),
        ],
    },
    {
        type: "group",
        label: "Messages: AI question",
        fields: [
            textField("aiQuestionAsk", "Question", "Posted (and pinned) on every post that passes the rule checks." + HOURS_HINT),
            textField("aiQuestionAnswered", "After OP explained AI use", "The question is edited to this after OP replies with anything other than \"No AI\"."),
            textField("aiQuestionNoAi", "After OP replied \"No AI\"", "The question is edited to this, and OP's reply is hidden."),
            textField("aiQuestionExpired", "After no answer in time", "The question is edited to this when OP didn't answer in time." + HOURS_HINT),
            textField("aiNoAnswerMsg", "Removal: no answer in time", "New comment telling OP the post was removed because they didn't answer." + HOURS_HINT),
            textField("aiQuestionWithdrawn", "After a rule removal on edit", "The question is edited to this when an edit to the post breaks a rule."),
            textField("reviewPendingMsg", "Waiting for manual review", "Posted when Reddit's filters stop the bot from approving the post. Deleted once the post is approved."),
        ],
    },
    {
        type: "group",
        label: "Messages: removals",
        fields: [
            textField("projectTooNewMsg", "Project too new", "Repo younger than the minimum repo age. Asimov's Awards finds these posts by a phrase in this message: keep \"New Project Megathread\" or \"the project is too new\" in it, or add the new wording in the settings of Asimov's Awards."),
            textField("lowEffortFormattingMsg", "Broken formatting (low effort)", "Literal **bold** or ## headings from unrendered Markdown."),
            textField("wednesdayExceptionMsg", "Wednesday-only flair", "Wednesday-only flair outside Wednesday."),
            textField("appStoreLinkMsg", "App store link", "App Store, TestFlight or Google Play link outside Wednesday."),
        ],
    },
];

function list(value: string): string[] {
    return value.split(",").map(item => item.trim()).filter(item => item !== "");
}

// Load all settings, falling back to the defaults for settings that were never saved (and empty messages)
export async function loadSettings(settings: { getAll(): Promise<Record<string, unknown>> }): Promise<AppSettings> {
    let saved: Record<string, unknown> = {};
    try {
        saved = await settings.getAll();
    } catch (e) {
        console.error(`[SETTINGS ERROR] Couldn't load settings, using the defaults:`, e);
    }
    const str = (key: string, fallback: string) => typeof saved[key] === "string" ? (saved[key] as string).trim() : fallback;

    const enabled = {} as Record<SwitchKey, boolean>;
    for (const key of Object.keys(SWITCH_DEFAULTS) as SwitchKey[]) {
        enabled[key] = typeof saved[key] === "boolean" ? saved[key] as boolean : SWITCH_DEFAULTS[key];
    }

    const num = (key: keyof typeof LIMIT_DEFAULTS, min: number, max: number) => {
        const value = Number(saved[key]);
        return saved[key] !== undefined && saved[key] !== "" && Number.isFinite(value) && value >= min && value <= max ? value : LIMIT_DEFAULTS[key];
    };
    const aiAnswerTimeoutHours = num("aiAnswerTimeoutHours", 1, 72);

    const reasons = {} as Record<ReasonKey, string>;
    for (const key of Object.keys(REASON_DEFAULTS) as ReasonKey[]) {
        reasons[key] = str(key, REASON_DEFAULTS[key]);
    }

    const texts = {} as Texts;
    for (const key of Object.keys(TEXT_DEFAULTS) as TextKey[]) {
        const value = saved[key];
        const text = typeof value === "string" && value.trim() !== "" ? value : TEXT_DEFAULTS[key];
        texts[key] = text.replaceAll("{hours}", String(aiAnswerTimeoutHours));
    }

    return {
        enabled,
        aiAnswerTimeoutHours,
        minRepoAgeMonths: num("minRepoAgeMonths", 0, 36),
        wednesdayFlairIds: list(str("wednesdayFlairIds", FLAIR_DEFAULTS.wednesdayFlairIds)),
        wednesdayFlairTexts: list(str("wednesdayFlairTexts", FLAIR_DEFAULTS.wednesdayFlairTexts)).map(t => t.toLowerCase()),
        exemptUsernames: list(str("exemptUsernames", EXEMPT_DEFAULTS.exemptUsernames)),
        exemptFlairs: list(str("exemptFlairs", EXEMPT_DEFAULTS.exemptFlairs)),
        reasons,
        texts,
    };
}
