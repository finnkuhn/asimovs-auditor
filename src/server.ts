// Asimov's Auditor's server: Reddit calls these addresses (see devvit.json) when something happens or a job is due.
// Every push to main that touches the app is published to Devvit automatically by .github/workflows/publish.yml.
import { serve } from "@hono/node-server";
import { context, createServer, getServerPort, reddit, redis, scheduler, settings, type TaskRequest } from "@devvit/web/server";
import type { SettingsValidationRequest, SettingsValidationResponse } from "@devvit/web/shared";
import { Hono } from "hono";
import { JOBS, TRIGGERS, type Ctx } from "./bot.ts";
import { validateSetting } from "./settings.ts";

const app = new Hono();
const getCtx = (): Ctx => ({ reddit, redis, settings, scheduler, subredditName: context.subredditName });

for (const [name, handle] of Object.entries(TRIGGERS) as [string, (event: unknown, ctx: Ctx) => Promise<void>][]) {
    app.post(`/internal/triggers/${name}`, async c => {
        await handle(await c.req.json(), getCtx());
        return c.json({ status: "ok" });
    });
}

for (const [name, run] of Object.entries(JOBS)) {
    app.post(`/internal/jobs/${name}`, async c => {
        const { data } = await c.req.json<TaskRequest>();
        await run(data ?? {}, getCtx());
        return c.json({ status: "ok" });
    });
}

app.post("/internal/settings/:name", async c => {
    const { value } = await c.req.json<SettingsValidationRequest<unknown>>();
    const error = validateSetting(c.req.param("name"), value);
    return c.json<SettingsValidationResponse>(error ? { success: false, error } : { success: true });
});

app.onError((error, c) => {
    console.error(`[ERROR] ${c.req.path}:`, error);
    return c.json({ status: "error" }, 500);
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
