// Matching flairs and links from the settings, and filling in messages. Pure functions without imports, so they can be
// tested without Reddit (see test/match.test.ts).

// Does the post flair contain one of the texts, or have one of the template IDs?
export function hasFlair(flair: { text?: string | undefined, templateId?: string | undefined } | undefined, wanted: string[]): boolean {
    const text = (flair?.text ?? "").toLowerCase();
    const templateId = (flair?.templateId ?? "").toLowerCase();
    return wanted.map(item => item.trim().toLowerCase()).filter(item => item !== "").some(item => text.includes(item) || templateId === item);
}

// Undo markdown escaping. Reddit's rich-text editor stores links behind text as
// "[text](https://github.com/foo\_bar/baz)", which would otherwise break the match.
export function unescapeMarkdown(text: string): string {
    return text.replace(/\\([^a-zA-Z0-9\s])/g, "$1");
}

// Does the text contain a link that starts with one of these addresses ("example.com" or "example.com/some/path")?
// Other subdomains don't count, except www.
export function hasLinkTo(text: string | undefined, addresses: string[]): boolean {
    if (!text) return false;
    const unescaped = unescapeMarkdown(text);
    return addresses.some(address => {
        const plain = address.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "");
        if (plain === "") return false;
        const end = /[a-z0-9]$/i.test(plain) ? "(?![a-z0-9-]|\\.[a-z0-9])" : "";
        return new RegExp(`(?<![a-z0-9.-])(?:https?:\\/\\/)?(?:www\\.)?${plain.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")}${end}`, "i").test(unescaped);
    });
}

// Replaces {name} with its value. Unknown names stay as they are.
export function fillIn(text: string, values: Record<string, string>): string {
    return text.replace(/\{([a-z]+)\}/g, (match, name: string) => Object.hasOwn(values, name) ? values[name] : match);
}

// Users can write some flairs themselves, so nothing in them may turn into a link or formatting in the bot's comment
export function plainFlair(text: string): string {
    return text.replace(/[[\]()*_~`<>#\\|^]/g, "").replace(/https?:\/\//gi, "").replace(/\s+/g, " ").trim().slice(0, 100);
}
