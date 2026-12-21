---
name: decision-capture
description: Turn a discussion into a well-formed decision record with a checkable statement, rationale, rejected alternatives, scope and watch terms. Use when asked to record, capture, log or save a decision, or when a comment thread has clearly settled a question.
allowed-tools: get-work-item-discussion search-decisions record-decision supersede-decision get-applicable-decisions log-precedent-check
---

# Capturing a decision

A decision record is only useful if someone can later check work against it. This skill is about writing records that can be checked.

## Steps

1. **Read the discussion.** If the decision was made on a Jira work item, call `get-work-item-discussion` (leave `issueKey` empty for the work item the user is viewing). If the user described the decision in chat, use what they said.
2. **Make sure a decision was actually made.** Look for the point where the thread settles: "we decided", "going with", "agreed", a sign-off from the person who owns the call. If people are still weighing options, say the thread is still open and stop. Do not record a decision that has not been made.
3. **Look for an existing decision on the same topic.** Call `search-decisions` with the topic. If one exists and the new decision changes it, this is a replacement: use `supersede-decision` instead of `record-decision`, so history is kept. If one exists and says the same thing, tell the user it is already recorded and stop.
4. **Draft the record** using the fields below and show it to the user.
5. **Wait for confirmation.** Only after the user agrees, call `record-decision` (or `supersede-decision`).
6. **Report** the new decision key and link.
7. **Reach the backlog.** The result lists open work that already mentions a watch term in `openWorkToCheck`. Name those work items and offer to check them. If the user agrees, take them one at a time: call `get-applicable-decisions` for the work item, judge it against the new decision only, and call `log-precedent-check` with the verdict. A mention is a hint, not proof, so read the description first.

## Writing each field

**title**: short and imperative, readable in a list. "One relational database is the system of record for every service", not "Database discussion".

**statement**: the rule itself, in one to three sentences, specific enough that a reviewer could hold a work item up against it. Include the boundary: what it covers and what it does not.
- Checkable: "Personal data of EU residents is stored and processed only in EU regions. It is not copied to any other region, including for analytics."
- Not checkable: "We should be careful with EU data."

**rationale**: why. Name the evidence, incident, constraint or person behind it. This is what stops the decision being re-argued, so do not leave it thin.

**alternativesConsidered**: what was rejected, as "option - why rejected" separated by semicolons. If the thread did not discuss alternatives, leave it empty rather than inventing some.

**watchTerms**: three to eight lower-case words or short phrases that would appear in future work that goes AGAINST this decision. These drive automatic flagging, so choose them carefully.
- Use the rejected alternatives and their common names: "nosql, document store, key-value store".
- Use phrases for the forbidden approach: "release branch", "us-east", "multi-step".
- Do not use words that describe complying work, or generic words ("database", "data", "api"): they flag everything.

**appliesTo**: the narrowest scope that is still true.
- A work item key (PAY-100): the item and everything under it or blocked by it in the Teamwork Graph. Use the epic for a decision about one initiative.
- A space key (PAY): all work in that space.
- "label:payments" or "component:checkout".
- "everyone": organisation-wide. Use only for real cross-team rules.

**reviewInDays**: set when the decision rests on something that will change (a vendor contract, a traffic level, an experiment result). 180 is a reasonable default for architecture choices. Omit for decisions with no natural expiry.

**status**: "accepted" unless the user says it still needs sign-off, then "proposed".

## Draft format

**Title**: ...
**Decision**: ...
**Why**: ...
**Rejected**: ...
**Applies to**: ...
**Watch for**: ...

Record this?
