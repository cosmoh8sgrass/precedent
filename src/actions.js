import { afterSave, openWorkMentioning } from './backlog.js';
import * as repo from './db/repo.js';
import { ensureSchema } from './db/schema.js';
import { evaluateIssue } from './engine/applicability.js';
import { ACTIVE_STATUSES, standingChecks } from './engine/pressure.js';
import { assessProposal } from './engine/proposal.js';
import { relatedDecisions } from './engine/related.js';
import { findDecisions } from './engine/search.js';
import { tryTerms } from './engine/terms.js';
import { describeTerms, readText, signalOf } from './engine/watch.js';
import { canBrowse, getComments, getIssue, getIssues, visibleIssueIds, whoAmI } from './jira.js';
import { HUB_CHANNEL, announce, issueChannel } from './live.js';
import { InputError, createDecision, decisionDetail, normalizeDecision, recordCheck, resolveScope, supersedeDecision, teachDecision } from './decisions.js';
import { truncate } from './util/text.js';
import { decisionUrl, getSettings, getSite, issueUrl, rememberSite } from './site.js';
import { callerOf } from './util/caller.js';

/**
 * These functions back the Rovo agent's actions and the MCP tools. They return compact JSON
 * with an explicit "guidance" line, because the caller is a language model deciding what to do
 * next, not a person reading a screen.
 */

const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;

function actorOf(payload, context) {
  // Never trust an account id passed as an input: inputs are filled in by a language model.
  return context?.principal?.accountId || context?.accountId || payload?.context?.accountId || null;
}

function issueFrom(payload) {
  const fromInput = String(payload?.issueKey || payload?.workItemKey || '').trim();
  // A key that was given but cannot be read must not fall back to whatever is on the screen: the
  // verdict would land on the wrong work item.
  if (fromInput) return fromInput.match(/(?:^|[^A-Z0-9_-])([A-Z][A-Z0-9_]*-\d+)\b/i)?.[1].toUpperCase() || null;
  const fromContext = payload?.context?.jira?.issueKey;
  if (typeof fromContext === 'string' && ISSUE_KEY.test(fromContext)) return fromContext.toUpperCase();
  return null;
}

function cloudIdOf(payload, context) {
  return payload?.context?.cloudId || context?.cloudId || context?.installContext?.split('/').pop() || null;
}

function brief(decision, site) {
  return {
    key: decision.key,
    title: decision.title,
    status: decision.status,
    statement: decision.statement,
    rationale: truncate(decision.rationale, 700),
    watchTerms: decision.watchTerms,
    appliesTo: decision.anchors.map((a) => `${a.kind}: ${a.label}`),
    decidedAt: decision.decidedAt?.slice(0, 10) || null,
    reviewDue: decision.reviewDue,
    url: decisionUrl(site, decision.id),
  };
}

async function guarded(name, payload, context, handler) {
  try {
    const cloudId = cloudIdOf(payload, context);
    const working = getSite().then((site) => handler({ actor: actorOf(payload, context), cloudId, site }));
    const [result] = await Promise.all([working, ensureSchema(), cloudId ? rememberSite({ cloudId }) : null]);
    console.log(`action ${JSON.stringify({ name, ok: true })}`);
    return result;
  } catch (error) {
    if (error instanceof InputError) {
      console.log(`action ${JSON.stringify({ name, ok: false, refused: error.message })}`);
      return { ok: false, error: error.message };
    }
    console.error(`Action ${name} failed`, error?.stack || error);
    return { ok: false, error: `Precedent could not complete "${name}". ${error?.status === 404 ? 'The work item was not found or you cannot see it.' : 'Try again in a moment.'}` };
  }
}

/**
 * Decides how this call may read Jira. Chat and MCP calls normally carry a user token, and then
 * everything is read as that person. When there is none (an automation run, or someone who has
 * not granted the app access yet) reads happen as the app, and `check` first confirms with Jira
 * that the person asking may see the work item, so the agent cannot be used to peek at hidden work.
 */
