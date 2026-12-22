import { sql } from '@forge/sql';
import { kvs } from '@forge/kvs';
import { ensureSchema } from './schema.js';
import { parseJson } from '../util/text.js';

export const ACTIVE_STATUSES = ['accepted', 'proposed'];
export const KEY_PREFIX = 'PRC';

export const decisionKey = (id) => `${KEY_PREFIX}-${id}`;

/** Accepts "PRC-12", "prc 12", "12" or 12 and returns the numeric id, or null. */
export function parseDecisionId(value) {
  if (value === null || value === undefined) return null;
  const match = String(value).trim().match(/(\d+)\s*$/);
  return match ? Number(match[1]) : null;
}

const now = () => new Date().toISOString();

// The highest decision number ever handed out. The table alone cannot say: once the newest
// decision is deleted its number looks free, and old links and comments would then point at
// whatever is recorded next.
const NUMBER_MARK_KEY = 'decisions:highest-number';

const numberMark = async () => Number(await kvs.get(NUMBER_MARK_KEY)) || 0;

async function raiseNumberMark(number) {
  if (number > (await numberMark())) await kvs.set(NUMBER_MARK_KEY, number);
}

async function query(text, params = []) {
  await ensureSchema();
  const statement = sql.prepare(text);
  const result = await (params.length ? statement.bindParams(...params) : statement).execute();
  return result.rows;
}

const placeholders = (items) => items.map(() => '?').join(', ');

function toDecision(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: decisionKey(row.id),
    title: row.title,
    statement: row.statement,
    rationale: row.rationale || '',
    alternatives: parseJson(row.alternatives, []),
    consequences: row.consequences || '',
    status: row.status,
    watchTerms: parseJson(row.watch_terms, []),
    tags: parseJson(row.tags, []),
    deciders: parseJson(row.deciders, []),
    decidedAt: row.decided_at || null,
    reviewBy: row.review_by || null,
    sourceType: row.source_type,
    sourceRef: row.source_ref || null,
    sourceUrl: row.source_url || null,
    supersededBy: row.superseded_by || null,
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    seq: row.seq,
    isSample: Boolean(row.is_sample),
    reviewDue: Boolean(row.review_by && row.status === 'accepted' && row.review_by < now()),
  };
}

const toAnchor = (row) => ({ id: row.id, decisionId: row.decision_id, kind: row.kind, ref: row.ref, label: row.label || row.ref });

const toCheck = (row) => ({
  id: row.id,
  decisionId: row.decision_id,
  issueId: row.issue_id,
  issueKey: row.issue_key,
  issueSummary: row.issue_summary || '',
  verdict: row.verdict,
  source: row.source,
  explanation: row.explanation || '',
  matchedTerms: parseJson(row.matched_terms, []),
  actor: row.actor || null,
  createdAt: row.created_at,
});

async function attachAnchors(decisions) {
  if (!decisions.length) return decisions;
  const ids = decisions.map((d) => d.id);
  const rows = await query(`SELECT * FROM anchors WHERE decision_id IN (${placeholders(ids)}) ORDER BY id`, ids);
  const byDecision = new Map();
  for (const row of rows) {
    const list = byDecision.get(row.decision_id) || [];
    list.push(toAnchor(row));
    byDecision.set(row.decision_id, list);
  }
  for (const d of decisions) d.anchors = byDecision.get(d.id) || [];
  return decisions;
}

// ---- decisions -------------------------------------------------------------------------------

