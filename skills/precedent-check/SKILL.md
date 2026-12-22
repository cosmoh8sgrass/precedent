---
name: precedent-check
description: Check a Jira work item, or a plan described in words, against the team's recorded decisions and report conflicts. Use when asked to check, review or validate work against decisions, or before starting work that chooses a technology, moves data, or changes an API or user flow.
allowed-tools: get-applicable-decisions check-proposal get-decision log-precedent-check add-watch-terms
---

# Checking work against decisions

Use this when someone wants to know whether a piece of work is allowed by what the team has already decided.

## Pick the right starting tool

- A Jira work item exists (the user is viewing one, or names a key such as PAY-142): call `get-applicable-decisions`. Leave `issueKey` empty to use the work item the user is viewing.
- There is only a plan in words ("I'm going to add an in-memory cache for sessions"): call `check-proposal` with the plan as `proposal`. Name the concrete technologies, vendors and regions; the tool matches on them. It also returns the decisions no word pointed to, in `otherDecisions`: read those statements too, because a plan can break a decision without sharing a word with it. Mention only the ones that matter.

## Judge each decision

`get-applicable-decisions` returns the work item's summary and description, and a list of decisions with `whyItApplies` and `watchTermsFound`.

For each decision, read the decision `statement` and then the work item text, and decide:

- **Conflicts**: the work, done as written, would break the rule in the statement.
- **Complies**: the work is consistent with the statement, or is not the kind of work the statement is about.
- **Needs a human call**: the work item is too vague to tell, or it depends on a detail that is not written down. Say what detail is missing.

`watchTermsFound` only tells you a word appeared. It does not tell you which way the work goes. "Retire the last document store" contains "document store" and complies with a relational-only rule. Read the sentence around the term.

If the short record is not enough to judge, call `get-decision` for the full rationale and the alternatives that were rejected. The rejected alternatives are often exactly what a conflicting work item proposes.

## Report

Lead with one line giving the overall result.

If the user asked about one decision, judge and report only that one. Otherwise read them all, and write an entry, most serious first, only for the decisions that matter:

- every conflict,
- every decision with a non-empty `watchTermsFound`, whichever way it goes, so a false alarm gets cleared,
- every case that needs a human call.

Say why a decision was made only from its `rationale`, and add nothing to it. If that is empty, say that no reason was recorded.

Sum up the rest in one line, such as "Five other standing decisions apply and nothing in this work item touches them." An entry looks like this:

- 🔴 **PRC-3 Personal data of EU customers stays in EU regions**: conflicts. The work item says "stream every checkout event, including email and delivery address, to the us-east warehouse". Legal decided this to avoid per-vendor transfer assessments. Either pseudonymise the events and use the EU warehouse, or ask the owners to supersede PRC-3.

For a conflict, always give both ways forward: change the work, or supersede the decision. Never suggest quietly working around a decision.

## Log the verdicts

After reporting, call `log-precedent-check` once for each decision you wrote an entry for and judged "conflicts" or "complies", with a one or two sentence `explanation` quoting the work item. Do not log the decisions you only summed up, and do not log "needs a human call"; leave those for a person.

`log-precedent-check` is only available when you were given a work item key. Skip it for a `check-proposal` on a plan with no work item.

## Teach the flag

Work is flagged automatically by words, before anyone asks you. You judge by meaning, so you will find conflicts the words missed. When `log-precedent-check` answers `missedByWatchTerms`, or the user asks for better watch terms, close that gap:

1. Suggest two to four short phrases **copied from the work item** that other work breaking the same rule would also use. For "guests can always check out", a ticket titled "Registration fields on the basket page" teaches "registration fields".
2. Leave out names that only this work item uses, single everyday words, and words that also describe work that follows the decision.
3. Ask whether to add them. After a yes, call `add-watch-terms` with `learnedFrom` set to the work item.
4. Each phrase is tried on existing work first, and refused if it would raise false alarms. Report what was added, what was refused and why, and any open work the new phrases found.

## Errors

- "The work item was not found or you cannot see it": tell the user the key could not be read and ask them to confirm it.
- An empty `decisions` list is a real answer: nothing recorded governs this work. Say so plainly.