async function accessFor(actor) {
  let asUser = false;
  try {
    asUser = Boolean(await whoAmI());
  } catch {
    asUser = false;
  }
  return {
    asUser,
    viewer: asUser ? null : actor,
    async check(key) {
      if (asUser || !actor) return;
      if (!(await canBrowse(actor, { issueKey: key }))) {
        throw Object.assign(new Error(`${key} is not visible to the person asking`), { status: 404 });
      }
    },
  };
}

/**
 * A test for "may the person asking see this work item". Checks quote the work they were made on.
 * Without a user token nobody can be asked, so nothing is shown.
 */
async function canSee(access, issueIds) {
  const visible = access.asUser && issueIds.length ? await visibleIssueIds([...new Set(issueIds.map(String))]) : new Set();
  return (check) => visible.has(String(check.issueId));
}

export async function searchDecisions(payload, context) {
  return guarded('search decisions', payload, context, async ({ site }) => {
    const text = String(payload.query || '').trim();
    const includeHistory = payload.includeHistory === true || payload.includeHistory === 'true';
    const decisions = await repo.listDecisions(includeHistory ? {} : { statuses: ACTIVE_STATUSES });
    const limit = Math.min(Math.max(Number(payload.limit) || 6, 1), 15);
    const matches = text ? findDecisions(decisions, text, limit) : decisions.slice(0, limit);
    return {
      ok: true,
      total: decisions.length,
      decisions: matches.map((d) => brief(d, site)),
      guidance: matches.length
        ? 'Quote the decision key and statement when you rely on one. Decisions marked reviewDue may be out of date; say so.'
        : 'No recorded decision matches. Say that nothing has been recorded on this topic rather than guessing.',
    };
  });
}

export async function getDecision(payload, context) {
  return guarded('get decision', payload, context, async ({ actor, site }) => {
    const id = repo.parseDecisionId(payload.decisionKey);
    if (!id) throw new InputError('Give a decision key such as PRC-12.');
    const [detail, access] = await Promise.all([decisionDetail(id), accessFor(actor)]);
    if (!detail) throw new InputError(`No decision ${repo.decisionKey(id)} exists.`);
    const { decision, lineage } = detail;
    const checks = detail.checks.filter(await canSee(access, detail.checks.map((c) => c.issueId)));
    return {
      ok: true,
      decision: {
        ...brief(decision, site),
        alternativesConsidered: decision.alternatives,
        consequences: decision.consequences,
        source: decision.sourceUrl || decision.sourceType,
      },
      replaces: lineage.earlier.map((d) => `${d.key}: ${d.title}`),
      replacedBy: lineage.later.map((d) => `${d.key}: ${d.title}`),
      recentChecks: checks.slice(0, 8).map((c) => ({ workItem: c.issueKey, verdict: c.verdict, by: c.source, note: truncate(c.explanation, 200) })),
      guidance: decision.status === 'superseded' ? 'This decision was replaced. Use the decision named in replacedBy instead.' : undefined,
    };
  });
}

