// Writes the settings page (SETTINGS in src/settings.ts) into devvit.json. Run: npm run settings
import { readFileSync, writeFileSync } from "node:fs";
import { SETTINGS } from "../src/settings.ts";

export const settingsConfig = () => ({
    subreddit: Object.fromEntries(SETTINGS.map(({ fields, ...group }, i) => [`group${i + 1}`, {
        ...group,
        fields: Object.fromEntries(fields.map(({ name, onValidate, ...field }) =>
            [name, { ...field, ...(onValidate ? { validationEndpoint: `/internal/settings/${name}` } : {}) }])),
    }])),
});

if (import.meta.main) {
    const config = JSON.parse(readFileSync("devvit.json", "utf8"));
    writeFileSync("devvit.json", JSON.stringify({ ...config, settings: settingsConfig() }, null, 2) + "\n");
}
