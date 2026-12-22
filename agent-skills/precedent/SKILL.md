---
name: precedent
description: Check planned code changes against the team's recorded decisions before writing code, and record significant decisions afterwards, using the Precedent MCP server for Jira. Use before choosing a library, database, vendor, region, API style or user flow, when starting work on a Jira work item, and when the user asks why something is done a certain way.
---

# Precedent: build with what the team already decided

Teams record their decisions in Precedent, a Jira app. Each decision has a key such as `PRC-12`, a
statement, the reasons, the alternatives that were rejected, and the work it applies to. This skill
makes you look before you build, so you do not ship code that goes against a decision nobody
mentioned in the prompt.

It needs the Precedent MCP server. If its tools are not available, tell the user once and carry on
without it; see [Setup](#setup).

## When to use it

| Moment | Tool |
|---|---|
| You are about to choose a technology, store or move data, add a dependency, or change an API or user flow | `check-proposal` |
| The task names a Jira work item (`PAY-142`) | `get-applicable-decisions` |
| The user asks "why do we do X" or "can we use Y" | `search-decisions`, then `get-decision` |
| You and the user settled a significant, lasting choice | `record-decision`, after the user confirms |
| The user says a decision is out of date | `supersede-decision`, after the user confirms |

Skip it for changes that decide nothing: renames, formatting, a bug fix that follows the existing
design.

## Before you write code

1. Call `check-proposal` with `proposal` set to two or three sentences describing what you intend
   to do. Name the concrete things: the library, the datastore, the cloud region, the protocol. The
   tool matches on them, so "add a cache" finds less than "add an in-memory session cache in the us-east region".
2. Read the result.
   - `likelyConflicts` is above zero: **stop**. Do not start the implementation. Read each returned
     `statement`. If your plan breaks the rule, tell the user which decision it breaks, quote the
     statement and its recorded rationale without adding to it, and offer the two honest ways forward: change the approach to
     comply, or ask the decision's owners to supersede it. Never work around a decision quietly.
   - `likelyConflicts` is zero: no watched word matched, which is not a clearance. Read every
     statement in `decisions` and `otherDecisions` and judge your plan by meaning. If it breaks one,
     stop as above. If not, follow the ones that bear on it and name those in your summary.
   - `checkedAgainst` is zero: nothing has been recorded yet. Proceed.
3. A matched watch term is a hint, not a verdict. "Retire the last document store" mentions
   a document store and complies with a relational-only rule. Read the statement before you call a conflict.

When the task comes from a Jira work item, call `get-applicable-decisions` with its key instead. It
also returns decisions the work item inherits through the Teamwork Graph, for example from its
parent epic or from an item that blocks it, which a text match on your plan would miss.

## While you work

Cite decision keys where they shaped the code: in the pull request description, and in a code
comment when a reader would otherwise "fix" the choice (`// PRC-7: internal calls use binary RPC`).

If you judged a work item against a decision, call `log-precedent-check` with the work item key,
the decision key, `complies` or `conflicts`, and one sentence saying why. The verdict then shows on
the work item in Jira for the people reviewing your change.

If the answer says `missedByWatchTerms`, the automatic flag did not see that conflict. Offer the user
two to four short phrases copied from the work item, and call `add-watch-terms` after they agree.

## After a significant choice

If the session produced a choice the next person should not have to rediscover, offer to record it.
Draft it and show the user before calling anything:

- **title**: short, stated as the rule ("Public APIs are REST; internal calls may use binary RPC")
- **statement**: one to three sentences someone could check work against
- **rationale**: the reasons and evidence
- **alternativesConsidered**: `option - why rejected; option - why rejected`
- **watchTerms**: three to eight lower-case words that would appear in work that goes *against*
  it, usually the rejected options (`soap, xml-rpc`)
- **appliesTo**: a work item key for an epic and everything under it, a space key for a whole
  space, `label:name`, `component:name`, or `everyone`

Call `record-decision` only after the user says yes. Report the key it returns.

## Rules

- Never invent a decision. If nothing is recorded, say so.
- Quote the decision key and statement whenever you rely on one.
- A decision marked `reviewDue` still applies; mention that it is due for review.
- A superseded decision is history. Use the one named in `replacedBy`.
- Recording and superseding change shared team state. Always confirm the wording first.

## Setup

1. A Jira admin installs Precedent and, in Atlassian Administration under Apps, Sites, the site,
   Connected apps, Precedent, turns on the tools to expose over MCP.
2. Add the server to your client as a remote MCP server. The address is shown on the Setup tab of
   the Precedent app in Jira and has the form `https://mcp.atlassian.com/forge/<app-id>`.
3. On first use the client opens an Atlassian consent screen. Every call then runs with your own
   Jira permissions.

Tools: `check-proposal`, `search-decisions`, `get-decision`, `get-applicable-decisions`,
`get-work-item-discussion`, `record-decision`, `supersede-decision`, `log-precedent-check`,
`add-watch-terms`, `list-decisions-for-review`.