export async function getApplicableDecisions(payload, context) {
  return guarded('get applicable decisions', payload, context, async ({ actor, site, cloudId }) => {
    const key = issueFrom(payload);
    if (!key) throw new InputError('Give a work item key such as PAY-142, or open the agent on a work item.');
    const access = await accessFor(actor);
    await access.check(key);
    const evaluation = await evaluateIssue({ issueIdOrKey: key, cloudId, asUser: access.asUser });
    return {
      ok: true,
      workItem: {
        key: evaluation.issue.key,
        summary: evaluation.issue.summary,
        description: truncate(evaluation.issue.description, 12000),
        type: evaluation.issue.type,
        status: evaluation.issue.status,
        url: issueUrl(site, evaluation.issue.key),
      },
      graphSource: evaluation.context.source,
      decisions: evaluation.items.map((item) => ({
        ...brief(item.decision, site),
        whyItApplies: item.via.map((v) => {
          const labels = { direct: 'recorded on this work item', parent: 'inherited from parent', blocker: 'inherited from a blocking item', linked: 'from a linked item', goal: 'inherited from goal', project: 'applies to the whole space', label: 'applies to label', component: 'applies to component', global: 'applies to everyone', watch: 'mentions watched term(s)', similar: 'similar wording', checked: 'a verdict was logged on this work item' };
          return `${labels[v.kind] || v.kind}${v.label && !['direct', 'global', 'checked'].includes(v.kind) ? ` ${v.label}` : ''}`;
        }),
        watchTermsFound: describeTerms(item.decision, item.signal),
        ...(item.leaving.length ? { mentionedToMoveAwayFrom: item.leaving } : {}),
        currentState: item.state,
        lastCheck: item.check ? { verdict: item.check.verdict, by: item.check.source, note: truncate(item.check.explanation, 200) } : null,
      })),
      guidance:
        'Read each decision statement against the work item as written. If the user asked about one decision, judge only that one. ' +
        'Otherwise report in detail only what matters: conflicts, every decision with watchTermsFound (whichever way it goes), and cases a person must decide; sum up the rest in one line. ' +
        'watchTermsFound is a hint, not proof: read the description. mentionedToMoveAwayFrom lists words that appear because the work leaves that thing behind. Then call log-precedent-check once for each decision you reported as conflicting or complying.',
    };
  });
}

export async function getWorkItemDiscussion(payload, context) {
  return guarded('get work item discussion', payload, context, async ({ actor, site }) => {
    const key = issueFrom(payload);
    if (!key) throw new InputError('Give a work item key such as PAY-142, or open the agent on a work item.');
    const access = await accessFor(actor);
    await access.check(key);
    const [issue, comments] = await Promise.all([getIssue(key, { asUser: access.asUser }), getComments(key, { asUser: access.asUser, max: 40 })]);
    return {
      ok: true,
      workItem: { key: issue.key, summary: issue.summary, description: truncate(issue.description, 3000), status: issue.status, url: issueUrl(site, issue.key) },
      comments: comments.slice(-30).map((c) => ({ author: c.authorName, authorAccountId: c.author, date: c.created?.slice(0, 10), text: truncate(c.text, 1200) })),
      guidance:
        'Look for the point where the discussion settles. Capture what was decided, why, and what was rejected. ' +
        'If the thread is still open, say so and do not record a decision.',
    };
  });
}

/** The proposal check in the shape both the agent tool and the hub's "Check a plan" page use. */
export async function proposalReport({ proposal: raw, projectKey }, site) {
  const proposal = String(raw || '').trim();
  if (proposal.length < 8) throw new InputError('Describe the change you intend to make in a sentence or two.');
  const decisions = await repo.listDecisions({ statuses: ACTIVE_STATUSES });
  const found = assessProposal(proposal, decisions, { projectKey }).map(({ decision, watchTermsFound }) => ({
    ...brief(decision, site),
    watchTermsFound: describeTerms(decision, watchTermsFound),
    relevance: watchTermsFound.length ? 'likely conflict' : 'related',
  }));
  const listed = new Set(found.map((d) => d.key));
  const others = decisions.filter((d) => !listed.has(d.key));
  return {
    checkedAgainst: decisions.length,
    likelyConflicts: found.filter((r) => r.relevance === 'likely conflict').length,
    decisions: found,
    // Words decide what is listed first, never what is left out: a plan can break a decision
    // without sharing a word with it, and only a reader notices that. The reason goes along, because
    // an agent that has to explain a conflict without it makes one up.
    otherDecisions: others.slice(0, OTHERS_MAX).map((d) => ({ key: d.key, title: d.title, statement: truncate(d.statement, 300), rationale: truncate(d.rationale, 300) })),
    notListed: Math.max(0, others.length - OTHERS_MAX),
  };
}

