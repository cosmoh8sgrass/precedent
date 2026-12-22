// Stand-in for @forge/bridge, used only by `npm run dev` (see vite.config.js). It answers the
// resolver calls with fixture data shaped like the real backend so screens can be designed
// outside Jira. It is never part of the production bundle.

import { setGlobalTheme } from '@atlaskit/tokens';

const day = 86400000;
const iso = (offsetDays) => new Date(Date.now() - offsetDays * day).toISOString();
const ME = 'user-1';
const everyone = { kind: 'global', ref: '*', label: 'Everyone' };
const epic = { kind: 'issue', ref: '10100', label: 'TD-41' };
const space = { kind: 'project', ref: '10001', label: 'Tally Dev (TD)' };

let nextId = 8;
const decisions = [
  { id: 1, title: 'One relational database is the system of record for every service', statement: 'Every service keeps its primary data in the shared relational database. Other stores may be used as caches or search indexes, never as a system of record.', rationale: 'Two outages last year came from a datastore only one engineer could operate. One database means one backup story, one on-call runbook and transactional guarantees for anything touching money.', alternatives: [{ option: 'Document database', reason: 'flexible schema was not worth a second operational surface' }, { option: 'Managed key-value store', reason: 'ties core data to one cloud vendor' }], consequences: 'A workload that outgrows the relational database needs a written exception that supersedes this decision.', status: 'accepted', watchTerms: ['nosql', 'document store', 'document database', 'key-value store', 'graph database', 'new database', 'second datastore'], tags: ['architecture', 'data'], anchors: [everyone], decidedAt: iso(210), reviewBy: iso(-155) },
  { id: 2, title: 'Personal data of EU customers stays in EU regions', statement: 'Personal data of EU residents is stored and processed only in EU regions. It is not copied, streamed or backed up to any other region, including for analytics.', rationale: 'Legal reviewed our transfer mechanisms and concluded that keeping the data in region is cheaper and safer than maintaining transfer assessments for each vendor.', alternatives: [{ option: 'Standard contractual clauses per vendor', reason: 'too much ongoing legal review' }], consequences: 'Analytics on EU customers runs on pseudonymised data or inside the EU warehouse.', status: 'accepted', watchTerms: ['us-east', 'us-west', 'us-hosted', 'us region', 'cross-region', 'outside the eu'], tags: ['legal', 'privacy'], anchors: [everyone], decidedAt: iso(150), reviewBy: iso(-215) },
  { id: 3, title: 'Checkout v2 is a single page, with no step-by-step wizard', statement: 'Checkout v2 fits on one page. We do not split it into steps, tabs or a wizard.', rationale: 'In the spring experiment every extra step cost us customers. The single page converted best on mobile, which is most of our traffic.', alternatives: [{ option: 'Three-step wizard', reason: 'lost the experiment' }], consequences: '', status: 'accepted', watchTerms: ['wizard', 'multi-step', 'stepper', 'step-by-step'], tags: ['product', 'ux'], anchors: [epic], decidedAt: iso(64), reviewBy: null },
  { id: 4, title: 'Every customer-facing change ships behind a feature flag', statement: 'Customer-facing changes ship dark behind a feature flag and are released by turning the flag on, not by deploying.', rationale: 'Lets us release during business hours, roll back in seconds and test with a small audience first.', alternatives: [], consequences: '', status: 'accepted', watchTerms: ['release branch', 'big bang', 'without a flag'], tags: ['delivery'], anchors: [space], decidedAt: iso(320), reviewBy: iso(12) },
  { id: 5, title: 'Guest checkout is always available', statement: 'Customers can always complete a purchase without creating an account.', rationale: 'Forced sign-up is the most common reason shoppers abandon a first purchase.', alternatives: [], consequences: '', status: 'proposed', watchTerms: ['require an account', 'mandatory registration'], tags: ['product'], anchors: [epic], decidedAt: iso(9), reviewBy: null },
  { id: 6, title: 'All APIs are REST with JSON', statement: 'Every API we build, public or internal, is REST with JSON over HTTPS.', rationale: 'One style keeps tooling, documentation and onboarding simple.', alternatives: [], consequences: '', status: 'superseded', supersededBy: 7, watchTerms: ['rpc', 'soap', 'binary protocol'], tags: ['api'], anchors: [everyone], decidedAt: iso(400), reviewBy: null },
  { id: 7, title: 'Public APIs are REST; internal service calls may use binary RPC', statement: 'Public and partner APIs stay REST with JSON. Calls between our own services may use a binary RPC protocol where latency matters.', rationale: 'Internal calls on the order path were spending a third of their time on JSON. Partners still need the simplicity of REST.', alternatives: [{ option: 'One gateway that translates for every client', reason: 'no client currently needs it' }], consequences: '', status: 'accepted', watchTerms: ['soap', 'xml-rpc'], tags: ['api'], anchors: [everyone], decidedAt: iso(95), reviewBy: null },
].map((d) => ({ supersededBy: null, ...d, key: `PRC-${d.id}`, deciders: [ME], sourceType: 'sample', sourceRef: null, sourceUrl: null, createdBy: ME, createdAt: d.decidedAt, updatedAt: d.decidedAt, seq: 1, isSample: true, reviewDue: Boolean(d.reviewBy && d.status === 'accepted' && d.reviewBy < new Date().toISOString()) }));

