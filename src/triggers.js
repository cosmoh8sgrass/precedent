import * as repo from './db/repo.js';
import { tidyFlaggedWork } from './backlog.js';
import { ensureSchema } from './db/schema.js';
import { clearStaleFlags, evaluateIssue, persistFlags } from './engine/applicability.js';
import { detectDecision, suggestTitle } from './engine/detect.js';
import { updateMatters } from './engine/events.js';
import { describeTerms } from './engine/watch.js';
import { addComment, doc, getIssue, link, paragraph, panel, strong, text } from './jira.js';
import { syncAll } from './graph/connector.js';
import { adfToText } from './util/text.js';
import { decisionUrl, getSettings, getSite, issueUrl, rememberSite } from './site.js';
import { publishAllStatuses, publishStatus } from './status.js';

const cloudIdFrom = (context) => context?.installContext?.split('/').pop() || context?.cloudId || null;

// One line per background run, with keys and counts only, so `forge logs` shows what happened
// without recording anything people wrote.
const report = (what, facts) => console.log(`${what} ${JSON.stringify(facts)}`);

function flagComment(fresh, site) {
  const lines = fresh.map((item) => {
    const url = decisionUrl(site, item.decision.id);
    return paragraph(
      url ? link(`${item.decision.key}: ${item.decision.title}`, url) : strong(`${item.decision.key}: ${item.decision.title}`),
      text(` — this work item mentions ${describeTerms(item.decision, item.signal).join(', ')}.`)
    );
  });
  return doc(
    panel(
      'warning',
      paragraph(strong('Precedent: this may go against a recorded decision.')),
      ...lines,
      paragraph(text('Open the Precedent panel on this work item to see why the decision was made, then confirm, adjust the work, or ask the Precedent agent to check it.'))
    )
  );
}

/**
 * Runs when a work item is created or edited: checks it against recorded decisions and, when a
 * new potential conflict appears, records the flag and tells the people working on the item.
 * Flags that the edit made untrue are taken away again.
 */
export async function onIssueEvent(event, context) {
  const issueRef = event?.issue?.id || event?.issue?.key;
  if (!issueRef) return;
  const cloudId = cloudIdFrom(context);
  const [settings] = await Promise.all([getSettings(), ensureSchema(), cloudId ? rememberSite({ cloudId }) : null]);

  const created = event.eventType === 'avi:jira:created:issue';
  const changes = event.changelog?.items;

  // Asked before the work item is read, so an edit that cannot change the outcome costs nothing.
  let worthChecking = settings.autoFlag && (created || updateMatters(changes));

  // The event carries no description, so the work item is read once and shared below.
  const issue = worthChecking || (settings.detectDecisions && created) ? await getIssue(issueRef) : null;

  // Asked again now that the creation time is known.
  if (worthChecking && !created) worthChecking = updateMatters(changes, issue.created);

  const evaluation = worthChecking ? await evaluateIssue({ issueIdOrKey: issueRef, cloudId, asUser: false, issue }) : null;

  let captured = false;
  if (settings.detectDecisions && created) {
    captured = await captureCandidate({
      text: issue.description,
      sourceType: 'jira_issue',
      sourceRef: `issue:${issue.id}`,
      issue: { id: issue.id, key: issue.key, fields: { summary: issue.summary } },
      author: event.atlassianId || null,
    });
  }

  if (!evaluation) {
    report('issue-event', { issue: event.issue.key, type: event.eventType, checked: false, captured });
    return;
  }

  const cleared = await clearStaleFlags(evaluation);
  const fresh = await flagAndNotify(evaluation, settings);
  if (cleared.length || fresh.length) await publishStatus([evaluation.issue.id]);
  report('issue-event', {
    issue: evaluation.issue.key,
    type: event.eventType,
    relationships: evaluation.context.source,
    tally: evaluation.tally,
    newFlags: fresh.map((item) => item.decision.key),
    clearedFlags: cleared.map(repo.decisionKey),
    captured,
  });
}

