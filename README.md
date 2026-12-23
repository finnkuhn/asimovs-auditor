# Asimov's Auditor

This is the official bot for moderating r/selfhosted. 
When a new Post is made it comments under the post and asks how AI was used. 
When a user comments under the comment, it gets locked and the post approved.

It also checks whether a linked project is too new (younger than 3 months by default) by looking up when its GitHub, GitLab or Codeberg repository was created.

## Fetch Domains

r/selfhosted only allows new projects in its New Project Megathread. When a post links to a code repository, the app looks up the repository's creation date and removes the post if the project is too new.

The following domains are requested for this app:

- `api.github.com` - Used to get the creation date of linked GitHub repositories ([API documentation](https://docs.github.com/en/rest/repos/repos#get-a-repository))
- `gitlab.com` - Used to get the creation date of linked GitLab repositories. GitLab's public API is served from this domain, under `/api/v4/`; there is no separate API domain ([API documentation](https://docs.gitlab.com/api/projects/))
- `codeberg.org` - Used to get the creation date of linked Codeberg repositories. Codeberg's public API is served from this domain, under `/api/v1/`; there is no separate API domain ([API documentation](https://codeberg.org/api/swagger))

The app only sends read-only `GET` requests for public repository information, without logging in. The only information taken from the post is the repository path in the link (for example `owner/repo`). It doesn't send Reddit usernames, post text or any other Reddit data, and only uses the creation date from the response.


Based on the tja-tja bot made by u/Sajeg and adopted for r/selfhosted by u/FnnKnn
