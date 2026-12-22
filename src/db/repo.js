import { sql } from '@forge/sql';
import { kvs } from '@forge/kvs';
import { ensureSchema } from './schema.js';
import { installation } from '../util/installation.js';
import { parseJson } from '../util/text.js';

export const KEY_PREFIX = 'PRC';

export const decisionKey = (id) => `${KEY_PREFIX}-${id}`;

/** Accepts "PRC-12", "prc 12", "12", 12, "PRC-12: Title" or a link to the decision, and returns the numeric id, or null. */
export function parseDecisionId(value) {
  if (value === null || value === undefined) return null;
  const match = String(value).trim().match(/(?:^|\bPRC[\s-]*|\bdecision\/)(\d+)\b/i);
  return match ? Number(match[1]) : null;
}

const now = () => new Date().toISOString();

// The highest decision number ever handed out. The table alone cannot say: once the newest
// decision is deleted its number looks free, and old links and comments would then point at
// whatever is recorded next.
const NUMBER_MARK_KEY = 'decisions:highest-number';

const numberMark = async () => Number(await kvs.get(NUMBER_MARK_KEY)) || 0;

async function raiseNumberMark(number, mark = null) {
  if (number > (mark ?? (await numberMark()))) await kvs.set(NUMBER_MARK_KEY, number);
}

async function run(text, params) {
  const statement = sql.prepare(text);
  const result = await (params.length ? statement.bindParams(...params) : statement).execute();
  return result.rows;
}

// The sites whose database has ever answered this copy of the app.
const answered = new Set();

/**
 * Every query is a network round trip, so none waits for the schema check to answer first: the
 * tables are there on all but the very first request. When they are not, the query fails, the
 * migrations are applied and it is asked again. Another copy may have applied them in between, so
 * a copy that has had no answer yet asks again either way.
 */
