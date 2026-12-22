# Devpost submission text

Paste each section into the matching field. Anything in _italics_ is a note to us, not text to paste.

## Name

Precedent

## Tagline

What your team already decided, where the work happens.

## Category

Apps for Software Teams

## Bonus prizes entered

Best Agents, Best app with Atlassian MCP, Best apps with Teamwork Graph integration.

## About the project

### Inspiration

Your team ruled out a second database a year ago. The reason is in a comment on a closed ticket. Today
someone, or some coding agent, opens a ticket to add one, and nobody notices.

Jira knows the work and how it is related. It does not know what was already decided.

### What it does

Precedent gives Jira that memory, and makes it count:

1. It finds decisions in old comments. A person confirms each one.
2. New work that mentions what was ruled out is flagged within seconds, with the reason.
3. A Rovo agent reads both and says whether they really conflict.
4. With one workflow rule, Jira refuses to start work with a confirmed conflict until the work or the
   decision changes.
5. Coding agents ask the same question over MCP before they write code.

Record a decision once, on an epic, and everything under it inherits it through the Teamwork Graph. When
the agent finds a conflict the flag missed, it teaches the flag the words.

- **A rule looks, a model judges, a person decides.** The flag is a plain rule: it is fast and always says
  why it fired. The agent gives the verdict and the two ways out: change the work, or replace the
  decision. A flag nobody has judged never blocks anyone.
- **It works in both directions.** New work is flagged as it is written. Record a decision today, and open
  work that already mentions its terms is flagged too.
- **It knows other names for the same thing.** A decision that watches for "document store" also flags
  MongoDB. Work that moves *away* from what was ruled out is left alone.
- **It learns.** New words are tried on existing work first. They are refused if work that follows the
  decision uses them, or if more than ten open work items do.
- **Decisions stay consistent.** While you write one, Precedent names the earlier decision it contradicts
  and offers to replace it. The old one stays as history.
- **Decisions from anywhere.** Paste meeting notes, a page or a chat. The text is read in your browser, and
  only what you record is saved.
- **Useful outside the app.** `precedentStatus = conflict` works in any Jira filter. Once an admin connects
  the graph connector, Rovo answers questions from your decisions and cites them.

### How we built it

Precedent is a Forge app with no external services.

- **Jira modules** (Custom UI, Preact): a global page with the decision log, plan check, inbox,
  insights and setup, and a work item panel with a live status lozenge.
- **Applicability engine**: for a work item it collects everything that can hand a decision down
  (the item, three levels of parents, blockers, linked items, labels, components, its space) and
  matches that against where each decision was recorded. Decisions recorded nowhere nearby still
  surface through watch terms and similar wording, because the dangerous conflicts are the ones
  nobody thought to link.
- **Teamwork Graph**: the graph API for hierarchy and links, and a `graph:connector` that ingests
  decisions as `atlassian:document` objects associated with their work items.
- **Rovo**: one agent, three skills (check, capture, review) and ten actions. Each action returns
  compact JSON with a `guidance` line that tells the model what to do next. The agent runs in chat,
  from the work item panel and from a workflow transition.
- **Workflow and search**: every checked work item carries its standing as a work item property.
  A `jira:entityProperty` module makes it searchable in JQL, and a `jira:workflowValidator` module
  reads the same property in a Jira expression, so Jira itself holds the line without waiting on
  our code.
- **MCP**: a `rovo:mcp` module exposes the same ten actions as tools.
- **Speed**: pages draw at once from what the browser last read and then correct themselves, the
  backend reads side by side and writes in batches, and Forge Realtime tells open pages when
  something changed. Opening a decision went from 5.1 seconds to instant, coming back to the hub from
  4.6 seconds to instant.
- **Forge SQL** for decisions, anchors, checks, the inbox and the activity log. Product and
  scheduled triggers for flagging, detection and graph sync.

### Challenges we ran into

- The Teamwork Graph answers only as a user, indexes new work a few minutes late, and event
  triggers have no user at all. The engine combines graph relationships with Jira links and tells
  you which source it used.
- Jira sends an "updated" event a fraction of a second after every "created" event. Two functions
  raced to flag the same work item and both commented. Flags are now de-duplicated in the database
  with a unique key.
- A watch term matching is not a conflict. A cache in a key-value store mentions the term and
  breaks no rule. That is why the rule's flag and the agent's verdict are two steps with two
  states, and why the sample scenario includes one of each.
