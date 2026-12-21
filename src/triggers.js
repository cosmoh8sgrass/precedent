import * as repo from './db/repo.js';
import { ensureSchema } from './db/schema.js';
import { evaluateIssue, persistFlags } from './engine/applicability.js';
import { detectDecision, suggestTitle } from './engine/detect.js';
import { addComment, doc, getIssue, link, paragraph, panel, strong, text } from './jira.js';
import { syncAll } from './graph/connector.js';
import { adfToText } from './util/text.js';
import { decisionUrl, getSettings, getSite, issueUrl, rememberSite } from './site.js';

const NEWBORN_MS = 15000;

const cloudIdFrom = (context) => context?.installContext?.split('/').pop() || context?.cloudId || null;

// One line per background run, with keys and counts only, so `forge logs` shows what happened
// without recording anything people wrote.
const report = (what, facts) => console.log(`${what} ${JSON.stringify(facts)}`);

function flagComment(fresh, site) {
  const lines = fresh.map((item) => {
    const url = decisionUrl(site, item.decision.id);
    return paragraph(
      url ? link(`${item.decision.key}: ${item.decision.title}`, url) : strong(`${item.decision.key}: ${item.decision.title}`),
      text(` — this work item mentions ${item.signal.map((t) => `"${t}"`).join(', ')}.`)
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
 */
export async function onIssueEvent(event, context) {
  const issueRef = event?.issue?.id || event?.issue?.key;
  if (!issueRef) return;
  await ensureSchema();
  const settings = await getSettings();
  const cloudId = cloudIdFrom(context);
  if (cloudId) await rememberSite({ cloudId });

  const created = event.eventType === 'avi:jira:created:issue';

  // Skip edits that cannot change the outcome (status moves, assignee changes and so on).
  let worthChecking = settings.autoFlag;
  if (worthChecking && event.eventType === 'avi:jira:updated:issue') {
    const relevant = ['summary', 'description', 'labels', 'Component', 'components', 'Parent', 'IssueParentAssociation', 'Link', 'Epic Link'];
    const changed = (event.changelog?.items || []).map((item) => item.field);
    if (changed.length && !changed.some((field) => relevant.includes(field))) worthChecking = false;
  }

  // The event carries no description, so the work item is read once and shared below.
  const issue = worthChecking || (settings.detectDecisions && created) ? await getIssue(issueRef) : null;

  // Jira follows every "created" with an "updated" a few milliseconds later. The created run
  // already checks the item; letting both run would split one warning into two comments.
  if (worthChecking && !created && issue.created && Date.now() - Date.parse(issue.created) < NEWBORN_MS) worthChecking = false;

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

  const fresh = await flagAndNotify(evaluation, settings);
  report('issue-event', {
    issue: evaluation.issue.key,
    type: event.eventType,
    relationships: evaluation.context.source,
    tally: evaluation.tally,
    newFlags: fresh.map((item) => item.decision.key),
    captured,
  });
}

/** Records the new flags on a checked work item and tells the people working on it, once. */
export async function flagAndNotify(evaluation, settings) {
  const fresh = await persistFlags(evaluation, null);
  if (!fresh.length || !settings.autoComment) return fresh;
  try {
    await addComment(evaluation.issue.id, flagComment(fresh, await getSite()));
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
  await ensureSchema();
  const settings = await getSettings();
  if (!settings.detectDecisions) return;
  const cloudId = cloudIdFrom(context);
  if (cloudId) await rememberSite({ cloudId });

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

/** Daily: keep the Teamwork Graph copy of every decision in step with the source of truth. */
export async function dailySweep() {
  await ensureSchema();
  report('daily-sweep', await syncAll());
}

/** Badge on the collapsed work item panel, so a conflict is visible without opening anything. */
export async function issueContextStatus(payload) {
  try {
    await ensureSchema();
    const issueRef = payload?.extension?.issue?.id || payload?.extension?.issue?.key;
    if (!issueRef) return {};
    const evaluation = await evaluateIssue({ issueIdOrKey: issueRef, cloudId: payload.cloudId, asUser: false });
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