const issues = {
  'TD-43': { id: '10102', key: 'TD-43', summary: 'Move checkout session state into a NoSQL document store' },
  'TD-44': { id: '10103', key: 'TD-44', summary: 'Export checkout events to the US-hosted analytics warehouse' },
  'TD-45': { id: '10104', key: 'TD-45', summary: 'Add a progress stepper to checkout' },
  'TD-42': { id: '10101', key: 'TD-42', summary: 'Let returning customers pay with a saved card' },
};

let checks = [
  { id: 1, decisionId: 1, issue: 'TD-43', verdict: 'flagged', source: 'rule', explanation: 'Mentions "nosql", "document store", which this decision watches for.', at: 0.02 },
  { id: 2, decisionId: 2, issue: 'TD-44', verdict: 'conflicts', source: 'agent', explanation: 'The work streams email and delivery address of all customers, including EU residents, to a us-east warehouse. The decision forbids copying EU personal data outside EU regions, including for analytics.', at: 0.01 },
  { id: 3, decisionId: 3, issue: 'TD-45', verdict: 'flagged', source: 'rule', explanation: 'Mentions "wizard", "multi-step", "stepper", which this decision watches for.', at: 0.02 },
  { id: 4, decisionId: 4, issue: 'TD-42', verdict: 'acknowledged', source: 'user', explanation: '', at: 0.5 },
].map((c) => ({ id: c.id, decisionId: c.decisionId, issueId: issues[c.issue].id, issueKey: c.issue, issueSummary: issues[c.issue].summary, verdict: c.verdict, source: c.source, explanation: c.explanation, matchedTerms: [], actor: c.source === 'user' ? ME : null, createdAt: iso(c.at) }));

let candidates = [
  { id: 1, sourceType: 'jira_comment', sourceRef: 'comment:1', sourceUrl: null, issueId: '10101', issueKey: 'TD-42', issueSummary: 'Let returning customers pay with a saved card', excerpt: 'We decided to keep card data out of our systems entirely and tokenise with the payment provider vault, so card numbers never reach our servers and the yearly audit stays small.', suggestedTitle: 'Keep card data out of our systems entirely and tokenise with the payment provider vault', author: ME, status: 'new', decisionId: null, createdAt: iso(0.05) },
];

let settings = { autoFlag: true, autoComment: true, detectDecisions: true };
const query = new URLSearchParams(window.location.search);
const moduleType = query.get('module') === 'panel' ? 'jira:issueContext' : 'jira:globalPage';
const panelIssue = query.get('issue') || 'TD-43';

const openWork = (terms) =>
  Object.values(issues)
    .map((issue) => ({ ...issue, status: 'To Do', statusCategory: 'new', terms: terms.filter((t) => issue.summary.toLowerCase().includes(t)) }))
    .filter((issue) => issue.terms.length);