- Stopping work is a strong move, and a word match has not earned it. Only a conflict that the agent
  or a person judged, and a person confirmed, can block a transition.
- An agent that reads Jira on someone's behalf must not show them work they cannot see. Actions
  run as the signed-in user, and where there is no user token they check that person's browse
  permission first.
- Words are a poor stand-in for meaning. Our first flag caught only a third of the conflicts in our
  own test set, and two thirds of the look-alikes. So we wrote 160 test cases, tuned the rules on one
  half and kept the other half back to get an honest number.
- The graph connector rejected our first documents twice, once for a lower-case category and once
  for a missing scope. Both only showed up on a real site.

### Accomplishments that we're proud of

- The whole loop runs inside Jira on a real site: a card moves, the agent checks it by itself, a
  person confirms the conflict, Jira refuses to start the work, the description is changed, the
  agent checks again, and the card goes through.
- A team does not start from an empty page. On our test site one look through 24 existing work items
  queued five decisions nobody had recorded.
- We measured the flag instead of guessing. On the 80 cases the rules were never tuned on, it now
  catches 58% of real conflicts (up from 33%), flags 42% of look-alikes (down from 71%) and none of
  the unrelated work. What it misses is what the agent is for, and what the agent finds teaches the flag. `npm run eval` repeats the test.
- The first flag needs no AI and no configuration: install, load the sample scenario, open a work
  item.
- Every decision shown on a work item says *why* it applies: "inherited from parent PAY-12",
  "inherited from blocker PAY-9", "mentions: nosql".
- People, the Rovo agent and outside coding agents all work from the same ten tools and the same
  record.
- Rovo answers a plain question from our decisions without Precedent open, because they are in the
  graph.

### What we learned

Rules and language models are better together than either alone. Rules decide *when* to look,
cheaply and predictably. The model decides *what it means*. A person decides *what happens next*.

### What's next for Precedent

- Decisions that inherit from goals. The code path exists; we have not proven it on a real site,
  so we do not claim it.
- Reading decisions straight from Confluence. Today you paste the page, because reading it for you
  needs a wider permission than we wanted to ask for.
- Raising the 58%. The test set is in the repository, so every change to the rules has a number to beat.

## Video

_File: `submission/video/precedent-demo.mp4`, subtitles: `submission/video/precedent-demo.srt` (add them in
YouTube Studio under Subtitles, English). Upload as **Public**. The last card says "install link below",
so the description has to carry it._

**Title:** Precedent: what your team already decided, where the work happens (Codegeist 2026)

**Description:**

Precedent is a decision memory for Jira. It finds the decisions your team already made, passes them to the work they govern through the Teamwork Graph, and stops work that goes against one until someone changes the work or changes the decision. A Rovo agent gives the verdict, and when it finds a conflict no watched word gave away, the decision learns the words. Coding agents ask the same question over MCP before they write code.

Install on your Jira site: https://developer.atlassian.com/console/install/da4192a5-dc2d-414c-bf1b-1081ff07d1a9?signature=AYABeHFG3OYCba549Y1ilB7Cr%2BsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnE6NFW3OKv%2FMjcMs9lP0EAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOCPavY1rxt3KqbShwIBEIA7YfOFpCfr3jC3AAWsk3vcGISRJppzjFqibp4IeMiS4nNa7YECYrzTCQSFK2P0RGC%2BtpdrewCCNOEeXM4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHLwl2ASsMgrSy%2FBGywKDxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg25rwSUzSn34ZLHKAgEQgDtI%2BWdJDv5brei4ci8zApQ6ThRD0dMHsbvLsdAy1LAVjhDDCYpbWYDcVV9F5mRX5Zzhd2aLRPxTg9pRwQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAeEansp1eS%2F70EHTZyoCQjgAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy1ab07XG4lPLEg2zUCARCAOx7bE4wpEmdMbKxLEPnSPm4emhbCz9URHFcjYgemxVSiZNbVrug%2BxAD1mZ5sAdxLTFlB42DLyePqBKEwAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQvUnxpPeo0VDgJXU3sPRD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKQDQGITXOn%2Bp4XoKxKYqXksYdwuF3CQiPlqg5IKrdcs7RcW4%2FFhs3T1vQgkWNhOIIQ5j7Zxq35Uo3xd%2FAtNdMSiRQ%3D&product=jira

Source and setup guide: https://github.com/cosmoh8sgrass/precedent

Built on Forge for Codegeist 2026. Everything shown is the app running in Jira; waiting time is shortened. Voice made with ElevenLabs.

