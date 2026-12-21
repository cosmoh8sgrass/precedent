---
name: decision-review
description: Review the health of the team's recorded decisions and recommend which to re-confirm, replace or retire. Use when asked which decisions need review, are stale, are out of date, or keep being challenged by new work.
allowed-tools: list-decisions-for-review get-decision supersede-decision
---

# Reviewing decisions

Decisions go stale. The reason behind one stops being true, and people either follow a rule that no longer makes sense or quietly ignore it. This skill finds the decisions worth another look.

## Steps

1. Call `list-decisions-for-review`. It returns three groups:
   - `reviewDatePassed`: the team set a review date and it has gone by.
   - `underPressure`: new work items keep colliding with the decision.
   - `stillProposed`: never signed off.
2. For any decision you are going to make a recommendation about, call `get-decision` to read the rationale and recent checks.
3. Report, most urgent first, with a recommendation for each.

## How to read the signals

**Under pressure.** A decision that keeps colliding with new work means one of two things. Either the team does not know about it, in which case it needs to be socialised and is doing its job by catching these. Or the team knows and keeps needing to do otherwise, in which case the decision is probably wrong for where the team is now and should be superseded. Read the `collidingWorkItems` and the check notes to tell which. Several unrelated teams hitting it suggests the second.

**Review date passed.** Read the rationale. If the reason still holds, recommend re-confirming with a new review date. If the reason named something that has since changed, recommend superseding.

**Still proposed.** A proposal that has sat for weeks is a decision nobody owns. Recommend that someone either accept or withdraw it.

## Report format

One line with the count, then a short entry per decision:

- **PRC-4 Every customer-facing change ships behind a feature flag**: review date passed 12 days ago. The rationale (safe releases during business hours) still holds. Recommend re-confirming.

## Replacing a decision

If the user wants to act on a recommendation to replace a decision, draft the new decision, show it, and call `supersede-decision` only after they confirm. Explain in `rationale` what changed since the earlier decision.