const counts = () => ({
  decisions: decisions.reduce((acc, d) => ({ ...acc, [d.status]: (acc[d.status] || 0) + 1 }), {}),
  inbox: candidates.filter((c) => c.status === 'new').length,
  checks: checks.reduce((acc, c) => ({ ...acc, [c.verdict]: (acc[c.verdict] || 0) + 1 }), {}),
});

const brief = (d) => ({ id: d.id, key: d.key, title: d.title, status: d.status, decidedAt: d.decidedAt });

function evaluate(issueKey) {
  const issue = issues[issueKey];
  const latest = {};
  for (const check of checks.filter((c) => c.issueKey === issueKey)) latest[check.decisionId] = check;
  const paths = {
    1: [{ kind: 'global', label: 'Everyone' }],
    2: [{ kind: 'global', label: 'Everyone' }],
    3: [{ kind: 'parent', label: 'TD-41', detail: 'Checkout v2: one-page checkout' }],
    4: [{ kind: 'project', label: 'Tally Dev' }],
    5: [{ kind: 'parent', label: 'TD-41' }],
    7: [{ kind: 'global', label: 'Everyone' }],
  };
  const signals = { 'TD-43': { 1: ['nosql', 'document store'] }, 'TD-44': { 2: ['us-east', 'us-hosted'] }, 'TD-45': { 3: ['wizard', 'multi-step', 'stepper'] } }[issueKey] || {};
  const order = { conflict: 0, flagged: 1, applies: 2, acknowledged: 3, clear: 4, suggested: 5 };
  const items = decisions
    .filter((d) => paths[d.id] && ['accepted', 'proposed'].includes(d.status))
    .map((decision) => {
      const check = latest[decision.id] || null;
      const signal = signals[decision.id] || [];
      const state = check?.verdict === 'conflicts' ? 'conflict' : check?.verdict === 'complies' ? 'clear' : check?.verdict === 'acknowledged' ? 'acknowledged' : signal.length ? 'flagged' : 'applies';
      return { decision, via: paths[decision.id], signal, check, state, anchored: true };
    })
    .sort((a, b) => order[a.state] - order[b.state]);
  const tally = { conflict: 0, flagged: 0, applies: 0, acknowledged: 0, clear: 0, suggested: 0 };
  for (const item of items) tally[item.state] += 1;
  return {
    issue,
    context: { source: 'teamwork-graph', ancestors: [{ id: '10100', key: 'TD-41', summary: 'Checkout v2: one-page checkout' }], blockers: issueKey === 'TD-42' ? [{ id: '10102', key: 'TD-43' }] : [], linked: [], goals: [{ ari: 'g1', name: 'Lift checkout conversion to 4%' }] },
    items,
    tally,
    candidates: candidates.filter((c) => c.issueKey === issueKey && c.status === 'new'),
  };
}

