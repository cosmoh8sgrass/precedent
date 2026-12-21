# Privacy

Precedent runs entirely on Atlassian Forge. It has no servers of its own and sends nothing to any
outside service. Its developer cannot read what it stores on your site.

## What it stores

All of it is in Forge storage, which Atlassian hosts and keeps separate for each installation.

| Stored | Why |
|---|---|
| The decisions you record: title, statement, reasons, alternatives, watch terms, scope, dates | This is the product |
| Checks of work items against decisions: work item id, key and summary, the verdict and its explanation | To show the verdict on the work item and in Insights |
| Sentences from descriptions and comments that read like a decision, with a link to where they were written | To show them in the inbox until a person confirms or dismisses them |
| Atlassian account IDs of the people who recorded, decided or checked something | To show who did it |

Names, email addresses and avatars are not stored. Names and avatars are read from Jira each time
a page needs them.

## What it writes to your site

- One comment on a work item when a new flag is raised. This can be turned off in Setup.
- A work item property called `precedent`, holding the item's status and the keys of the decisions
  it was checked against.
- If an admin connects the Teamwork Graph connector: each decision, as a document in the graph that
  everyone on the site can find.

## Logs

The app writes technical logs: which function ran, whether it worked, work item and decision keys,
and error messages. They do not include the text of decisions or comments. The developer can see
these logs to fix problems; an admin can turn that off in Atlassian Administration.

## AI

Precedent does not call a language model itself. The Precedent agent runs in your site's own Rovo,
under the permissions of the person using it.

## Removing data

Decisions can be deleted in the app, and sample decisions can be removed in one click from Setup.
When the app is uninstalled, Atlassian removes its Forge storage under its own retention rules.
Comments and work item properties stay on the work items they were written to.

## Questions

Open an issue at <https://github.com/cosmoh8sgrass/precedent/issues>.