async function query(text, params = []) {
  try {
    const rows = await run(text, params);
    answered.add(installation());
    return rows;
  } catch (error) {
    if ((await ensureSchema()) || !answered.has(installation())) return run(text, params);
    throw error;
  }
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

function withAnchors(rows, anchorRows) {
  const byDecision = new Map();
  for (const row of anchorRows) {
    const list = byDecision.get(row.decision_id) || [];
    list.push(toAnchor(row));
    byDecision.set(row.decision_id, list);
  }
  return rows.map((row) => ({ ...toDecision(row), anchors: byDecision.get(row.id) || [] }));
}

// ---- decisions -------------------------------------------------------------------------------

const DECISION_COLUMNS =
  'id, title, statement, rationale, alternatives, consequences, status, watch_terms, tags, deciders, decided_at, ' +
  'review_by, source_type, source_ref, source_url, created_by, created_at, updated_at, seq, is_sample';

/** The table row for a new decision. What was just written does not have to be read back. */
function rowFor(id, input, timestamp) {
  return {
    id,
    title: input.title,
    statement: input.statement,
    rationale: input.rationale || null,
    alternatives: JSON.stringify(input.alternatives || []),
    consequences: input.consequences || null,
    status: input.status || 'accepted',
    watch_terms: JSON.stringify(input.watchTerms || []),
    tags: JSON.stringify(input.tags || []),
    deciders: JSON.stringify(input.deciders || []),
    decided_at: input.decidedAt || timestamp,
    review_by: input.reviewBy || null,
    source_type: input.sourceType || 'manual',
    source_ref: input.sourceRef || null,
    source_url: input.sourceUrl || null,
    created_by: input.createdBy || null,
    created_at: timestamp,
    updated_at: timestamp,
    seq: 1,
    is_sample: input.isSample ? 1 : 0,
  };
}

const cleanAnchors = (anchors) => {
  const byPlace = new Map();
  for (const anchor of anchors || []) {
    if (!anchor?.kind) continue;
    const ref = String(anchor.ref ?? (anchor.kind === 'global' ? '*' : '')).trim();
    const place = `${anchor.kind}:${ref}`;
    if (!ref || byPlace.has(place)) continue;
    byPlace.set(place, { kind: anchor.kind, ref, label: anchor.label ? String(anchor.label).slice(0, 255) : null });
  }
  return [...byPlace.values()];
};

async function insertAnchors(pairs) {
  if (!pairs.length) return;
  await query(
    `INSERT INTO anchors (decision_id, kind, ref, label) VALUES ${pairs.map(() => '(?, ?, ?, ?)').join(', ')}`,
    pairs.flatMap(({ decisionId, kind, ref, label }) => [decisionId, kind, ref, label])
  );
}

/**
 * Stores several new decisions in the order given, numbered one after another. `created` is what
 * the activity log says about each of them.
 */
export async function insertDecisions(inputs, created = (decision) => ({ source: decision.sourceType })) {
  if (!inputs.length) return [];
  const timestamp = now();
  let mark = 0;
  // The id is the number people see and quote (PRC-12), so it is handed out here, one after
  // another, and never twice. The database's own counter jumps by tens of thousands between its
  // servers.
  let rows = null;
  for (let attempt = 0; attempt < 6 && !rows; attempt += 1) {
    const [[{ highest }], known] = await Promise.all([query('SELECT COALESCE(MAX(id), 0) AS highest FROM decisions'), numberMark()]);
    mark = known;
    const first = Math.max(Number(highest), mark) + 1;
    const wanted = inputs.map((input, index) => rowFor(first + index, input, timestamp));
    const stored = await query(
      `INSERT IGNORE INTO decisions (${DECISION_COLUMNS}) VALUES ${wanted.map((row) => `(${placeholders(Object.keys(row))})`).join(', ')}`,
      wanted.flatMap((row) => Object.values(row))
    );
    if (stored.affectedRows === wanted.length) rows = wanted;
    // Someone else recorded a decision at the same moment and took one of the numbers. What did
    // get stored is taken back and the whole batch is numbered again.
    else if (stored.affectedRows) await query(`DELETE FROM decisions WHERE created_at = ? AND id IN (${placeholders(wanted)})`, [timestamp, ...wanted.map((row) => row.id)]);
  }
  if (!rows) throw new Error('Could not allocate a decision number');

  const anchors = rows.flatMap((row, index) => cleanAnchors(inputs[index].anchors).map((anchor) => ({ ...anchor, decisionId: row.id })));
  const decisions = rows.map((row) => ({
    ...toDecision(row),
    anchors: anchors.filter((a) => a.decisionId === row.id).map((a) => ({ ...a, label: a.label || a.ref })),
  }));
  await Promise.all([
    raiseNumberMark(rows.at(-1).id, mark),
    insertAnchors(anchors),
    logEvents(decisions.map((d) => ({ decisionId: d.id, type: 'created', actor: d.createdBy, detail: created(d) }))),
  ]);
  return decisions;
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
  await Promise.all([
    query(`UPDATE decisions SET ${sets.join(', ')} WHERE id = ?`, params),
    patch.anchors !== undefined ? replaceAnchors(id, patch.anchors) : null,
  ]);
  return getDecision(id);
}

export const getDecision = async (id) => (await getDecisions([id]))[0] || null;

export async function getDecisions(ids) {
  if (!ids.length) return [];
  const list = placeholders(ids);
  return withAnchors(
    ...(await Promise.all([query(`SELECT * FROM decisions WHERE id IN (${list})`, ids), query(`SELECT * FROM anchors WHERE decision_id IN (${list}) ORDER BY id`, ids)]))
  );
}

export async function listDecisions({ statuses } = {}) {
  // Both at once: the anchors do not have to wait for the ids of their decisions.
  if (!statuses?.length) {
    return withAnchors(...(await Promise.all([query('SELECT * FROM decisions ORDER BY decided_at DESC, id DESC'), query('SELECT * FROM anchors ORDER BY id')])));
  }
  const list = placeholders(statuses);
  return withAnchors(
    ...(await Promise.all([
      query(`SELECT * FROM decisions WHERE status IN (${list}) ORDER BY decided_at DESC, id DESC`, statuses),
      query(`SELECT * FROM anchors WHERE decision_id IN (SELECT id FROM decisions WHERE status IN (${list})) ORDER BY id`, statuses),
    ]))
  );
}

/** What replaced what, for drawing how a decision changed over time. Holds only decisions that were part of a change. */
export async function replacements() {
  const rows = await query(
    `SELECT id, title, status, decided_at, superseded_by FROM decisions
     WHERE superseded_by IS NOT NULL OR id IN (SELECT superseded_by FROM decisions WHERE superseded_by IS NOT NULL)`
  );
  return rows.map((row) => ({ id: row.id, key: decisionKey(row.id), title: row.title, status: row.status, decidedAt: row.decided_at || null, supersededBy: row.superseded_by || null }));
}

export async function deleteDecisions(ids) {
  if (!ids.length) return;
  // Also covers decisions recorded before numbers were tracked, and a mark that was never written.
  await raiseNumberMark(Math.max(...ids.map(Number)));
  const list = placeholders(ids);
  await Promise.all([
    query(`DELETE FROM anchors WHERE decision_id IN (${list})`, ids),
    query(`DELETE FROM checks WHERE decision_id IN (${list})`, ids),
    query(`DELETE FROM events WHERE decision_id IN (${list})`, ids),
    query(`UPDATE candidates SET decision_id = NULL, status = ? WHERE decision_id IN (${list})`, ['new', ...ids]),
    query(`UPDATE decisions SET superseded_by = NULL, status = ? WHERE superseded_by IN (${list})`, ['accepted', ...ids]),
  ]);
  await query(`DELETE FROM decisions WHERE id IN (${list})`, ids);
}

export const deleteDecision = (id) => deleteDecisions([id]);

// ---- anchors ---------------------------------------------------------------------------------

async function replaceAnchors(decisionId, anchors) {
  await query('DELETE FROM anchors WHERE decision_id = ?', [decisionId]);
  await insertAnchors(cleanAnchors(anchors).map((anchor) => ({ ...anchor, decisionId })));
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

const flagKey = (decisionId, issueId) => `flag:${decisionId}:${issueId}`;

/**
 * Records automatic flags, each unless its decision was already flagged on that work item.
 * Returns how many were new. The unique key makes the database the judge, so two runs that see
 * the same edit cannot both count it. Later entries in the list count as the more recent ones.
 */
export async function insertFlags(checks) {
  if (!checks.length) return 0;
  const start = Date.now();
  const rows = await query(
    `INSERT IGNORE INTO checks
      (decision_id, issue_id, issue_key, issue_summary, verdict, source, explanation, matched_terms, actor, created_at, dedupe_key)
     VALUES ${checks.map(() => "(?, ?, ?, ?, 'flagged', 'rule', ?, ?, ?, ?, ?)").join(', ')}`,
    checks.flatMap((check, index) => [
      check.decisionId,
      String(check.issueId),
      check.issueKey,
      check.issueSummary ? String(check.issueSummary).slice(0, 512) : null,
      check.explanation || null,
      JSON.stringify(check.matchedTerms || []),
      check.actor || null,
      new Date(start + index).toISOString(),
      flagKey(check.decisionId, check.issueId),
    ])
  );
  return rows.affectedRows;
}

/** One flag. True only for the run that actually recorded it, so one flag means one notification. */
export const insertFlagOnce = async (check) => (await insertFlags([check])) === 1;

/** Removes the automatic flags of these decisions on these work items, and nothing anyone decided. */
export async function deleteFlags(pairs) {
  if (!pairs.length) return;
  const keys = pairs.map((pair) => flagKey(pair.decisionId, pair.issueId));
  await query(`DELETE FROM checks WHERE verdict = 'flagged' AND dedupe_key IN (${placeholders(keys)})`, keys);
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

/** Every check on the given work items, newest first, with the key and status of the decision it is about. */
export async function checksForIssues(issueIds) {
  if (!issueIds.length) return [];
  const rows = await query(
    `SELECT c.*, d.status AS decision_status FROM checks c JOIN decisions d ON d.id = c.decision_id
     WHERE c.issue_id IN (${placeholders(issueIds)}) ORDER BY c.created_at DESC, c.id DESC`,
    issueIds.map(String)
  );
  return rows.map((row) => ({ ...toCheck(row), decision: { id: row.decision_id, key: decisionKey(row.decision_id), status: row.decision_status } }));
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
 * Queues suggestions, skipping every source that was captured before. Returns how many were new.
 * The unique key on the source makes the database the judge, so two events about the same comment
 * cannot both queue it.
 */
export async function insertCandidates(candidates) {
  if (!candidates.length) return 0;
  const rows = await query(
    `INSERT IGNORE INTO candidates (source_type, source_ref, source_url, issue_id, issue_key, issue_summary, excerpt, suggested_title, author, status, created_at)
     VALUES ${candidates.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)").join(', ')}`,
    candidates.flatMap((candidate) => [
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
    ])
  );
  return rows.affectedRows;
}

export const insertCandidate = async (candidate) => (await insertCandidates([candidate])) === 1;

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

export const logEvent = (decisionId, type, actor, detail) => logEvents([{ decisionId, type, actor, detail }]);

export async function logEvents(events) {
  if (!events.length) return;
  const timestamp = now();
  await query(
    `INSERT INTO events (decision_id, type, actor, detail, created_at) VALUES ${events.map(() => '(?, ?, ?, ?, ?)').join(', ')}`,
    events.flatMap(({ decisionId, type, actor, detail }) => [decisionId, type, actor || null, detail ? JSON.stringify(detail) : null, timestamp])
  );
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

export async function inboxCount() {
  const [row] = await query("SELECT COUNT(*) AS total FROM candidates WHERE status = 'new'");
  return Number(row?.total || 0);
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

/**
 * Remembers that an agent asked before it started, and which decisions the plan ran into. The plan
 * itself is not kept: it can say more than the people who read these numbers should see.
 */
export const logPlanCheck = (caller, stoppedBy) => query('INSERT INTO plan_checks (caller, stopped_by, created_at) VALUES (?, ?, ?)', [caller, stoppedBy.length ? stoppedBy.join(',') : null, now()]);

/** How often agents asked before starting, and how often a decision stood in the way. */
export async function planCheckTotals() {
  const [row] = await query('SELECT COUNT(*) AS total, COUNT(stopped_by) AS stopped FROM plan_checks');
  return { total: Number(row?.total) || 0, stopped: Number(row?.stopped) || 0 };
}