const handlers = {
  bootstrap: () => ({ me: ME, cloudId: 'cloud', siteUrl: 'https://example.atlassian.net', appId: 'app-id', environmentId: 'env-id', environmentType: 'DEVELOPMENT', moduleType, issue: null, project: null, agent: { key: 'precedent-agent', name: 'Precedent' }, mcpUrl: 'https://mcp.atlassian.com/forge/da4192a5-dc2d-414c-bf1b-1081ff07d1a9', counts: counts(), settings, connector: { connected: false } }),
  'decisions.list': () => {
    const pressure = {};
    for (const check of checks) {
      const entry = (pressure[check.decisionId] ||= { open: 0, conflicts: 0, cleared: 0 });
      if (check.verdict === 'flagged') entry.open += 1;
      else if (check.verdict === 'conflicts') entry.conflicts += 1;
      else entry.cleared += 1;
    }
    return { decisions: [...decisions].sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1)), counts: counts(), pressure };
  },
  'decisions.get': ({ id }) => {
    const decision = decisions.find((d) => d.id === Number(id));
    if (!decision) throw new Error('That decision no longer exists.');
    const earlier = decisions.filter((d) => d.supersededBy === decision.id).map(brief);
    const later = decision.supersededBy ? [brief(decisions.find((d) => d.id === decision.supersededBy))] : [];
    const groups = decision.anchors.map((anchor) => ({
      anchor,
      items: anchor.kind === 'issue' ? Object.values(issues).map((i) => ({ ...i, status: 'To Do', statusCategory: 'new', relation: 'child' })) : anchor.kind === 'project' ? Object.values(issues).slice(0, 3).map((i) => ({ ...i, status: 'In Progress', statusCategory: 'indeterminate', relation: 'in this space' })) : [],
    }));
    return {
      decision,
      lineage: { earlier, later },
      checks: checks.filter((c) => c.decisionId === decision.id).reverse(),
      events: [
        ...checks.filter((c) => c.decisionId === decision.id).map((c) => ({ id: 100 + c.id, type: c.verdict === 'flagged' ? 'flagged' : 'checked', actor: c.actor, detail: { issueKey: c.issueKey, verdict: c.verdict, terms: ['nosql', 'document store'] }, createdAt: c.createdAt })),
        { id: 1, type: 'created', actor: ME, detail: earlier.length ? { supersedes: earlier[0].key } : { source: 'sample' }, createdAt: decision.createdAt },
      ],
      reach: { source: 'teamwork-graph', groups },
    };
  },
  'openWork.preview': ({ watchTerms }) => ({ issues: openWork(watchTerms) }),
  'openWork.check': ({ id }) => ({ found: openWork(decisions.find((d) => d.id === Number(id)).watchTerms).length, flagged: 0 }),
  'decisions.save': ({ id, decision }) => {
    if (!decision.title?.trim()) throw new Error('A decision needs a title.');
    if (id) {
      const existing = decisions.find((d) => d.id === Number(id));
      Object.assign(existing, decision, { updatedAt: iso(0) });
      return { decision: existing, flagged: 0 };
    }
    const created = { ...decisions[0], ...decision, id: nextId, key: `PRC-${nextId}`, status: decision.status || 'accepted', decidedAt: decision.decidedAt || iso(0), createdAt: iso(0), sourceType: 'manual', isSample: false, reviewDue: false, supersededBy: null, tags: [], alternatives: decision.alternatives || [] };
    nextId += 1;
    decisions.push(created);
    return { decision: created, flagged: openWork(created.watchTerms).length };
  },
  'decisions.supersede': ({ id, decision }) => {
    const previous = decisions.find((d) => d.id === Number(id));
    const result = handlers['decisions.save']({ decision });
    previous.status = 'superseded';
    previous.supersededBy = result.decision.id;
    return result;
  },
  'decisions.delete': ({ id }) => {
    decisions.splice(decisions.findIndex((d) => d.id === Number(id)), 1);
    return { deleted: true };
  },
  'issue.evaluate': async ({ issueKey }) => ({ ...(await evaluate(issueKey || panelIssue)), stamp: String(checks.length) }),
  'issue.stamp': () => ({ stamp: String(checks.length) }),
  'issue.check': ({ issueKey, decisionId, verdict, explanation }) => {
    const key = issueKey || panelIssue;
    checks.push({ id: checks.length + 1, decisionId: Number(decisionId), issueId: issues[key].id, issueKey: key, issueSummary: issues[key].summary, verdict, source: 'user', explanation, matchedTerms: [], actor: ME, createdAt: iso(0) });
    return { recorded: true };
  },
  'inbox.list': () => ({ candidates: candidates.filter((c) => c.status === 'new') }),
  'inbox.resolve': ({ id, action, decision }) => {
    const candidate = candidates.find((c) => c.id === Number(id));
    if (action === 'dismiss') {
      candidate.status = 'dismissed';
      return { dismissed: true };
    }
    candidate.status = 'recorded';
    return handlers['decisions.save']({ decision });
  },
  'inbox.lookBack': () => {
    const past = [
      { id: 2, sourceType: 'jira_comment', sourceRef: 'comment:2', sourceUrl: null, issueId: '10104', issueKey: 'TD-45', issueSummary: 'Add a progress stepper to checkout', excerpt: 'After the test we agreed to stop asking for a phone number at checkout.', suggestedTitle: 'Stop asking for a phone number at checkout', author: ME, status: 'new', decisionId: null, createdAt: iso(410) },
      { id: 3, sourceType: 'jira_issue', sourceRef: 'issue:10103', sourceUrl: null, issueId: '10103', issueKey: 'TD-44', issueSummary: 'Export checkout events to the US-hosted analytics warehouse', excerpt: 'Decision: event names are lower case with dots.', suggestedTitle: 'Event names are lower case with dots', author: ME, status: 'new', decisionId: null, createdAt: iso(75) },
    ].filter((c) => !candidates.some((known) => known.id === c.id));
    candidates = [...candidates, ...past];
    return { project: { key: 'TD', name: 'Tally Dev' }, read: 24, more: false, found: 3, added: past.length };
  },
  insights: () => {
    const byId = new Map(decisions.map((d) => [d.id, d]));
    const open = checks.filter((c) => ['flagged', 'conflicts'].includes(c.verdict));
    const named = (c) => ({ ...c, decisionKey: byId.get(c.decisionId).key, decisionTitle: byId.get(c.decisionId).title });
    return {
      counts: counts(),
      reviewDue: decisions.filter((d) => d.reviewDue).map((d) => ({ id: d.id, key: d.key, title: d.title, reviewBy: d.reviewBy })),
      contested: [1, 2, 3].map((id, index) => ({ id, key: byId.get(id).key, title: byId.get(id).title, hits: 3 - index })),
      openFlags: open.map(named),
      recent: [...checks].reverse().map(named),
      bySource: { sample: 5, manual: 1, jira_comment: 1 },
      totals: { decisions: decisions.length, caught: open.length, resolved: checks.length - open.length },
    };
  },
  'settings.save': ({ settings: patch }) => (settings = { ...settings, ...patch }),
  'graph.status': () => ({ connector: { connected: true, name: 'Precedent', lastSyncAt: iso(0.1), lastSyncCount: 7, lastError: null }, apiReachable: true }),
  'graph.sync': () => ({ result: { pushed: decisions.length, connected: true, error: null }, connector: { connected: true, lastSyncAt: iso(0), lastSyncCount: decisions.length } }),
  'projects.list': () => ({ projects: [{ id: '10001', key: 'TD', name: 'Tally Dev', type: 'software' }, { id: '10002', key: 'PLAT', name: 'Platform', type: 'software' }] }),
  'scope.resolve': ({ text }) => (issues[text.toUpperCase()] ? { anchors: [{ kind: 'issue', ref: issues[text.toUpperCase()].id, label: text.toUpperCase() }], unresolved: [] } : { anchors: [], unresolved: [text] }),
  'people.lookup': ({ ids }) => ({ people: Object.fromEntries(ids.map((id) => [id, { name: 'Cosmo', avatar: null }])) }),
  'sample.load': () => ({ project: { key: 'TD', name: 'Tally Dev' }, decisions: 7, issues: { epic: 'TD-41', savedCards: 'TD-42', sessionStore: 'TD-43', analytics: 'TD-44', stepper: 'TD-45', confirmation: 'TD-46' } }),
  'sample.status': () => ({ scenario: null }),
  'sample.clear': () => ({ removed: 7 }),
};

export async function invoke(name, payload = {}) {
  await new Promise((resolve) => setTimeout(resolve, 180));
  try {
    return { ok: true, data: structuredClone(handlers[name](payload)) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

const listeners = new Set();
const hashPath = () => window.location.hash.slice(1) || '/';
window.addEventListener('hashchange', () => listeners.forEach((listener) => listener({ pathname: hashPath() })));

export const view = {
  // The bridge loads Atlassian's own tokens. `?theme=dark` shows the page as it looks in a dark Jira.
  theme: { enable: () => setGlobalTheme({ colorMode: query.get('theme') || 'light' }).then(() => { document.body.style.background = 'var(--ds-surface)'; }) },
  getContext: async () => ({ extension: { type: moduleType } }),
  createHistory: async () => ({
    location: { pathname: hashPath() },
    push: (to) => {
      window.location.hash = to;
    },
    listen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  }),
};

export const router = {
  open: async (url) => console.info('router.open', url),
  navigate: async (url) => console.info('router.navigate', url),
};

export const rovo = {
  isEnabled: async () => true,
  open: async (payload) => console.info('rovo.open', payload),
};

export const events = { on: async () => ({ unsubscribe: () => {} }) };

export const showFlag = (flag) => console.info('flag', flag.title);
