# Devpost submission text

Paste each section into the matching field. Anything in _italics_ is a note to us, not text to paste.

## Name

Precedent

## Tagline

What your team already decided, where the work happens.

## Category

Apps for Software Teams

## About the project

### Inspiration

Every team has had this meeting twice. Someone proposes a second database, a third checkout step,
or shipping customer data to a new region, and half the room remembers that this was settled a year
ago, and nobody remembers where or why. The decision lived in a comment thread, and comment threads
are where decisions go to be forgotten.

AI agents make this worse. An agent can now plan, write tickets and write code faster than anyone
can review them, and it has no idea what your team ruled out. It will confidently rebuild the thing
you decided not to build.

Atlassian already holds the work and how it is related. What is missing is the one piece of context
that says "we have been here before". That is what Precedent adds.

### What it does

Precedent is a decision memory for Jira.

- **Record a decision once.** What was decided, why, what was rejected, who decided, and when to
  look at it again. Each decision gets a key (PRC-12) and a set of *watch terms*: the words that
  would show up in work that goes against it.
- **Decisions inherit through the Teamwork Graph.** Attach a decision to an epic and it applies to
  every work item under it. Attach it to a blocker and it applies to the work it blocks. Attach it to
  a goal and it applies to the work that contributes to that goal. The panel on each work item shows
  the decisions that govern it and the exact relationship each one arrived through.
- **New work is checked the moment it is created.** If a work item mentions a watch term, Precedent
  flags it within seconds and leaves one comment linking the decision. This step uses no AI, so it
  is instant, free and predictable.
- **A Rovo agent gives the verdict.** A watch term is a hint, not proof. The Precedent agent reads
  the work item and the decision, says whether they really conflict, explains the original
  reasoning, and offers the two honest ways out: change the work, or supersede the decision. Its
  verdict is logged on the work item.
- **Coding agents ask first.** The same tools are exposed over MCP. A coding agent calls
  `check-proposal` before it picks a datastore and is told to stop if the team ruled it out. An
  open-source skill file in the repository teaches any agent when to ask.
- **Decisions are captured where they happen.** Comments and new work items are scanned for decision
  language ("we decided", "going with", a native decision block). Matches wait in an inbox for a
  person to confirm, with the title and scope already filled in.
- **Decisions live in the graph.** A Teamwork Graph connector writes every decision in as a document
  linked to its work items, so Rovo Search and Rovo Chat can find it without Precedent open.
- **Decisions can change, with history.** Superseding a decision keeps the old one, carries its
  scope and watch terms forward, and shows the lineage. An insights page shows which decisions keep
  colliding with new work: those are either unknown to the team or no longer right.

### How we built it

Precedent is a Forge app with no external services.

- **Jira modules** (Custom UI, React): a global page for the decision log, inbox, insights and
  setup, and an issue context panel with a live status lozenge.
- **Applicability engine**: for a work item it collects every graph node that can hand a decision
  down (the item, three levels of parents, blockers, linked items, goals, labels, components, its
  space) and matches them against decision anchors. Decisions that are not anchored nearby still
  surface through watch terms and BM25 similarity, because the dangerous conflicts are the ones
  nobody thought to link.
- **Teamwork Graph**: curated queries (`jiraWorkItemHierarchy`, `jiraWorkItemGoals`,
  `jiraSpaceWorkItems`) for relationships, and a `graph:connector` that ingests decisions as
  `atlassian:document` objects associated with their work items.
- **Rovo**: one agent, three skills (check, capture, review) and nine actions. Each action returns
  compact JSON with a `guidance` line that tells the model what to do next, which keeps the agent
  from inventing decisions.
- **MCP**: a `rovo:mcp` module exposes the same nine actions as tools.
- **Forge SQL** for decisions, anchors, checks, the inbox and the activity log. Product and
  scheduled triggers for flagging, detection and graph sync.

### Challenges we ran into

- The Teamwork Graph API answers only as a user, and event triggers have no user. The engine reads
  relationships from the graph when someone is looking and from Jira links in the background, and
  tells you which one it used.
- Jira sends an "updated" event a fraction of a second after every "created" event. Two functions
  raced to flag the same work item and both commented. Flags are now de-duplicated in the database
  with a unique key, and the trailing event is skipped.
- A watch term matching is not a conflict. "Remove the last document store" mentions the term and
  complies with the rule. That is exactly why the deterministic flag and the agent's verdict are two
  separate steps with two separate states.
