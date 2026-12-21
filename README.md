<p align="center"><img src="static/brand/logo-512.png" width="96" alt="Precedent"></p>

# Precedent

**What your team already decided, where the work happens.**

Teams decide things in comment threads, pages and meetings, then forget them. Months later
someone ships work that goes against a decision nobody remembered, and the same argument happens
again. Precedent is a Forge app for Jira that records decisions, attaches them to the work they
govern through the Teamwork Graph, and flags new work that goes against them, for people and for
AI agents alike.

Built for Codegeist 2026: *Build with context. Ship with confidence.*

## What it does

| | |
|---|---|
| **Decisions inherit through the graph** | A decision recorded on an epic applies to every work item under it. One recorded on a blocker applies to the work it blocks. One recorded on a goal applies to the work contributing to it. The work item panel shows each decision and the relationship it arrived through. |
| **New work is checked the moment it is created** | Each decision carries watch terms. A work item that mentions one is flagged within seconds, with one comment that links the decision and says why. No AI is involved in raising the flag, so it is fast, free and predictable. |
| **A Rovo agent gives the verdict** | The Precedent agent reads the work item and the decision, says whether it really conflicts, explains why the decision was made, and offers the two honest ways forward: change the work, or supersede the decision. Its verdict is logged on the work item. |
| **Coding agents ask before they build** | The same tools are exposed as an MCP server. A coding agent calls `check-proposal` before choosing a datastore and is told to stop if the team ruled it out. An open-source skill file tells any agent how. |
| **Decisions are found in conversations** | New comments and work items are scanned for decision language ("we decided…", "going with…", a native decision block). Matches wait in an inbox for a person to confirm. |
| **Decisions live in the Teamwork Graph** | A connector writes every decision into the graph as a document linked to its work items, so Rovo Search and Rovo Chat find them without Precedent open. |
| **Decisions change, with history** | Superseding a decision keeps the old one as history and carries its scope and watch terms forward. Review dates surface decisions nobody has looked at lately. |

## Try it

1. Install the app on a Jira site: **[installation link](#installation)**.
2. Open **Apps → Precedent → Setup**, pick a space and choose **Create sample scenario**. It adds
   a small checkout rebuild to that space: seven decisions, an epic and five work items, three of
   which go against a decision.
3. Open the work item about the NoSQL document store. The Precedent panel on the right shows the
   decision it runs into. Choose **Check with Precedent** to have the Rovo agent judge it.

Everything above works straight after install. Two optional switches belong to a site admin and
are described on the Setup tab:

| Optional | Where | What it adds |
|---|---|---|
| Connect the Teamwork Graph connector | Atlassian Administration → Apps → Sites → your site → Connected apps → Precedent → Connections → Connect | Decisions appear in Rovo Search and Chat |
| Expose the MCP tools | Atlassian Administration → Apps → Sites → your site → Connected apps → Precedent → turn on tools | Coding agents can connect to `https://mcp.atlassian.com/forge/<app-id>` |

## Installation

Installation link: _added when the production build is shared._

## How it is built

```mermaid
flowchart LR
  subgraph Jira
    WI[Work item panel]
    HUB[Decision hub]
    EV[Issue and comment events]
  end
  subgraph Rovo
    AG[Precedent agent + 3 skills]
    MCP[MCP server]
  end
  subgraph Forge
    ENG[Applicability engine]
    SQL[(Forge SQL)]
    CON[Graph connector]
  end
  TWG[(Teamwork Graph)]
  EXT[Coding agents]

  WI --> ENG
  HUB --> SQL
  EV --> ENG
  AG --> ENG
  EXT --> MCP --> ENG
  ENG --> SQL
  ENG -- curated queries: parents, blockers, links, goals --> TWG
  SQL --> CON -- decisions as documents --> TWG
```

| Forge capability | Used for |
|---|---|
| `jira:globalPage`, `jira:issueContext` (Custom UI, React) | Decision hub and work item panel, with a status lozenge on the collapsed panel |
| `rovo:agent`, `rovo:skill` × 3, `action` × 9 | The Precedent agent: check, capture and review |
| `rovo:mcp` | The same nine actions as tools for external AI clients |
| Teamwork Graph API (curated queries) | `jiraWorkItemHierarchy`, `jiraWorkItemGoals`, `jiraSpaceWorkItems` to work out what a work item inherits and what a decision reaches |
| `graph:connector` | Ingests decisions as `atlassian:document` objects associated with their work items |
| Forge SQL | Decisions, scope anchors, checks, inbox, activity |
| Product triggers, scheduled trigger | Flagging on create and edit, decision detection, daily graph sync |

No data leaves Atlassian. The app has no external egress and no third-party services, and is
eligible for *Runs on Atlassian*. It does not call Forge LLMs; the only AI is the customer's own
Rovo.

### How a decision reaches a work item

```
decision anchors            relationships followed from the work item
─────────────────           ──────────────────────────────────────────
work item          ◄──────  itself, parents (3 levels), blockers, linked items
goal               ◄──────  goals the work item contributes to
space              ◄──────  its space
label, component   ◄──────  its labels and components
everyone           ◄──────  always
```

Relationships come from the Teamwork Graph when a user is present, and from Jira links in
background triggers where there is no user to query as. Decisions that are not anchored anywhere
near the work item still surface when it mentions a watch term, or reads like the decision (BM25
over the title, statement and terms).

## Coding agents

`agent-skills/precedent/SKILL.md` is an open skill file for any agent that reads skills. Add the
MCP server, drop the skill in, and the agent checks plans against recorded decisions before it
writes code. See the file for setup.

## Develop

```bash
npm install
npm --prefix static/ui install
npm --prefix static/ui run build      # Custom UI bundle
npm test                              # unit tests for matching and detection
forge deploy -e development
forge install -e development
```

`npm --prefix static/ui run dev` serves the UI outside Jira against fixture data, for design work.

| Path | Contents |
|---|---|
| `manifest.yml` | Modules, actions, scopes |
| `src/engine/` | Applicability (what governs a work item and why), decision detection |
| `src/graph/` | Teamwork Graph queries and the connector |
| `src/actions.js` | Agent and MCP tool handlers |
| `src/resolvers.js`, `src/triggers.js` | UI backend and event handlers |
| `src/db/` | Forge SQL schema and data access |
| `skills/`, `resource/agent/` | Rovo skills and the agent prompt |
| `agent-skills/` | Open-source skill for external coding agents |
| `static/ui/` | Custom UI (Vite, React) |

## License

MIT