/** Records the new flags on a checked work item and tells the people working on it, once. */
export async function flagAndNotify(evaluation, settings) {
  const fresh = await persistFlags(evaluation, null);
  // A decision made for one epic can still be worth a look elsewhere, so the panel shows it. A
  // comment notifies people, and is kept for work the decision really applies to.
  const applying = fresh.filter((item) => item.anchored);
  if (!applying.length || !settings.autoComment) return fresh;
  try {
    await addComment(evaluation.issue.id, flagComment(applying, await getSite()));
  } catch (error) {
    console.warn('Could not comment on', evaluation.issue.key, error?.message || error);
  }
  return fresh;
}

async function captureCandidate({ text: body, sourceType, sourceRef, issue, author }) {
  const found = detectDecision(body);
  if (!found) return false;
  const site = await getSite();
  return repo.insertCandidate({
    sourceType,
    sourceRef,
    sourceUrl: issue?.key ? issueUrl(site, issue.key) : null,
    issueId: issue?.id || null,
    issueKey: issue?.key || null,
    issueSummary: issue?.fields?.summary || '',
    excerpt: found.excerpt,
    suggestedTitle: suggestTitle(found.excerpt),
    author,
  });
}

/** Runs when someone comments: decisions get made in threads, so that is where we listen. */
export async function onCommentEvent(event, context) {
  if (!event?.comment?.id || !event?.issue?.id) return;
  const cloudId = cloudIdFrom(context);
  const [settings] = await Promise.all([getSettings(), ensureSchema(), cloudId ? rememberSite({ cloudId }) : null]);
  if (!settings.detectDecisions) return;

  // Our own flag comments talk about decisions; never feed them back into the inbox.
  if (event.comment.author?.accountType === 'app') return;
  const body = adfToText(event.comment.body);
  if (/^Precedent:/i.test(body)) return;

  const captured = await captureCandidate({
    text: body,
    sourceType: 'jira_comment',
    sourceRef: `comment:${event.comment.id}`,
    issue: event.issue,
    author: event.comment.author?.accountId || event.atlassianId || null,
  });
  report('comment-event', { issue: event.issue.key, captured });
}

/** Applies the database schema as soon as the app is installed or upgraded. */
export async function onLifecycle(event, context) {
  await ensureSchema();
  const cloudId = cloudIdFrom(context);
  if (cloudId) await rememberSite({ cloudId });
  report('lifecycle', { event: event?.eventType || 'unknown', schema: 'ready' });
}

/**
 * Daily: drop flags on work that was finished without an event reaching us, then bring the copies
 * held in the Teamwork Graph and on work items in step with the source of truth.
 */
export async function dailySweep() {
  await ensureSchema();
  const tidied = await tidyFlaggedWork();
  const [graph, statuses] = await Promise.all([syncAll(), publishAllStatuses()]);
  report('daily-sweep', { ...graph, statuses, tidied });
}

/** Badge on the collapsed work item panel, so a conflict is visible without opening anything. */
export async function issueContextStatus(payload) {
  try {
    const { id, key } = payload?.extension?.issue || {};
    if (!id && !key) return {};
    const [evaluation] = await Promise.all([evaluateIssue({ issueIdOrKey: id || key, issueId: id, cloudId: payload.cloudId, asUser: false }), ensureSchema()]);
    const { conflict, flagged, applies, acknowledged, clear } = evaluation.tally;
    if (conflict) return { status: { type: 'lozenge', value: { label: `${conflict} conflict${conflict > 1 ? 's' : ''}`, type: 'removed' } } };
    if (flagged) return { status: { type: 'lozenge', value: { label: `${flagged} to review`, type: 'moved' } } };
    const total = applies + acknowledged + clear;
    if (total) return { status: { type: 'lozenge', value: { label: `${total} decision${total > 1 ? 's' : ''}`, type: 'default' } } };
    return { status: { type: 'lozenge', value: { label: 'Clear', type: 'success' } } };
  } catch (error) {
    console.warn('Could not compute panel status', error?.message || error);
    return {};
  }
}
