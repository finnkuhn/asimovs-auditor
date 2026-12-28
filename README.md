# Asimov's Auditor

A moderation bot for communities where people share their projects. It was made for r/selfhosted and can be set up for other subreddits.

- **AI question.** Asks under every new post whether and how AI was used. The post is removed until its author replies, then approved automatically.
- **New projects.** Removes posts that link to a repository on GitHub, GitLab or Codeberg that is too new.
- **Flairs for certain days.** Removes posts with a flair that isn't allowed today, for example memes outside the weekend. Up to four sets of flairs, each with its own days, message and removal reason.
- **Links for certain days.** The same for links, by default to app stores.
- **Broken formatting.** Removes posts with literal `**bold**` and `## headings`, usually pasted from an AI.

Every check can be turned off, and every message can be changed. The bot explains each removal in a comment and leaves a removal reason or mod note.

## Set it up

1. **Install the app.** It does nothing until you turn it on.
2. **Go through the settings.** Turn off what you don't need. By default, app store links and posts with the flair "Wednesday Exception" are only allowed on Wednesdays, projects have to be 3 months old, and every post gets the AI question.
3. **Enter your removal reasons** by title or ID. Without one, the bot leaves a mod note.
4. **Set "Active" to "On".**

In r/selfhosted, the bot is on by default. Messages, removal reasons and flairs that weren't changed there use that community's own wording and IDs.

## Settings

**Days** can be weekdays (`Wednesday`), days of the month (`1st`), dates (`12-24`, `2027-01-15`), ranges (`Friday to Sunday`, `12-24 to 12-26`) or `never`, separated by commas. "Time zone for allowed days" decides when a day starts. `anywhere` allows a day for as long as it's that day anywhere on Earth.

**Flairs** are matched by a part of their text or by their template ID.

**What happens to the post** while the bot waits for an answer to the AI question: it's removed until then, it stays up and is only removed without an answer, or it always stays up. The question can be limited to some flairs, and you can add answers that mean "No AI" in other languages.

**Edited posts** are checked again, but only what was added. A link that's only allowed on certain days can be added at any time if the post itself was created on one of them.

**Messages** can use `{subreddit}`, `{hours}` (the time to answer) and `{months}` (the minimum age). Removal messages can also use `{days}`, `{flair}` or `{repo}` where the setting says so.

Posts by AutoModerator and other apps are always left alone. So are the accounts and flairs you exempt, and posts that a moderator removed.

## Fetch Domains

Communities can keep out projects that are too new. When a post links to a code repository, the app looks up the repository's creation date and removes the post if the project is too new.

The following domains are requested for this app:

- `api.github.com` - Used to get the creation date of linked GitHub repositories ([API documentation](https://docs.github.com/en/rest/repos/repos#get-a-repository))
- `gitlab.com` - Used to get the creation date of linked GitLab repositories. GitLab's public API is served from this domain, under `/api/v4/`; there is no separate API domain ([API documentation](https://docs.gitlab.com/api/projects/))
- `codeberg.org` - Used to get the creation date of linked Codeberg repositories. Codeberg's public API is served from this domain, under `/api/v1/`; there is no separate API domain ([API documentation](https://codeberg.org/api/swagger))

The app only sends read-only `GET` requests for public repository information, without logging in. The only information taken from the post is the repository path in the link (for example `owner/repo`). It doesn't send Reddit usernames, post text or any other Reddit data, and only uses the creation date from the response.

Based on the tja-tja bot made by u/Sajeg and adopted for r/selfhosted by u/FnnKnn