## Images

_Thumbnail: `submission/cover.png`. Gallery, in this order, from `docs/screenshots/`: item-conflict, refused,
learns, inherited, plan-agent, notes, contradiction, coding-agent, search-overview, reach, insights._

## Try it out links

- https://github.com/cosmoh8sgrass/precedent
- The install link from step 1 of the testing instructions below.

_App ID, if the form asks: `da4192a5-dc2d-414c-bf1b-1081ff07d1a9`._

## Built with

forge, jira, rovo, teamwork-graph, mcp, forge-sql, forge-realtime, preact, javascript, node.js

## How it meets the technology requirement

_Field: "Explain how your app meets the technology requirements"._

Precedent is built entirely on Forge and integrates with Jira, Rovo and the Teamwork Graph:

- Jira: `jira:globalPage` and `jira:issueContext` modules (Custom UI), a `jira:workflowValidator`,
  a `jira:entityProperty` for JQL, product event triggers for work item and comment events, a
  scheduled trigger, the Jira REST API.
- Rovo: `rovo:agent`, three `rovo:skill` modules, ten `action` modules, and a `rovo:mcp` module.
- Teamwork Graph: the Teamwork Graph API for relationships, and a `graph:connector` module that
  writes decisions into the graph.
- Storage and compute: Forge SQL, Forge KVS, Forge Realtime, Forge functions (Node.js 24).

It has no external egress and no remote backend, and is eligible for Runs on Atlassian. It does not
call Forge LLMs; the only AI is the site's own Rovo.

## Bonus prizes

### Best Agents

Move a card in Jira and the Precedent agent checks it by itself. Once a person confirms its verdict, that
verdict decides whether the card may go further. When it finds a conflict the automatic flag missed, it
teaches the flag the words. It has three skills:

- **Precedent check**: read a work item or a plan, find the decisions that bear on it, judge each
  one, log the verdict where the team will see it.
- **Decision capture**: read a discussion, find where it settles, and draft a decision record with
  rationale, rejected alternatives and watch terms.
- **Decision review**: list the decisions that are overdue, still only proposed, or colliding with
  new work, and recommend which to re-confirm and which to supersede.

It also makes the cheap part smarter. A conflict it finds by meaning, which the watch terms missed,
becomes new watch terms once a person agrees, and every new term is first tried on work
you can see, so it raises fewer false alarms. The model is needed once; after that the words do it, on every ticket that uses them.

It meets people in three places. From the work item panel and the plan check it opens with the
context already filled in. From a decision it judges a batch of flagged work items in one run. And
from the Jira workflow it starts by itself when a card moves, and its verdict decides whether the
card may go further.

In the demo it judges three work items that all mention a watched word: two conflict, and one
complies because it only uses the store as a cache. Later it finds a conflict by itself as a card
moves, and answers "complies" once the work is changed. It cites decisions by key from what
its actions return, and its first instruction is never to invent one: when nothing has been
recorded, it says so. Everything it writes waits for a person to confirm. The three skills and ten
actions are separate modules, so the same tools serve the agent, the MCP server and anything else
that can call a Forge action.

### Best app with Atlassian MCP

The ten actions are exposed as MCP tools through `rovo:mcp`. We connected a coding agent to
`https://mcp.atlassian.com/forge/da4192a5-dc2d-414c-bf1b-1081ff07d1a9` and asked it to move shopping
carts into a document database. It called `check-proposal` first, got back the decision in its way,
answered "The plan conflicts with PRC-9", and wrote no code. That exchange is in the video. When no
watched word matches a plan, the tool says that this is not a clearance and hands over every decision in
force, with its reason, to be judged by meaning.

MCP writes too. A decision recorded with `record-decision` showed up minutes later in the panel of
the work it governs and in Rovo's answer to a plain question.
`get-applicable-decisions` returns what a work item inherits, read through the Teamwork Graph, with
the verdicts already logged.

The repository includes an open `SKILL.md` that teaches a coding agent the habit: call
`check-proposal` before choosing an approach, stop when a decision blocks it, and offer to record
significant choices afterwards.

### Best apps with Teamwork Graph integration

Precedent uses the graph in both directions.

- **Reads**: relationships from the graph API decide which decisions a work item inherits
  (parents, blockers, linked items) and which work a decision reaches.
- **Writes**: once an admin connects it (one click, no keys), a `graph:connector` ingests each decision as a document associated with its work
  items. Rovo Search returns them under a "Precedent" source, and Rovo's overview answers
  questions from them and cites the decision keys.

