# Development

```
npm install
npm test
npm run type-check
npm run login    # once
npm run dev      # playtest on a test subreddit
```

If a parent folder's name contains a colon, npm can't find the tools by name. Call them by path then, for example `node node_modules/typescript/bin/tsc -p .`.

- `src/main.ts`: what happens on new posts, replies and edits, and the scheduled jobs.
- `src/settings.ts`: every setting, its default and the messages. Setting names and defaults must stay as they are, see the comment at the top.
- `src/schedule.ts`: days like "Friday to Sunday". `src/match.ts`: flairs, links and placeholders. `src/exempt.ts`: posts the bot leaves alone. `src/answers.ts`: "No AI" answers. `src/lowEffort.ts`: broken formatting.
- `test/harness.ts` runs the real bot against a small fake Reddit.

## Releases

Every push to `main` that changes the app is published to Devvit as the next patch version. For a certain version, or to list the app publicly, use "Run workflow" on "Publish to Devvit" in GitHub Actions. Installing a version is a separate step:

```
npx devvit install <subreddit> asimovs-auditor@<version>
```

## Pictures

- **Catalog:** the icon, tile, fallback picture and video for the app's page are in `docs/catalog`, with its texts in `texts.md`. They're all drawn by `art.html`; open it in a browser to see the video. `node docs/catalog/render.mjs` renders the files (on macOS, with Chrome and Xcode). Upload them on the app's page, under "Developer settings".
- **Banner:** `docs/banner/banner.png` is the picture at the top of the README and the repository's social preview. Edit `banner.html` and take a screenshot of it at 1280x640.
- **Example comments:** `node --experimental-strip-types docs/examples/render.ts` draws them again after the default messages changed.