export async function insertDecision(input) {
  const timestamp = now();
  const values = [
    input.title,
    input.statement,
    input.rationale || null,
    JSON.stringify(input.alternatives || []),
    input.consequences || null,
    input.status || 'accepted',
    JSON.stringify(input.watchTerms || []),
    JSON.stringify(input.tags || []),
    JSON.stringify(input.deciders || []),
    input.decidedAt || timestamp,
    input.reviewBy || null,
    input.sourceType || 'manual',
    input.sourceRef || null,
    input.sourceUrl || null,
    input.createdBy || null,
    timestamp,
    timestamp,
    input.isSample ? 1 : 0,
  ];

  // The id is the number people see and quote (PRC-12), so it is handed out here, one after
  // another, and never twice. The database's own counter jumps by tens of thousands between its
  // servers.
  let id = null;
  for (let attempt = 0; attempt < 6 && id === null; attempt += 1) {
    const [[{ highest }], mark] = await Promise.all([query('SELECT COALESCE(MAX(id), 0) AS highest FROM decisions'), numberMark()]);
    const next = Math.max(Number(highest), mark) + 1;
    const rows = await query(
      `INSERT IGNORE INTO decisions
        (id, title, statement, rationale, alternatives, consequences, status, watch_terms, tags, deciders, decided_at,
         review_by, source_type, source_ref, source_url, created_by, created_at, updated_at, seq, is_sample)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [next, ...values]
    );
    // Nothing inserted means someone else recorded a decision at the same moment and took the number.
    if (rows.affectedRows === 1) id = next;
  }
  if (id === null) throw new Error('Could not allocate a decision number');
  await raiseNumberMark(id);

  await replaceAnchors(id, input.anchors || []);
  return getDecision(id);
}

const COLUMN_BY_FIELD = {
  title: 'title',
  statement: 'statement',
  rationale: 'rationale',
  consequences: 'consequences',
  status: 'status',
  decidedAt: 'decided_at',
  reviewBy: 'review_by',
  supersededBy: 'superseded_by',
};
const JSON_COLUMN_BY_FIELD = { alternatives: 'alternatives', watchTerms: 'watch_terms', tags: 'tags', deciders: 'deciders' };

export async function updateDecision(id, patch) {
  const sets = [];
  const params = [];
  for (const [field, column] of Object.entries(COLUMN_BY_FIELD)) {
    if (patch[field] !== undefined) {
      sets.push(`${column} = ?`);
      params.push(patch[field] === '' ? null : patch[field]);
    }
  }
  for (const [field, column] of Object.entries(JSON_COLUMN_BY_FIELD)) {
    if (patch[field] !== undefined) {
      sets.push(`${column} = ?`);
      params.push(JSON.stringify(patch[field] || []));
    }
  }
  // seq is the update sequence number the Teamwork Graph uses for last-write-wins.
  sets.push('updated_at = ?', 'seq = seq + 1');
  params.push(now(), id);
  await query(`UPDATE decisions SET ${sets.join(', ')} WHERE id = ?`, params);
  if (patch.anchors !== undefined) await replaceAnchors(id, patch.anchors);
  return getDecision(id);
}

export async function getDecision(id) {
  const rows = await query('SELECT * FROM decisions WHERE id = ?', [id]);
  if (!rows.length) return null;
  const [decision] = await attachAnchors([toDecision(rows[0])]);
  return decision;
}

export async function getDecisions(ids) {
  if (!ids.length) return [];
  const rows = await query(`SELECT * FROM decisions WHERE id IN (${placeholders(ids)})`, ids);
  return attachAnchors(rows.map(toDecision));
}

export async function listDecisions({ statuses } = {}) {
  const rows = statuses?.length
    ? await query(`SELECT * FROM decisions WHERE status IN (${placeholders(statuses)}) ORDER BY decided_at DESC, id DESC`, statuses)
    : await query('SELECT * FROM decisions ORDER BY decided_at DESC, id DESC');
  return attachAnchors(rows.map(toDecision));
}

export async function deleteDecisions(ids) {
  if (!ids.length) return;
  // Also covers decisions recorded before numbers were tracked, and a mark that was never written.
  await raiseNumberMark(Math.max(...ids.map(Number)));
  const list = placeholders(ids);
  await query(`DELETE FROM anchors WHERE decision_id IN (${list})`, ids);
  await query(`DELETE FROM checks WHERE decision_id IN (${list})`, ids);
  await query(`DELETE FROM events WHERE decision_id IN (${list})`, ids);
  await query(`UPDATE candidates SET decision_id = NULL, status = ? WHERE decision_id IN (${list})`, ['new', ...ids]);
  await query(`UPDATE decisions SET superseded_by = NULL, status = ? WHERE superseded_by IN (${list})`, ['accepted', ...ids]);
  await query(`DELETE FROM decisions WHERE id IN (${list})`, ids);
}

export const deleteDecision = (id) => deleteDecisions([id]);

export async function predecessorsOf(id) {
  const rows = await query('SELECT * FROM decisions WHERE superseded_by = ? ORDER BY id', [id]);
  return rows.map(toDecision);
}

// ---- anchors ---------------------------------------------------------------------------------

export async function replaceAnchors(decisionId, anchors) {
  await query('DELETE FROM anchors WHERE decision_id = ?', [decisionId]);
  const seen = new Set();
  for (const anchor of anchors) {
    if (!anchor?.kind) continue;
    const ref = String(anchor.ref ?? (anchor.kind === 'global' ? '*' : '')).trim();
    const dedupe = `${anchor.kind}:${ref}`;
    if (!ref || seen.has(dedupe)) continue;
    seen.add(dedupe);
    await query('INSERT INTO anchors (decision_id, kind, ref, label) VALUES (?, ?, ?, ?)', [
      decisionId,
      anchor.kind,
      ref,
      anchor.label ? String(anchor.label).slice(0, 255) : null,
    ]);
  }
}

/** Finds anchors matching any of the given [{ kind, ref }] pairs. */
export async function findAnchors(pairs) {
  if (!pairs.length) return [];
  const clauses = pairs.map(() => '(kind = ? AND ref = ?)').join(' OR ');
  const params = pairs.flatMap((p) => [p.kind, String(p.ref)]);
  const rows = await query(`SELECT * FROM anchors WHERE ${clauses}`, params);
  return rows.map(toAnchor);
}

// ---- checks ----------------------------------------------------------------------------------

export async function insertCheck(check) {
  const rows = await query(
    `INSERT INTO checks (decision_id, issue_id, issue_key, issue_summary, verdict, source, explanation, matched_terms, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      check.decisionId,
      String(check.issueId),
      check.issueKey,
      check.issueSummary ? String(check.issueSummary).slice(0, 512) : null,
      check.verdict,
      check.source,
      check.explanation || null,
      JSON.stringify(check.matchedTerms || []),
      check.actor || null,
      now(),
    ]
  );
  return rows.insertId;
}

/**
 * Records an automatic flag unless this decision was already flagged on this work item.
 * Returns true only for the run that actually inserted it, so one flag means one notification.
 */
export async function insertFlagOnce(check) {
  const rows = await query(
    `INSERT IGNORE INTO checks
      (decision_id, issue_id, issue_key, issue_summary, verdict, source, explanation, matched_terms, actor, created_at, dedupe_key)
     VALUES (?, ?, ?, ?, 'flagged', 'rule', ?, ?, ?, ?, ?)`,
    [
      check.decisionId,
      String(check.issueId),
      check.issueKey,
      check.issueSummary ? String(check.issueSummary).slice(0, 512) : null,
      check.explanation || null,
      JSON.stringify(check.matchedTerms || []),
      check.actor || null,
      now(),
      `flag:${check.decisionId}:${check.issueId}`,
    ]
  );
  return rows.affectedRows === 1;
}

/** Removes the automatic flag of one decision on one work item, and nothing anyone decided. */
export async function deleteFlag(decisionId, issueId) {
  await query("DELETE FROM checks WHERE dedupe_key = ? AND verdict = 'flagged'", [`flag:${decisionId}:${issueId}`]);
}

/**
 * Latest check per decision for one issue: { [decisionId]: check }.
 * Ordered by time, not id: the database hands out ids in blocks per server, so a newer row can
 * carry a lower id than an older one.
 */
export async function latestChecksForIssue(issueId) {
  const rows = await query('SELECT * FROM checks WHERE issue_id = ? ORDER BY created_at ASC, id ASC', [String(issueId)]);
  const latest = {};
  for (const row of rows) latest[row.decision_id] = toCheck(row);
  return latest;
}

export async function checksForDecision(decisionId, limit = 50) {
  const rows = await query(`SELECT * FROM checks WHERE decision_id = ? ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)}`, [decisionId]);
  return rows.map(toCheck);
}

export async function checksForIssues(issueIds) {
  if (!issueIds.length) return [];
  const rows = await query(`SELECT * FROM checks WHERE issue_id IN (${placeholders(issueIds)}) ORDER BY created_at DESC, id DESC`, issueIds.map(String));
  return rows.map(toCheck);
}

/** Changes whenever something is logged on, or cleared from, a work item. */
export async function checkStamp(issueId) {
  const [row] = await query('SELECT COUNT(*) AS n, MAX(id) AS latest FROM checks WHERE issue_id = ?', [String(issueId)]);
  return `${row?.n || 0}:${row?.latest || 0}`;
}

/** Work items ever checked, against the given decisions or against any. */
export async function checkedIssueIds(decisionIds = null) {
  if (decisionIds && !decisionIds.length) return [];
  const rows = decisionIds
    ? await query(`SELECT DISTINCT issue_id FROM checks WHERE decision_id IN (${placeholders(decisionIds)})`, decisionIds)
    : await query('SELECT DISTINCT issue_id FROM checks');
  return rows.map((row) => String(row.issue_id));
}

export async function recentChecks(limit = 200) {
  const rows = await query(`SELECT * FROM checks ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)}`);
  return rows.map(toCheck);
}

// ---- candidates ------------------------------------------------------------------------------

const toCandidate = (row) => ({
  id: row.id,
  sourceType: row.source_type,
  sourceRef: row.source_ref,
  sourceUrl: row.source_url || null,
  issueId: row.issue_id || null,
  issueKey: row.issue_key || null,
  issueSummary: row.issue_summary || '',
  excerpt: row.excerpt,
  suggestedTitle: row.suggested_title || '',
  author: row.author || null,
  status: row.status,
  decisionId: row.decision_id || null,
  createdAt: row.created_at,
});

/**
 * Returns false when this source was already captured. The unique key on the source makes the
 * database the judge, so two events about the same comment cannot both queue it.
 */
export async function insertCandidate(candidate) {
  const rows = await query(
    `INSERT IGNORE INTO candidates (source_type, source_ref, source_url, issue_id, issue_key, issue_summary, excerpt, suggested_title, author, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
    [
      candidate.sourceType,
      String(candidate.sourceRef),
      candidate.sourceUrl || null,
      candidate.issueId ? String(candidate.issueId) : null,
      candidate.issueKey || null,
      candidate.issueSummary ? String(candidate.issueSummary).slice(0, 512) : null,
      candidate.excerpt,
      candidate.suggestedTitle ? String(candidate.suggestedTitle).slice(0, 255) : null,
      candidate.author || null,
      candidate.createdAt ? new Date(candidate.createdAt).toISOString() : now(),
    ]
  );
  return rows.affectedRows === 1;
}

export async function listCandidates(status = 'new') {
  const rows = await query('SELECT * FROM candidates WHERE status = ? ORDER BY created_at DESC, id DESC', [status]);
  return rows.map(toCandidate);
}

export async function getCandidate(id) {
  const rows = await query('SELECT * FROM candidates WHERE id = ?', [id]);
  return rows.length ? toCandidate(rows[0]) : null;
}

export async function candidatesForIssue(issueId) {
  const rows = await query("SELECT * FROM candidates WHERE issue_id = ? AND status = 'new' ORDER BY created_at DESC, id DESC", [String(issueId)]);
  return rows.map(toCandidate);
}

export async function resolveCandidate(id, status, decisionId = null) {
  await query('UPDATE candidates SET status = ?, decision_id = ? WHERE id = ?', [status, decisionId, id]);
}

// ---- events ----------------------------------------------------------------------------------

export async function logEvent(decisionId, type, actor, detail) {
  await query('INSERT INTO events (decision_id, type, actor, detail, created_at) VALUES (?, ?, ?, ?, ?)', [
    decisionId,
    type,
    actor || null,
    detail ? JSON.stringify(detail) : null,
    now(),
  ]);
}

export async function eventsForDecision(decisionId, limit = 40) {
  const rows = await query(`SELECT * FROM events WHERE decision_id = ? ORDER BY created_at DESC, id DESC LIMIT ${Number(limit)}`, [decisionId]);
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    actor: row.actor || null,
    detail: parseJson(row.detail, null),
    createdAt: row.created_at,
  }));
}

// ---- aggregates ------------------------------------------------------------------------------

export async function counts() {
  const [byStatus, candidates, checks] = await Promise.all([
    query('SELECT status, COUNT(*) AS total FROM decisions GROUP BY status'),
    query("SELECT COUNT(*) AS total FROM candidates WHERE status = 'new'"),
    query('SELECT verdict, COUNT(*) AS total FROM checks GROUP BY verdict'),
  ]);
  const toMap = (rows, field) => Object.fromEntries(rows.map((r) => [r[field], Number(r.total)]));
  return {
    decisions: toMap(byStatus, 'status'),
    inbox: Number(candidates[0]?.total || 0),
    checks: toMap(checks, 'verdict'),
  };
}

export async function deleteSampleData() {
  const ids = (await query('SELECT id FROM decisions WHERE is_sample = 1')).map((row) => row.id);
  const issueIds = await checkedIssueIds(ids);
  await deleteDecisions(ids);
  return { ids, issueIds };
}

export async function deleteCandidatesForIssues(issueIds) {
  const ids = issueIds.map(String).filter(Boolean);
  if (!ids.length) return;
  await query(`DELETE FROM candidates WHERE issue_id IN (${placeholders(ids)})`, ids);
}