- An agent that reads Jira on someone's behalf must not show them work they cannot see. When there
  is no user token, the actions check that person's browse permission before reading as the app.

### Accomplishments that we're proud of

- The first flag needs no AI and no configuration: install, load the sample scenario, open a work
  item.
- Every decision shown on a work item says *why* it applies: "inherited from parent PAY-12",
  "applies to the whole space", "mentions: nosql".
- People, the Rovo agent and outside coding agents all work from the same nine tools and the same
  record.

### What we learned

Deterministic rules and language models are better together than either alone. Rules decide *when*
to look, cheaply and predictably. The model decides *what it means*, and only when someone asks.

### What's next for Precedent

- A workflow validator that blocks a transition while a conflict is open.
- Decisions captured from Confluence pages and meeting notes.
- Decision health in team retrospectives: which decisions were challenged most this quarter.

## Built with

forge, jira, rovo, teamwork-graph, mcp, forge-sql, react, javascript, node.js

## How it meets the technology requirement

_Field: "Explain how your app meets the technology requirements"._

Precedent is built entirely on Forge and integrates with Jira, Rovo and the Teamwork Graph:

- Jira: `jira:globalPage` and `jira:issueContext` modules (Custom UI), product event triggers for
  issue and comment events, a scheduled trigger, Jira REST API.
- Rovo: `rovo:agent`, three `rovo:skill` modules, nine `action` modules, and a `rovo:mcp` module.
- Teamwork Graph: the Teamwork Graph API (curated queries) and a `graph:connector` module.
- Storage and compute: Forge SQL, Forge KVS, Forge functions (Node.js 24).

It has no external egress and no remote backend, and is eligible for Runs on Atlassian. It does not
call Forge LLMs; the only AI is the customer's own Rovo.

## Bonus prizes

### Best Agents

The Precedent agent is the reviewer every team wishes had perfect memory. It has three skills:

- **Precedent check**: read a work item or a plan, find the decisions that bear on it, judge each
  one, log the verdict where the team will see it.
- **Decision capture**: read a discussion, find where it settles, and draft a decision record with
  rationale, rejected alternatives and watch terms.
- **Decision review**: list the decisions that are overdue, still only proposed, or colliding with
  new work, and recommend which to re-confirm and which to supersede.

It is grounded by design. It can only cite decisions returned by its actions, each action tells it
what to do next, and "nothing has been recorded on this" is a first-class answer. It is launched
from the work item panel with the context already filled in.

### Best app with Atlassian MCP

The nine actions are exposed as MCP tools through `rovo:mcp`, so the decision record is available
to any MCP client. The repository includes an open-source `SKILL.md` that teaches a coding agent the
habit: call `check-proposal` before choosing an approach, stop when a decision blocks it, and offer
to record significant choices afterwards. Decisions recorded over MCP are labelled as such in
Insights, and every call runs with the user's own Jira permissions.

### Best Teamwork Graph integration

Precedent uses the graph in both directions.

- **Reads**: relationships decide which decisions a work item inherits (parents, blockers, linked
  items, goals) and which work a decision reaches (children, blocked items, the space).
- **Writes**: a connector ingests each decision as a document associated with its work items, so
  decisions become part of the graph that Rovo Search and Chat already use.

The decision record is not a separate silo next to the graph. It is a new kind of node in it.

## Installation and testing instructions

_Field: "Testing instructions". Replace the link when the production build is shared._

1. Install: _installation link_
2. In Jira open **Apps → Precedent**. Choose **Allow access** when asked.
3. On the **Setup** tab pick any space and choose **Create sample scenario**. It takes about twenty
   seconds and creates seven decisions, one epic and five work items.
4. Open the work item "Move checkout session state into a NoSQL document store". The Precedent
   panel on the right shows the decision it runs into. Choose **Check with Precedent** to have the
   Rovo agent judge it.
5. Open "Add a progress stepper to checkout": it inherits a decision from its parent epic.
6. Back in **Apps → Precedent**, look at **Inbox** (a decision spotted in a comment) and
   **Insights**.

Optional, for a site admin (both are described on the Setup tab):

- Teamwork Graph connector: Atlassian Administration → Apps → Sites → your site → Connected apps →
  Precedent → Connections → Connect.
- MCP: same place → turn on the tools to expose, then add
  `https://mcp.atlassian.com/forge/<app-id>` to an MCP client.

Rovo must be enabled on the site for the agent. Everything else works without it.
