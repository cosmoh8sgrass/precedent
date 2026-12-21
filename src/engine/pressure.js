import { ACTIVE_STATUSES } from '../db/repo.js';

/**
 * Where each work item stands against each decision: the newest check per pair.
 * Expects checks newest first, the order the database returns them in, and keeps that order.
 */
export function standingChecks(checks) {
  const latest = new Map();
  for (const check of checks) {
    const pair = `${check.decisionId}:${check.issueId}`;
    if (!latest.has(pair)) latest.set(pair, check);
  }
  return [...latest.values()];
}

/**
 * Drops checks against decisions that were superseded, retired or deleted. Nobody has to act on
 * work that goes against a decision which no longer holds.
 */
export function againstDecisionsInForce(checks, decisions) {
  const inForce = new Set(decisions.filter((d) => ACTIVE_STATUSES.includes(d.status)).map((d) => d.id));
  return checks.filter((check) => inForce.has(check.decisionId));
}

/**
 * One work item's standing checks, summed up for everything outside this app: { status, decisions }.
 * The worst standing check decides the status. A conflict someone confirmed and a watch term nobody
 * has looked at yet are kept apart, because only the first should ever hold work back. For the
 * same reason, going against a decision that is only proposed is something to review.
 */
export function statusFrom(standing, decisions) {
  const byId = new Map(decisions.map((d) => [d.id, d]));
  const counted = againstDecisionsInForce(standing, decisions).filter((c) => c.verdict !== 'dismissed');
  const open = counted.filter(isOpen);
  const agreed = (c) => byId.get(c.decisionId).status === 'accepted';
  const status = open.some((c) => c.verdict === 'conflicts' && agreed(c)) ? 'conflict' : open.length ? 'review' : counted.length ? 'clear' : 'none';
  return { status, decisions: counted.map((c) => byId.get(c.decisionId).key).sort() };
}

export const isOpen = (check) => check.verdict === 'flagged' || check.verdict === 'conflicts';

/** Counts per decision: { [decisionId]: { open, conflicts, cleared } }. */
export function pressureByDecision(standing) {
  const pressure = {};
  for (const check of standing) {
    const entry = (pressure[check.decisionId] ||= { open: 0, conflicts: 0, cleared: 0 });
    if (check.verdict === 'flagged') entry.open += 1;
    else if (check.verdict === 'conflicts') entry.conflicts += 1;
    else if (check.verdict === 'complies' || check.verdict === 'acknowledged') entry.cleared += 1;
  }
  return pressure;
}
