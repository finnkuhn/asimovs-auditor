# Asimov's Auditor

![Asimov's Auditor asks how AI was used, and keeps posts to your community's rules.](https://raw.githubusercontent.com/finnkuhn/asimovs-auditor/main/docs/banner/banner.png)

**A moderation bot for communities where people share their projects.** It asks how AI was used, and removes posts that break rules a bot can check. It was made for r/selfhosted and can be set up for other subreddits.

- **AI question.** Asks under every new post whether and how AI was used. The post is removed until its author replies, then approved automatically.
- **New projects.** Removes posts that link to a code repository that is too new.
- **Flairs for certain days.** Removes posts with a flair that isn't allowed today, for example memes outside the weekend. Up to four sets of flairs, each with its own days, message and removal reason.
- **Links for certain days.** The same for links, by default to app stores.
- **Broken formatting.** Removes posts with literal `**bold**` and `## headings`, usually pasted from an AI.

Every check can be turned off, and every message can be changed. The bot explains each removal in a comment and leaves a removal reason or mod note.

> **GitLab and Codeberg don't work yet.** Reddit has to approve every site an app contacts. So far it has approved GitHub, but not `gitlab.com` and `codeberg.org`. Until it does, the bot can't tell how old projects on these two sites are and leaves them alone. Everything else works.

## Set it up

1. **Install the app.** It does nothing until you turn it on.
2. **Go through the settings.** Turn off what you don't need. By default, app store links and posts with the flair "Wednesday Exception" are only allowed on Wednesdays, projects have to be 3 months old, and every post gets the AI question.
3. **Enter your removal reasons** by title or ID. Without one, the bot leaves a mod note.
4. **Set "Active" to "On".**

In r/selfhosted, the bot is on by default. Messages, removal reasons and flairs that weren't changed there use that community's own wording and IDs.

## What it looks like

These pictures are drawn, with made-up posts and the default messages.

**A new post** gets the AI question and is removed until its author replies.

![The bot's question under a new post](https://raw.githubusercontent.com/finnkuhn/asimovs-auditor/main/docs/examples/question.png)

**After the reply,** the post is approved. The answer stays visible under the bot's comment.

![The author's answer under the bot's comment, on the approved post](https://raw.githubusercontent.com/finnkuhn/asimovs-auditor/main/docs/examples/answered.png)

**A project that's too new.**

![The bot's comment on a post about a project that is too new](https://raw.githubusercontent.com/finnkuhn/asimovs-auditor/main/docs/examples/too-new.png)

**A flair that isn't allowed today.**

![The bot's comment on a meme posted on the wrong day](https://raw.githubusercontent.com/finnkuhn/asimovs-auditor/main/docs/examples/wrong-day.png)

## Settings

**Days** can be weekdays (`Wednesday`), days of the month (`1st`), dates (`12-24`, `2027-01-15`), ranges (`Friday to Sunday`, `12-24 to 12-26`) or `never`, separated by commas. "Time zone for allowed days" decides when a day starts. `anywhere` allows a day for as long as it's that day anywhere on Earth.

**Flairs** are matched by a part of their text or by their template ID.

**What happens to the post** while the bot waits for an answer to the AI question: it's removed until then, it stays up and is only removed without an answer, or it always stays up. The question can be limited to some flairs, and you can add answers that mean "No AI" in other languages.

**Edited posts** are checked again, but only what was added. A link that's only allowed on certain days can be added at any time if the post itself was created on one of them.

**Messages** can use `{subreddit}`, `{hours}` (the time to answer) and `{months}` (the minimum age). Removal messages can also use `{days}`, `{flair}` or `{repo}` where the setting says so.

Posts by AutoModerator and other apps are always left alone. So are the accounts and flairs you exempt, and posts that a moderator removed.

## For moderators

| To do this | Use |
| --- | --- |
| Let a post through | Approve it. The bot doesn't remove it again, unless an edit adds something that breaks a rule. |
| Keep a post removed | Remove it yourself. The bot never overrules a person. |
| Leave some posts alone | "Exempt accounts" and "Exempt post flairs" in the settings |
| Stop the bot | Set "Active" to "Off" |

**Posts held by Reddit's filters or AutoModerator** still get the AI question, but only a moderator can approve them. The bot tells the author that. Without an answer in time, it removes them.

**Posts taken down by Reddit** sometimes stay in the mod queue, because Reddit doesn't let the bot clear them.

## Data

The bot runs on Reddit's servers. It stores which of its comments belong to which post for 30 days, and the text of a post that was edited in its first minute for up to 10 minutes. It comments only from its own account.

## Fetch Domains

Communities can keep out projects that are too new. When a post links to a code repository, the app looks up the repository's creation date and removes the post if the project is too new.

The following domains are requested for this app:

- `api.github.com` - Used to get the creation date of linked GitHub repositories ([API documentation](https://docs.github.com/en/rest/repos/repos#get-a-repository))
- `gitlab.com` (not approved by Reddit yet) - Used to get the creation date of linked GitLab repositories. GitLab's public API is served from this domain, under `/api/v4/`; there is no separate API domain ([API documentation](https://docs.gitlab.com/api/projects/))
- `codeberg.org` (not approved by Reddit yet) - Used to get the creation date of linked Codeberg repositories. Codeberg's public API is served from this domain, under `/api/v1/`; there is no separate API domain ([API documentation](https://codeberg.org/api/swagger))

The app only sends read-only `GET` requests for public repository information, without logging in. The only information taken from the post is the repository path in the link (for example `owner/repo`). It doesn't send Reddit usernames, post text or any other Reddit data, and only uses the creation date from the response.

## Terms and privacy

- [Terms and conditions](https://github.com/finnkuhn/asimovs-auditor/blob/main/TERMS.md)
- [Privacy policy](https://github.com/finnkuhn/asimovs-auditor/blob/main/PRIVACY.md)

## Questions and problems

Please report problems [on GitHub](https://github.com/finnkuhn/asimovs-auditor/issues), or send a message to u/FnnKnn. If the bot removed your post and you think that's wrong, message the moderators of that community.

## Source code

The code is on [GitHub](https://github.com/finnkuhn/asimovs-auditor). See [DEVELOPMENT.md](https://github.com/finnkuhn/asimovs-auditor/blob/main/DEVELOPMENT.md) for how to work on it.

Based on the tja-tja bot made by u/Sajeg and adopted for r/selfhosted by u/FnnKnn