export async function checkProposal(payload, context) {
  return guarded('check proposal', payload, context, async ({ site }) => {
    const report = await proposalReport(payload, site);
    await repo.logPlanCheck(callerOf(payload), report.decisions.filter((d) => d.watchTermsFound.length).map((d) => d.key));
    return {
      ok: true,
      ...report,
      guidance: report.likelyConflicts
        ? 'STOP before implementing. The proposal touches something a recorded decision rules on. Read each statement: if the proposal contradicts it, either change the approach to comply, or tell the user which decision blocks it and that it must be superseded by its owners first. Do not silently work around a decision. Read the statements in otherDecisions too, for one it contradicts in other words.'
        : report.checkedAgainst
          ? `No watch term matched. That is not a clearance: a watch term is a word, and the proposal may contradict a decision in other words. Judge the proposal against every statement in decisions and in otherDecisions. If it contradicts one, STOP: change the approach to comply, or tell the user which decision blocks it and that it must be superseded by its owners first. If it contradicts none, go ahead, follow the ones that bear on it, and mention those only.${report.notListed ? ` ${report.notListed} more decisions did not fit here: use search-decisions with the topic of the proposal as well.` : ''}`
          : 'Nothing has been recorded yet, so no decision covers this. Proceed, and if you make a significant choice, offer to record it with record-decision.',
    };
  });
}

/**
 * Finishes a save, and returns the work already in the backlog that the decision runs into, for
 * the agent to offer to check. That is only looked for when Jira can be read as the person
 * asking: the list names work items, and the app itself sees more of them than any one person may.
 */
async function openWorkAfter(decision, actor, access, also = []) {
  const sweep = access.asUser && (await getSettings()).autoFlag;
  const { found } = await afterSave(decision, actor, { sweep, also });
  return found.slice(0, 10).map((issue) => ({ workItem: issue.key, summary: issue.summary, status: issue.status, watchTermsFound: issue.terms }));
}

const openWorkGuidance = (openWork, key) =>
  openWork.length
    ? ` Open work already mentions its watch terms, listed in openWorkToCheck and flagged for review. Name those work items, then offer to check them against ${key} one by one (get-applicable-decisions, then log-precedent-check).`
    : '';

export async function recordDecision(payload, context) {
  return guarded('record decision', payload, context, async ({ actor, site }) => {
    const sourceKey = issueFrom({ issueKey: payload.sourceWorkItemKey, context: payload.context });
    const access = await accessFor(actor);
    let sourceIssue = null;
    if (sourceKey) {
      try {
        await access.check(sourceKey);
        sourceIssue = await getIssue(sourceKey, { asUser: access.asUser });
      } catch {
        sourceIssue = null;
      }
    }
    const [{ anchors, unresolved }, current] = await Promise.all([
      resolveScope(payload.appliesTo, { asUser: access.asUser, viewer: access.viewer, fallbackIssue: sourceIssue }),
      repo.listDecisions({ statuses: ACTIVE_STATUSES }),
    ]);
    // Without this the decision would apply to everyone, which is the opposite of a narrow scope
    // that could not be read.
    if (!anchors.length && (unresolved.length || payload.sourceWorkItemKey)) {
      throw new InputError(`Nothing was recorded, because ${unresolved.join(', ') || payload.sourceWorkItemKey} could not be found. Give a work item key (PAY-100), a space key (PAY), "label:x", "component:x" or "everyone" in appliesTo.`);
    }
    const decision = await createDecision(
      {
        title: payload.title,
        statement: payload.statement,
        rationale: payload.rationale,
        alternatives: payload.alternativesConsidered,
        consequences: payload.consequences,
        watchTerms: payload.watchTerms,
        tags: payload.tags,
        status: payload.status === 'proposed' ? 'proposed' : 'accepted',
        reviewInDays: payload.reviewInDays,
        anchors,
        sourceType: callerOf(payload),
        sourceRef: sourceIssue?.key || null,
        sourceUrl: sourceIssue ? issueUrl(site, sourceIssue.key) : null,
      },
      actor
    );
    const openWork = await openWorkAfter(decision, actor, access);
    const related = relatedDecisions(decision, current).map((match) => ({ key: match.decision.key, title: match.decision.title, statement: match.decision.statement, how: match.kind }));
    return {
      ok: true,
      recorded: brief(decision, site),
      scopeNotUnderstood: unresolved,
      openWorkToCheck: openWork,
      relatedDecisions: related,
      guidance: `Tell the user the decision was recorded as ${decision.key} and give the link.${unresolved.length ? ' Mention the scope entries that could not be matched.' : ''}${related.length ? ' Compare it with relatedDecisions: when one says the opposite or the same, name it, say that both are now in force, and ask the user to retire one of them on its page in Precedent.' : ''}${openWorkGuidance(openWork, decision.key)}`,
    };
  });
}

