<p align="center"><img src="static/brand/logo-512.png" width="96" alt="Precedent"></p>

# Precedent

**What your team already decided, where the work happens.**

Precedent is a decision memory for Jira software teams. It finds the decisions your team already
made in old comment threads, and records new ones once, on an epic or a space, for every work item
underneath to inherit through the Teamwork Graph. From then on, work that goes against a decision
is flagged as it is written, a Rovo agent says whether it really conflicts, and with one workflow
rule Jira refuses to start it until someone changes the work or changes the decision. Coding agents
ask the same question over MCP before they write code.

Built on Forge for Codegeist 2026: *Build with context. Ship with confidence.*

**Start here**

| To see | Go to |
| --- | --- |
| The app working in Jira, in under 4 minutes | [the video](https://youtu.be/cweTb-Kl_Ao) |
| It running on your own Jira site, with a sample | [Try it](#try-it) |
| How it was built and what we learned | [the Devpost page](https://devpost.com/software/precedent-2tdhvq) |
| What ran on a real site, and what did not | [What we have seen working](#what-we-have-seen-working) |
| How good the automatic flag is, with numbers | [How good the flag is](#how-good-the-flag-is) |

![A work item flagged against a recorded decision, with the agent's verdict](docs/screenshots/item-conflict.jpg)

*A work item proposes a NoSQL document store. The panel shows the decision it goes against and why
that decision was made, and the Rovo agent has judged it: a conflict, with the reason.*

## The problem

Teams decide things in comment threads and meetings, then forget them. Months later someone, or
some agent, ships work that goes against a decision nobody remembered, and the same argument
happens again. Jira holds the work and how it is related. It does not hold "we have been here
before".

## What it does

| | |
|---|---|
| **Finds decisions you already made** | Point it at a space and it reads the descriptions and comments of existing work for decision language ("we decided", "we're going with"). New comments are read as they arrive. Matches wait in an inbox, and nothing is recorded until a person confirms it. |
| **And the ones made elsewhere** | Paste meeting notes, a Confluence page or a chat, or open the decision records kept in your repository. Title, reason, rejected options and status are filled in from the text. It is read in your browser, and only what you record is saved. |
| **Decisions inherit through the graph** | A decision recorded on an epic applies to every work item under it. One recorded on a blocker applies to the work it blocks. The panel on each work item lists the decisions that govern it and the relationship each one arrived through. |
| **Work is flagged both ways** | Each decision carries watch terms. New work that mentions one is flagged within seconds, with one comment that links the decision. Record a decision today and the open work that already mentions its terms is flagged too; the form shows how much there is while you type. |
| **It knows other names for the same thing** | A decision that watches for "document store" also flags work that says MongoDB or DynamoDB, and an option you rejected is watched without being asked. "Move off MongoDB" is not flagged: it does what the decision wants. The panel says which word raised the flag and why. |
| **Two decisions never quietly disagree** | While you write a decision, Precedent says which recorded one it contradicts or repeats, and offers to replace that one with what you typed. |
| **A Rovo agent gives the verdict** | A watch term is a hint, not proof. The agent reads the work item and the decision, says whether they really conflict, and offers the two ways out: change the work, or supersede the decision. It judges up to five items in one go, and a person confirms before a verdict is logged. |
| **A miss teaches it** | When the agent finds a conflict that no watched word gave away, it offers to teach the decision the words that would have. Each one is first tried on work that exists: it is refused when work that follows the decision says it too, or when more than ten open work items do. The next ticket like it is flagged by itself. |
| **The agent works from the workflow** | Put the Precedent agent on a Jira transition and it checks a card by itself as the card moves. |
| **Jira stops the conflict** | A workflow rule, "No open conflict with a recorded decision", refuses the transition while a confirmed conflict is open. A flag nobody has judged yet never blocks anyone. |
| **Check a plan before you start** | Describe a change in a sentence. The decisions it runs into appear while you type, and the agent will judge it. |
| **Coding agents ask first** | The same tools are an MCP server. A coding agent calls `check-proposal` before it picks a datastore and is told to stop if the team ruled it out. Insights counts how many plans agents checked, and how many ran into a decision before any work started. When no watched word matches it is told to judge the meaning itself, not that it is clear to go. |
| **Decisions live in the Teamwork Graph** | A connector writes each decision into the graph as a document linked to its work items, so Rovo Search finds it and Rovo answers from it. |
| **It is searchable in Jira** | `precedentStatus = conflict` and `precedentDecision = "PRC-12"` work in JQL, so filters, boards and anything else in Jira that takes JQL can use them. |
| **Decisions change, with history** | Superseding a decision keeps the old one and shows the lineage. Insights shows which decisions new work keeps colliding with, and a decision points out its own watch terms that mostly raise false alarms. |

| Inherited from a parent and from a blocker | A flag the agent cleared |
|---|---|
| ![Decisions inherited from the parent epic and from a blocking work item](docs/screenshots/inherited.jpg) | ![A cache that trips the same watch term and complies](docs/screenshots/cache-cleared.jpg) |

| Jira refuses to start work with a confirmed conflict | A coding agent that asked first, over MCP |
|---|---|
| ![Jira's message: this work conflicts with a recorded decision](docs/screenshots/refused.jpg) | ![A coding agent finds the conflict and writes no code](docs/screenshots/coding-agent.jpg) |

| No watched word gave this one away, so the agent offers to learn some | The next story like it is flagged by itself |
|---|---|
| ![The agent finds a conflict and offers two phrases as new watch terms](docs/screenshots/learns.jpg) | ![A new story flagged by a phrase the decision has just learned](docs/screenshots/learned.jpg) |

| Decisions picked out of meeting notes | The new one contradicts an old one |
|---|---|
| ![Two decisions found in pasted meeting notes](docs/screenshots/notes.jpg) | ![A warning that an earlier decision may say the opposite](docs/screenshots/contradiction.jpg) |

| No watched word matched; the agent still sees the conflict | Rovo answering from decisions in the graph |
|---|---|
| ![Check a plan page with the agent's verdict](docs/screenshots/plan-agent.jpg) | ![Rovo Search overview citing three Precedent decisions](docs/screenshots/search-overview.jpg) |

| What a decision governs | Insights |
|---|---|
| ![A decision and the work it reaches](docs/screenshots/reach.jpg) | ![Insights page](docs/screenshots/insights.jpg) |

## Try it

Rovo must be enabled on the site for the agent. Everything else works without it.

1. **[Install Precedent on a Jira site](https://developer.atlassian.com/console/install/da4192a5-dc2d-414c-bf1b-1081ff07d1a9?signature=AYABeHFG3OYCba549Y1ilB7Cr%2BsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnE6NFW3OKv%2FMjcMs9lP0EAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOCPavY1rxt3KqbShwIBEIA7YfOFpCfr3jC3AAWsk3vcGISRJppzjFqibp4IeMiS4nNa7YECYrzTCQSFK2P0RGC%2BtpdrewCCNOEeXM4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHLwl2ASsMgrSy%2FBGywKDxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg25rwSUzSn34ZLHKAgEQgDtI%2BWdJDv5brei4ci8zApQ6ThRD0dMHsbvLsdAy1LAVjhDDCYpbWYDcVV9F5mRX5Zzhd2aLRPxTg9pRwQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAeEansp1eS%2F70EHTZyoCQjgAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy1ab07XG4lPLEg2zUCARCAOx7bE4wpEmdMbKxLEPnSPm4emhbCz9URHFcjYgemxVSiZNbVrug%2BxAD1mZ5sAdxLTFlB42DLyePqBKEwAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQvUnxpPeo0VDgJXU3sPRD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKQDQGITXOn%2Bp4XoKxKYqXksYdwuF3CQiPlqg5IKrdcs7RcW4%2FFhs3T1vQgkWNhOIIQ5j7Zxq35Uo3xd%2FAtNdMSiRQ%3D&product=jira)**. It takes about a minute.
2. Open **Apps → Precedent** and choose **Allow access** when asked. The first open takes a little
   longer, while the app sets up its tables.
3. On **Setup**, pick a space and choose **Create sample scenario**. In about ten seconds it adds
   a small checkout rebuild: eight decisions, and an epic with six work items, four of which
   mention something a decision watches for.
4. Follow the four links it shows:
   - the session store item: flagged, with a comment. Click **Precedent** in the right-hand column to open the panel, then
     choose **Check with Precedent** for the verdict and **Confirm selected** in the chat.
   - the delivery estimates item: trips the same watch term and complies. The agent clears it.
   - the progress stepper item: inherits a decision from its parent epic.
   - the saved cards item: inherits a decision from the item that blocks it, and a decision made
     in its comments is waiting in the **Inbox**.
5. See it learn: under the sample epic, add "Show delivery and payment on separate tabs". It is not
   flagged. Choose **Ask Precedent** on its panel, confirm the verdict, and say yes to the words the agent
   offers. Then add "Move gift options to a separate tab": it is flagged by itself.
6. In the same space, create any work item whose summary mentions "graph database". Within a few seconds it has a
   comment from Precedent and a flag in its panel.
7. Open **Check a plan** and try one of the three examples.
8. Open **Inbox**, pick a space with some history and choose **Look through past work** to see the
   decisions your team already made.
9. Search Jira for `precedentStatus in (conflict, review)`.

Three optional extras need an admin. All are described on the Setup tab.

| Optional | Where | What it adds |
|---|---|---|
| Connect the graph connector | Atlassian Administration → Apps → Sites → your site → Connected apps → Precedent → Connections → Connect | Decisions appear in Rovo Search and Rovo answers |
| Expose the MCP tools | Same place → Precedent → enable tools | Coding agents can connect to `https://mcp.atlassian.com/forge/da4192a5-dc2d-414c-bf1b-1081ff07d1a9` |
| Put Precedent in a workflow | Space settings → Workflows → edit → **Add agent** on an early transition and **Add rule** on the one that starts the work | The agent checks cards as they move, and a confirmed conflict cannot be started |

## Installation

**[Install Precedent](https://developer.atlassian.com/console/install/da4192a5-dc2d-414c-bf1b-1081ff07d1a9?signature=AYABeHFG3OYCba549Y1ilB7Cr%2BsAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBnE6NFW3OKv%2FMjcMs9lP0EAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOCPavY1rxt3KqbShwIBEIA7YfOFpCfr3jC3AAWsk3vcGISRJppzjFqibp4IeMiS4nNa7YECYrzTCQSFK2P0RGC%2BtpdrewCCNOEeXM4AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHLwl2ASsMgrSy%2FBGywKDxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMg25rwSUzSn34ZLHKAgEQgDtI%2BWdJDv5brei4ci8zApQ6ThRD0dMHsbvLsdAy1LAVjhDDCYpbWYDcVV9F5mRX5Zzhd2aLRPxTg9pRwQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAeEansp1eS%2F70EHTZyoCQjgAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy1ab07XG4lPLEg2zUCARCAOx7bE4wpEmdMbKxLEPnSPm4emhbCz9URHFcjYgemxVSiZNbVrug%2BxAD1mZ5sAdxLTFlB42DLyePqBKEwAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIQvUnxpPeo0VDgJXU3sPRD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKQDQGITXOn%2Bp4XoKxKYqXksYdwuF3CQiPlqg5IKrdcs7RcW4%2FFhs3T1vQgkWNhOIIQ5j7Zxq35Uo3xd%2FAtNdMSiRQ%3D&product=jira)**

You need to be an admin of the Jira site. The link opens Atlassian's own install page: pick the site,
review what the app may do, and choose **Get app**. What it stores and logs is in
[PRIVACY.md](PRIVACY.md).

## What we have seen working

Everything in this table was run on a real Jira site, not only in tests.

| Feature | How it was checked |
|---|---|
| Finding past decisions | Read 24 existing work items in a space and queued five decisions that were not recorded yet |
| Flag and comment on a new work item | Created work items by hand and through the sample; comment and flag appeared within seconds |
| Flagging open work when a decision is recorded | The form said 12 open items already mentioned the terms; saving flagged all 12 without commenting on them. Removing a term cleared the flags that depended on it |
| Inheritance from a parent epic and from a blocker | Panel on the sample work items, relationships read from the Teamwork Graph and Jira links |
| Agent verdicts, both ways | "Conflicts" on the document store item, "complies" on the cache item; panel updated after each |
| Teaching a decision | "Show delivery and payment on separate tabs" was not flagged. The agent judged it a conflict with "a single page for checkout", offered "separate tabs" and "one tab at a time", and added them after a person confirmed. A new story, "Move gift options to a separate tab", was flagged about three seconds after it was created. On another decision it refused "guests", because the decision itself is about guests |
| Agent on a batch | Five items judged in one run and confirmed together |
| Agent and rule in a workflow | Moving a card to *Selected for Development* started the agent by itself. After the conflict was confirmed, Jira refused *In Progress* with our message. With the work changed and re-checked, the same move went through. An item nobody had judged was not stopped |
| JQL | `precedentStatus` and `precedentDecision` return the right items |
| Check a plan | Three examples on the hub page, then handed to the agent |
| Inbox capture | Decision sentence in a comment → inbox → recorded as a decision |
| MCP | A coding agent was asked to move shopping carts into a document database. It called `check-proposal`, recognised the conflict, and wrote no code. Separately, `record-decision` recorded a decision that Rovo Search cited minutes later |
| Graph connector | Decisions ingested; Rovo Search returns them and its overview cites them |
| Supersede, insights | Lineage and pressure counts on the sample data |

Not proven yet, so not claimed: inheritance from goals (the code path exists, our test site had
no goals to try it on), and the workflow rule in a team-managed space (we ran it in a
company-managed one).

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
  WF[Workflow transition] -- starts --> AG
  ENG -- standing per work item --> PROP[(Work item property)]
  PROP --> JQL[JQL, filters, workflow rule]
  EV --> ENG
  AG --> ENG
  EXT --> MCP --> ENG
  ENG --> SQL
  ENG -- parents, blockers, links --> TWG
  SQL --> CON -- decisions as documents --> TWG
```

| Forge capability | Used for |
|---|---|
| `jira:globalPage`, `jira:issueContext` (Custom UI, Preact) | Decision hub and work item panel, with a status lozenge on the collapsed panel |
| `rovo:agent`, `rovo:skill` × 3, `action` × 10 | The Precedent agent: check, capture and review. Runs in chat, from the panel and from a workflow transition |
| `jira:workflowValidator` | "No open conflict with a recorded decision", evaluated by Jira itself from a Jira expression |
| `jira:entityProperty` | Publishes each work item's standing so JQL and the workflow rule can read it |
| `rovo:mcp` | The same ten actions as tools for outside AI clients |
| Forge Realtime | A verdict given in one place appears in every open panel and hub, without polling |
| Teamwork Graph API | Work item hierarchy and links, to work out what a work item inherits and what a decision reaches |
| `graph:connector` | Ingests decisions as `atlassian:document` objects associated with their work items |
| Forge SQL, KVS | Decisions, scope anchors, checks, inbox, activity |
| Product triggers, scheduled trigger | Flagging on create and edit, decision detection, daily graph sync |

No data leaves Atlassian. The app has no external egress and no third-party services, and is
eligible for *Runs on Atlassian*. It does not call Forge LLMs; the only AI is the site's own Rovo.

### How a decision reaches a work item

```
decision is recorded on     relationship followed from the work item
───────────────────────     ────────────────────────────────────────
a work item          ◄────  itself, its parents (3 levels), its blockers, linked items
a space              ◄────  its space
a label, a component ◄────  its labels and components
everyone             ◄────  always
```

Relationships are read from the Teamwork Graph when a user is looking, and from Jira links as
well, because the graph indexes new work a few minutes late and background triggers have no user
to query as. The panel says which source it used. A decision that is not attached anywhere near
a work item still shows up when the work item mentions one of its watch terms, or is worded
like it.

### Why a rule and a model

The flag is a rule: watch terms, about sixty families of names for the same kind of thing, the
options a decision rejected, and whether the text moves towards one of them or away from it. It
costs nothing, runs on every new work item and can always say why it fired. It is also wrong some
of the time: a cache in a key-value store mentions the term and breaks no rule. So the flag only
says "look at this", and the Rovo agent, when asked, reads both texts and gives the verdict. Rules
decide when to look. The model decides what it means. A person confirms it, and only a confirmed
conflict can stop work.

### How good the flag is

`npm run eval` measures it on 160 made-up work items against made-up decisions: some that go
against one, some that only sound like it, and some that have nothing to do with it. The rules were
tuned on one half. The other half was held back, and it is the honest number.

| | Watch terms only, all 160 | Now, tuned half | Now, held-back half |
|---|---|---|---|
| Real conflicts flagged | 33% | 92% | **58%** |
| Look-alikes flagged for review | 67% | 29% | **42%** |
| Unrelated work flagged | 0% | 0% | **0%** |

What the flag misses is what the agent is for: when no word matches, `check-proposal` hands over
every decision in force and tells the agent to judge the meaning. And a conflict the agent finds
that way can teach the flag (`add-watch-terms`), so the number is a starting point for a team and not a ceiling.
We also asked the agent for watch terms from the decision alone, without a missed work item to
learn from. It offered "money" and "database". That is why every new term is tried on real work first.

### How fast it is

Measured on a real Jira site before and after the last round of work, with the same data.

| | Before | Now |
|---|---|---|
| Come back to Precedent | 4.6 s until the list shows | at once, then refreshed behind it in about 1 s |
| Open a decision from the list | 5.1 s | at once; it is read when you point at its row |
| Open the panel on a work item | 2.1 s | about 1 s |
| Give a verdict | after 10 waits in a row | 6 ms; it is saved behind the screen, and undone if saving fails |
| Record a decision | 20 waits in a row | 7 |

How: the page draws from what the browser last read and corrects itself, the backend asks for
everything it can side by side and writes in batches, and Forge Realtime tells open pages when
something changed, so nothing polls. The page itself is 64 KB, compressed. The first call after
a quiet spell is slower (2 to 4 s), because Forge starts the function from cold.

## Coding agents

`agent-skills/precedent/SKILL.md` is an open skill file for any agent that reads skills. Add the
MCP server, drop the skill in, and the agent checks its plan against recorded decisions before it
writes code, and stops when one blocks it.

## Develop

```bash
npm install
npm --prefix static/ui install
npm --prefix static/ui run build      # Custom UI bundle
npm test                              # tests: matching, inheritance, detection, and the resolvers against a real SQL engine
npm run eval                          # how often the flag is right
forge deploy -e development
forge install -e development
```

`npm --prefix static/ui run dev` serves the UI outside Jira against fixture data, for design work.
Add `?theme=dark` to see it as it looks in a dark Jira.

| Path | Contents |
|---|---|
| `manifest.yml` | Modules, actions, scopes |
| `src/engine/` | What governs a work item and why, plan checks, decision detection |
| `src/backlog.js`, `src/status.js` | Checking open and past work, and publishing each item's standing to Jira |
| `src/graph/` | Teamwork Graph queries and the connector |
| `src/actions.js` | Agent and MCP tool handlers |
| `src/resolvers.js`, `src/triggers.js` | UI backend and event handlers |
| `src/db/` | Forge SQL schema and data access |
| `skills/`, `resource/agent/` | Rovo skills and the agent prompt |
| `agent-skills/` | Open skill for outside coding agents |
| `static/ui/` | Custom UI (Vite, React) |

## License

MIT
