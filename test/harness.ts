// Runs the real bot (src/main.ts) against a small fake Reddit and records everything it does.
import { mock } from "node:test";
import { build } from "esbuild";

const STUB = `
export const Scope = new Proxy({}, { get: (_, key) => key });
export const app = { jobs: {}, triggers: {}, settings: [], fetch: undefined };
export const Devvit = {
    configure() {},
    addSettings: fields => { app.settings = fields; },
    addSchedulerJob: job => { app.jobs[job.name] = job.onRun; },
    addTrigger: trigger => { app.triggers[trigger.event] = trigger.onEvent; },
};`;

export interface App { jobs: Record<string, Function>, triggers: Record<string, Function>, settings: any[], fetch: any }

export async function loadApp(entry = "src/main.ts"): Promise<App> {
    const result = await build({
        stdin: { contents: `import "./${entry}"; export { app } from "@devvit/public-api";`, resolveDir: process.cwd() },
        // The bot's own console and fetch, so tests don't replace the global ones
        banner: { js: "const console = { log() {}, warn() {}, error() {} }; const fakeFetch = (...args) => app.fetch(...args);" },
        define: { fetch: "fakeFetch" },
        bundle: true, write: false, format: "esm", platform: "node", logLevel: "error",
        plugins: [{
            name: "fake-devvit",
            setup(b) {
                b.onResolve({ filter: /^@devvit\// }, () => ({ path: "stub", namespace: "fake" }));
                b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({ contents: STUB }));
            },
        }],
    });
    // The comment makes every import a new copy
    const code = result.outputFiles[0].text + `\n// ${Math.random()}`;
    return (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)).app;
}

// What Devvit returns for settings that were never saved
export function settingDefaults(fields: any[]): Record<string, unknown> {
    return Object.assign({}, ...fields.map(f => f.type === "group" ? settingDefaults(f.fields) : { [f.name]: f.defaultValue }));
}

export const BOT = "asimovs-auditor";
export interface World { post: any, log: string[], run: (name: string) => Promise<void>, submit: () => Promise<void>, answer: (body: string) => Promise<void>, edit: (body: string) => Promise<void>, cleanQueue: () => Promise<void>, comments: any[], jobs: { name: string, data: any }[] }

export function makeWorld(app: App, options: {
    subreddit: string, settings: Record<string, unknown>, createdAt: string,
    body?: string, flair?: any, url?: string, category?: string, reasons?: { id: string, title: string }[],
    repoCreatedAt?: Record<string, string>,
    failures?: Record<string, string[]>, // errors for an action on the post ("remove"), one per call
}): World {
    const log: string[] = [];
    const redisData = new Map<string, string>();
    const jobs: { name: string, data: any }[] = [];
    const comments: any[] = [];
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(options.createdAt) });
    app.fetch = async (url: string) => {
        log.push(`fetch ${url}`);
        const created = Object.entries(options.repoCreatedAt ?? {}).find(([name]) => decodeURIComponent(url).includes(name))?.[1];
        return { ok: created !== undefined, status: created ? 200 : 404, statusText: "", json: async () => ({ created_at: created }) };
    };

    const thing = (id: string, name: string, data: any) => {
        const state = { removed: false, approved: false, removedBy: undefined as string | undefined };
        const act = (what: string) => async (arg?: any) => {
            const failure = name === "post" ? options.failures?.[what]?.shift() : undefined;
            if (failure) {
                log.push(`${name}.${what} failed`);
                throw new Error(failure);
            }
            log.push(`${name}.${what} ${arg === undefined ? "" : JSON.stringify(arg)}`.trim());
            if (what === "remove") Object.assign(state, { removed: true, approved: false, removedBy: BOT }), item.removedByCategory = "moderator";
            if (what === "approve") Object.assign(state, { removed: false, approved: true, removedBy: undefined }), item.removedByCategory = undefined;
            if (what === "edit") item.body = arg.text;
        };
        const item: any = {
            id, ...data, removedByCategory: data.removedByCategory, isRemoved: () => state.removed, isApproved: () => state.approved, isSpam: () => false,
            ...Object.fromEntries(["remove", "approve", "edit", "lock", "distinguish", "delete", "addRemovalNote", "ignoreReports"].map(what => [what, act(what)])),
        };
        Object.defineProperty(item, "removedBy", { get: () => state.removedBy });
        if (data.removedByCategory) state.removed = true;
        return item;
    };
    const post = thing("t3_post", "post", {
        subredditName: options.subreddit, authorName: "someone", authorId: "t2_op", url: options.url ?? "", body: options.body ?? "", bodyHtml: undefined,
        flair: options.flair, createdAt: new Date(options.createdAt), removedByCategory: options.category,
    });
    const comment = (author: string, authorId: string, parentId: string, body: string) => {
        const id = `t1_${comments.length + 1}`;
        const c = thing(id, id, { authorName: author, authorId, parentId, postId: post.id, body, createdAt: new Date() });
        c.replies = { all: async () => comments.filter(r => r.parentId === id) };
        comments.push(c);
        return c;
    };
    const context: any = {
        subredditName: options.subreddit,
        settings: { getAll: async () => options.settings },
        redis: {
            get: async (key: string) => redisData.get(key),
            set: async (key: string, value: string, o?: any) => { if (!(o?.nx && redisData.has(key))) redisData.set(key, value); },
            del: async (key: string) => { redisData.delete(key); },
        },
        scheduler: { runJob: async (job: any) => { log.push(`job ${job.name} in ${(job.runAt - Date.now()) / 1000}s`); jobs.push(job); return "id"; } },
        reddit: {
            getPostById: async () => post,
            getAppUser: async () => ({ username: BOT }),
            getCurrentSubredditName: async () => options.subreddit,
            getCommentById: async (id: string) => comments.find(c => c.id === id),
            getComments: () => ({ all: async () => comments.filter(c => !c.parentId.startsWith("t1_")) }),
            getCurrentSubreddit: async () => ({ getModQueue: () => ({ all: async () => [post] }) }),
            getSubredditRemovalReasons: async () => options.reasons ?? [],
            submitComment: async ({ id, text }: any) => { log.push(`comment ${text}`); return comment(BOT, "t2_bot", id, text); },
            addModNote: async (note: any) => { log.push(`modnote ${JSON.stringify(note)}`); },
        },
    };
    const run = async (name: string) => {
        const index = jobs.findIndex(job => job.name === name);
        if (index === -1) return;
        const [job] = jobs.splice(index, 1);
        const runAt = (job as any).runAt as Date;
        if (runAt.getTime() > Date.now()) mock.timers.setTime(runAt.getTime());
        log.push(`run ${name}`);
        await app.jobs[name]({ data: job.data }, context);
    };
    return {
        post, log, comments, jobs, run,
        cleanQueue: () => app.jobs.queue_cleanup({}, context),
        submit: async () => {
            await app.triggers.PostSubmit({ post: { id: post.id }, author: { name: "someone", accountType: 1 } }, context);
            await run("delayed_post_check");
        },
        answer: async body => {
            const question = comments.find(c => c.authorName === BOT);
            if (!question) return;
            const reply = comment("someone", "t2_op", question.id, body);
            await app.triggers.CommentSubmit({ comment: { id: reply.id, parentId: reply.parentId, spam: false }, author: { id: "t2_op" }, post: { authorId: "t2_op" } }, context);
        },
        edit: async body => {
            const previousBody = post.body;
            post.body = body;
            await app.triggers.PostUpdate({ post: { id: post.id }, previousBody, author: { accountType: 1 } }, context);
        },
    };
}