export async function supersede(payload, context) {
  return guarded('supersede decision', payload, context, async ({ actor, site }) => {
    const id = repo.parseDecisionId(payload.decisionKey);
    if (!id) throw new InputError('Give the key of the decision being replaced, such as PRC-12.');
    const { successor, replaced } = await supersedeDecision(
      id,
      {
        title: payload.title,
        statement: payload.statement,
        rationale: payload.rationale,
        alternatives: payload.alternativesConsidered,
        watchTerms: payload.watchTerms || undefined,
        sourceType: callerOf(payload),
      },
      actor
    );
    const openWork = await openWorkAfter(successor, actor, await accessFor(actor), [replaced]);
    return {
      ok: true,
      replaced: repo.decisionKey(id),
      recorded: brief(successor, site),
      openWorkToCheck: openWork,
      guidance: `Confirm that ${repo.decisionKey(id)} is now history and ${successor.key} is in force.${payload.watchTerms || !successor.watchTerms.length ? '' : ` It kept the old watch terms: ${successor.watchTerms.join(', ')}. If the new decision allows any of them, say that work using them will still be flagged until they are removed on its page.`}${openWorkGuidance(openWork, successor.key)}`,
    };
  });
}

export async function logCheck(payload, context) {
  return guarded('log precedent check', payload, context, async ({ actor, site }) => {
    const key = issueFrom(payload);
    if (!key) throw new InputError('Give the work item key the check is about.');
    const decisionId = repo.parseDecisionId(payload.decisionKey);
    if (!decisionId) throw new InputError('Give the decision key the check is about, such as PRC-12.');
    const verdict = { conflict: 'conflicts', conflicts: 'conflicts', complies: 'complies', compliant: 'complies', ok: 'complies' }[String(payload.verdict || '').toLowerCase()];
    if (!verdict) throw new InputError('Verdict must be "conflicts" or "complies".');
    const access = await accessFor(actor);
    await access.check(key);
    const { decision, issue } = await recordCheck({ decisionId, reading: getIssue(key, { asUser: access.asUser }), verdict, source: callerOf(payload), explanation: payload.explanation, actor });
    // The flag goes by words. A conflict it did not see is the best lesson it can get.
    const missed = verdict === 'conflicts' && !signalOf(decision, readText(issue.summary, issue.description)).terms.length;
    return {
      ok: true,
      logged: { workItem: issue.key, decision: decision.key, verdict },
      url: decisionUrl(site, decision.id),
      ...(missed
        ? {
            missedByWatchTerms: true,
            guidance: `No watch term gave this away, so the next work item like it would slip through. After your report, suggest two to four short phrases copied from ${issue.key} that other work going against ${decision.key} would also use, and ask whether to add them. If the user agrees, call add-watch-terms with learnedFrom ${issue.key}.`,
          }
        : {}),
    };
  });
}

// What a model can read next to the plan without losing sight of it.
const OTHERS_MAX = 40;

// Enough judged work to notice a word that keeps turning up in work that is fine.
const JUDGED_MAX = 50;