The decision record is not a silo next to the graph. It is in it.

## Installation and testing instructions

_Field: "Testing instructions"._

Rovo must be enabled on the site for the agent. Everything else works without it.

1. Install, as an admin of the Jira site (about a minute): [installation link](https://developer.atlassian.com/console/install/da4192a5-dc2d-414c-bf1b-1081ff07d1a9?signature=AYABeHFG3OYCba549Y1ilB7Cr%2BsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnE6NFW3OKv%2FMjcMs9lP0EAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOCPavY1rxt3KqbShwIBEIA7YfOFpCfr3jC3AAWsk3vcGISRJppzjFqibp4IeMiS4nNa7YECYrzTCQSFK2P0RGC%2BtpdrewCCNOEeXM4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHLwl2ASsMgrSy%2FBGywKDxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg25rwSUzSn34ZLHKAgEQgDtI%2BWdJDv5brei4ci8zApQ6ThRD0dMHsbvLsdAy1LAVjhDDCYpbWYDcVV9F5mRX5Zzhd2aLRPxTg9pRwQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAeEansp1eS%2F70EHTZyoCQjgAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy1ab07XG4lPLEg2zUCARCAOx7bE4wpEmdMbKxLEPnSPm4emhbCz9URHFcjYgemxVSiZNbVrug%2BxAD1mZ5sAdxLTFlB42DLyePqBKEwAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQvUnxpPeo0VDgJXU3sPRD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKQDQGITXOn%2Bp4XoKxKYqXksYdwuF3CQiPlqg5IKrdcs7RcW4%2FFhs3T1vQgkWNhOIIQ5j7Zxq35Uo3xd%2FAtNdMSiRQ%3D&product=jira)
2. In Jira open **Apps → Precedent**. Choose **Allow access** when asked. The first open takes a
   little longer, while the app sets up its tables.
3. On the **Setup** tab pick any space and choose **Create sample scenario**. It takes about ten
   seconds and creates eight decisions (six in force, one proposed, one already replaced), one epic and six work
   items.
4. Setup then shows four links. Follow them in order:
   - "Move checkout session state into a NoSQL document store": Precedent has left a comment. In the
     right-hand column, click **Precedent** to open the panel. It shows the decision and why it was made.
     Choose **Check with Precedent**, wait for the verdict in the chat, then choose **Confirm selected**.
     The panel changes to "Conflict". (No Rovo on your site? Choose **It conflicts** instead.)
   - "Cache delivery estimates in a key-value store": same watch term, no real conflict. The agent
     says it complies and the flag clears.
   - "Add a progress stepper to checkout": it inherits a decision from its parent epic.
   - "Let returning customers pay with a saved card": it inherits a decision from the work item
     that blocks it. A decision made in its comments is waiting in the **Inbox**.
5. See it learn. Under the epic "Checkout v2: one-page checkout", add a child work item "Show delivery and
   payment on separate tabs". It is not flagged. Open its Precedent panel, choose **Ask Precedent**, and
   confirm the verdict. When the agent offers new watch terms, say yes. Now add "Move gift options to a
   separate tab" under the same epic: it is flagged by itself.
6. In the same space, create any work item whose summary mentions "graph database". Within a few seconds it
   has a comment from Precedent and a flag in its panel.
7. In **Apps → Precedent** open **Check a plan** and try an example, then look at **Insights**.
8. Open **Inbox**. Paste "We decided to add a multi-step wizard to checkout, because the page is long."
   and choose **Record**: it warns that an earlier decision says the opposite. Then pick a space with
   some history and choose **Look through past work**. (An empty site has nothing to find; see 0:23 in the
   video.)
9. Search Jira for `precedentStatus in (conflict, review)`.

Optional, for an admin (all are described on the Setup tab):

- Workflow: open a company-managed space's settings → Workflows → edit. **Add agent**: Precedent, on
  an early transition. **Add rule**: "No open conflict with a recorded decision", on the transition
  into In Progress. Update the workflow, then move the session state item through it.
- Teamwork Graph connector: Atlassian Administration → Apps → Sites → your site → Connected apps →
  Precedent → Connections → Connect, then **Sync now** on the Setup tab. Search Jira for
  "relational database" and filter to the Precedent source.
- MCP: same place → enable the tools, then add `https://mcp.atlassian.com/forge/da4192a5-dc2d-414c-bf1b-1081ff07d1a9` to an
  MCP client.
