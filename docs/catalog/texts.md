# Texts for the app's page

## Short description

Asks how AI was used in new posts, and removes projects that are too new, flairs and links on the wrong day, and broken formatting.

## Description

Asimov's Auditor is a moderation bot for communities where people share their projects.

- AI question: asks under new posts whether and how AI was used. Posts can be removed until answered, or stay up.
- New projects: removes posts that link to a code repository younger than the age you choose.
- Flairs and links for certain days: memes only on weekends, app store links only on Wednesdays, or whatever fits your rules.
- Broken formatting: removes posts full of literal ** and ##.

Every check, message, day and removal reason can be changed. The bot explains each removal, never overrules a moderator, and does nothing until you turn it on in its settings.

Please note: the age check only works for GitHub right now. Reddit hasn't approved gitlab.com and codeberg.org for this app yet, so projects on these two sites aren't checked.

## Links

- Terms and conditions: https://github.com/finnkuhn/asimovs-auditor/blob/main/TERMS.md
- Privacy policy: https://github.com/finnkuhn/asimovs-auditor/blob/main/PRIVACY.md