/** Teaches a decision new watch terms. Each one is tried on work that exists, and refused when it would do more harm than good. */
export async function addWatchTerms(payload, context) {
  return guarded('add watch terms', payload, context, async ({ actor, site }) => {
    const id = repo.parseDecisionId(payload.decisionKey);
    if (!id) throw new InputError('Give the key of the decision, such as PRC-12.');
    const { watchTerms: terms = [] } = normalizeDecision({ watchTerms: payload.watchTerms }, { partial: true });
    if (!terms.length) throw new InputError('Give the words or short phrases to add, separated by commas.');

    const learnedFrom = issueFrom({ issueKey: payload.learnedFrom });
    const [decision, checks, access] = await Promise.all([repo.getDecision(id), repo.checksForDecision(id, 1000), accessFor(actor)]);
    if (!decision) throw new InputError(`No decision ${repo.decisionKey(id)} exists.`);
    if (!ACTIVE_STATUSES.includes(decision.status)) throw new InputError(`${decision.key} is no longer in force, so it does not watch for anything.`);
    if (learnedFrom) await access.check(learnedFrom);

    const followed = standingChecks(checks).filter((check) => ['complies', 'acknowledged'].includes(check.verdict));
    // The answer can name the work a word was tried on, so that is read as the person asking or not at all.
    const [missed, cleared, open] = await Promise.all([
      learnedFrom ? getIssue(learnedFrom, { asUser: access.asUser }) : null,
      access.asUser && followed.length ? getIssues(followed.slice(0, JUDGED_MAX).map((check) => String(check.issueId))) : [],
      access.asUser ? openWorkMentioning({ ...decision, alternatives: [], watchTerms: terms }, { withText: true }) : [],
    ]);
    const tried = tryTerms(decision, terms, { missed, cleared, open });
    const added = tried.filter((t) => !t.refused).map((t) => t.term);
    const refused = tried.filter((t) => t.refused).map((t) => ({ term: t.term, because: t.refused }));
    const why = refused.length ? ' Say which ones were refused and why.' : '';
    if (!added.length) return { ok: true, added, refused, guidance: `Nothing was added.${why} Offer a narrower phrase if there is one.` };

    const taught = await teachDecision(decision, added, actor, missed?.key || null);
    const [openWork] = await Promise.all([openWorkAfter(taught, actor, access), missed ? announce(HUB_CHANNEL, issueChannel(missed.id)) : null]);
    return {
      ok: true,
      decision: decision.key,
      added,
      refused,
      url: decisionUrl(site, id),
      openWorkToCheck: openWork,
      guidance: `Confirm that ${decision.key} now also watches for the added words, and that new work using them will be flagged.${access.asUser ? '' : ' These words could not be tried on existing work, because there is no permission to read it here; say so.'}${why}${openWorkGuidance(openWork, decision.key)}`,
    };
  });
}

export async function listForReview(payload, context) {
  return guarded('list decisions for review', payload, context, async ({ actor, site }) => {
    const [decisions, checks, access] = await Promise.all([repo.listDecisions({ statuses: ACTIVE_STATUSES }), repo.recentChecks(400), accessFor(actor)]);
    const hits = new Map();
    const latest = new Map();
    for (const check of [...checks].reverse()) latest.set(`${check.decisionId}:${check.issueId}`, check);
    const colliding = [...latest.values()].filter((check) => ['flagged', 'conflicts'].includes(check.verdict));
    for (const check of colliding) hits.set(check.decisionId, [...(hits.get(check.decisionId) || []), check]);
    const seen = await canSee(access, colliding.map((check) => check.issueId));
    return {
      ok: true,
      reviewDatePassed: decisions.filter((d) => d.reviewDue).map((d) => ({ ...brief(d, site), reviewBy: d.reviewBy?.slice(0, 10) })),
      underPressure: decisions.filter((d) => hits.has(d.id)).map((d) => ({ ...brief(d, site), collisions: hits.get(d.id).length, collidingWorkItems: hits.get(d.id).filter(seen).map((check) => check.issueKey) })),
      stillProposed: decisions.filter((d) => d.status === 'proposed').map((d) => brief(d, site)),
      guidance: 'A decision that keeps colliding with new work is either unknown to the team or no longer right. Suggest which to re-confirm and which to supersede.',
    };
  });
}
