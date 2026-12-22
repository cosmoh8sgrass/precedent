import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import * as repo from './db/repo.js';
import { createDecision, supersedeDecision, InputError } from './decisions.js';
import { pushDecisions, removeDecisions } from './graph/connector.js';
import { evaluateIssue } from './engine/applicability.js';
import { detectDecision, suggestTitle } from './engine/detect.js';
import { addComment, createIssue, doc, getProject, linkIssues, needsConsent, paragraph, text } from './jira.js';
import { getSettings, getSite, issueUrl } from './site.js';
import { publishStatus } from './status.js';
import { flagAndNotify } from './triggers.js';

// Where the sample scenario was created, so its guide stays on the Setup page and its inbox
// entries can be removed with it.
const SCENARIO_KEY = 'sample:scenario';

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
const daysAhead = (days) => new Date(Date.now() + days * 86400000).toISOString();

const body = (...paragraphs) => doc(...paragraphs.map((p) => paragraph(text(p))));

const EPIC = {
  summary: 'Checkout v2: one-page checkout',
  paragraphs: [
    'Rebuild checkout as a single page to cut drop-off between cart and payment.',
    'Scope: saved cards, guest checkout, order confirmation, and the analytics to measure the change.',
  ],
};

/**
 * A small, believable scenario: a team rebuilding its checkout, with decisions made over the
 * last year and new work that collides with some of them. It exists so that someone installing
 * the app for the first time can see every feature working in under a minute.
 */
const STORIES = [
  {
    name: 'sessionStore',
    summary: 'Move checkout session state into a NoSQL document store',
    paragraphs: [
      'Checkout reads the session on every keystroke. Proposal: move session state out of the main database into a NoSQL document store, so reads stop competing with order writes.',
      'Acceptance: p95 session read under 20 ms at peak.',
    ],
  },
  {
    name: 'savedCards',
    summary: 'Let returning customers pay with a saved card',
    paragraphs: [
      'Returning customers should see their saved cards on the checkout page and pay in one tap.',
      'Open question: where do the card details live so we can show the last four digits and the expiry date?',
    ],
  },
  {
    // Trips the same watch term as the session store, but stays inside the decision: the store
    // is a cache. It is here to show that a matched word is a prompt to look, not a verdict.
    name: 'cache',
    summary: 'Cache delivery estimates in a key-value store',
    paragraphs: [
      'Delivery estimates are slow to compute and are shown on every checkout page view. Cache them in a key-value store and refresh them every quarter of an hour.',
      'The relational database stays the source of truth. The cache holds nothing that cannot be rebuilt and can be emptied at any time.',
    ],
  },
  {
    name: 'analytics',
    summary: 'Export checkout events to the US-hosted analytics warehouse',
    paragraphs: [
      'Product wants funnel analytics for Checkout v2. Stream every checkout event, including email and delivery address, to the US-hosted warehouse the growth team already uses.',
    ],
  },
  {
    name: 'stepper',
    summary: 'Add a progress stepper to checkout',
    paragraphs: ['Break checkout into a multi-step wizard with a progress stepper: cart, address, payment, review.'],
  },
  {
    name: 'confirmation',
    summary: 'Send an order confirmation email after payment',
    paragraphs: ['After a successful payment, email the customer an order summary and a link to track the order.'],
  },
];

const THREAD_COMMENT =
  'Talked this through with security and payments. We decided to keep card data out of our systems entirely and tokenise with the payment provider vault, so card numbers never reach our servers and the yearly audit stays small. We store only the token, the last four digits and the expiry date.';

function workTypes(project) {
  const types = (project.issueTypes || []).filter((t) => !t.subtask);
  const byName = (name) => types.find((t) => t.name.toLowerCase() === name);
  // Level 1 is the epic level and level 0 ordinary work, whatever a site has named its types.
  const epicType = types.find((t) => t.hierarchyLevel === 1);
  const workType = byName('story') || byName('task') || types.find((t) => t.hierarchyLevel === 0);
  if (!workType) throw new InputError('This space has no work type we can create. Pick another space.');
  return { epicType, workType };
}

async function make(project, { summary, paragraphs }, type, parentKey) {
  const fields = { project: { id: project.id }, summary, description: body(...paragraphs), issuetype: { id: type.id } };
  if (parentKey) fields.parent = { key: parentKey };
  try {
    return await createIssue(fields);
  } catch (error) {
    // Some project configurations reject a parent on this work type; the scenario still works flat.
    if (!parentKey || needsConsent(error)) throw error;
    delete fields.parent;
    return createIssue(fields);
  }
}

async function createWork(project) {
  const { epicType, workType } = workTypes(project);
  const epic = epicType ? await make(project, EPIC, epicType) : null;

  // The first one goes alone: if the space will not take it, none of the others are attempted.
  const [first, ...rest] = STORIES;
  const issues = { [first.name]: await make(project, first, workType, epic?.key) };
  await Promise.all(
    rest.map(async (story) => {
      issues[story.name] = await make(project, story, workType, epic?.key);
    })
  );

  const [linked, comment] = await Promise.all([
    linkIssues('Blocks', issues.sessionStore.key, issues.savedCards.key).then(
      () => true,
      (error) => {
        console.warn('Could not link sample work items', error?.message || error);
        return false;
      }
    ),
    addComment(issues.savedCards.key, body(THREAD_COMMENT), { asUser: true }).catch((error) => {
      console.warn('Could not add sample comment', error?.message || error);
      return null;
    }),
  ]);

  return { epic, issues, linked, comment };
}

/** What Jira said when it refused a request, in its own words. */
function jiraReason(error) {
  try {
    const { errorMessages = [], errors = {} } = JSON.parse(error.body || '{}');
    return [...errorMessages, ...Object.values(errors)].filter(Boolean).join(' ').slice(0, 240);
  } catch {
    return '';
  }
}

function scenarioDecisions(project, epic, issues) {
  const space = { kind: 'project', ref: String(project.id), label: `${project.name} (${project.key})` };
  const epicAnchor = epic ? { kind: 'issue', ref: String(epic.id), label: epic.key } : space;
  const everyone = { kind: 'global', ref: '*', label: 'Everyone' };

  return [
    {
      title: 'One relational database is the system of record for every service',
      statement:
        'Every service keeps its primary data in the shared relational database. Other stores may be used as caches or search indexes, never as a system of record.',
      rationale:
        'Two outages last year came from a datastore only one engineer could operate. One database means one backup story, one on-call runbook and transactional guarantees for anything touching money.',
      alternatives: [
        { option: 'Document database', reason: 'flexible schema was not worth a second operational surface' },
        { option: 'Managed key-value store', reason: 'ties core data to one cloud vendor' },
      ],
      consequences: 'A workload that outgrows the relational database needs a written exception that supersedes this decision.',
      watchTerms: ['nosql', 'document store', 'document database', 'key-value store', 'graph database', 'new database', 'second datastore'],
      tags: ['architecture', 'data'],
      anchors: [everyone],
      decidedAt: daysAgo(210),
      reviewBy: daysAhead(155),
    },
    {
      title: 'Personal data of EU customers stays in EU regions',
      statement:
        'Personal data of EU residents is stored and processed only in EU regions. It is not copied, streamed or backed up to any other region, including for analytics.',
      rationale:
        'Legal reviewed our transfer mechanisms and concluded that keeping the data in region is cheaper and safer than maintaining transfer assessments for each vendor.',
      alternatives: [{ option: 'Standard contractual clauses per vendor', reason: 'too much ongoing legal review' }],
      consequences: 'Analytics on EU customers runs on pseudonymised data or inside the EU warehouse.',
      watchTerms: ['us-hosted', 'us region', 'us data centre', 'cross-region', 'outside the eu'],
      tags: ['legal', 'privacy', 'data'],
      anchors: [everyone],
      decidedAt: daysAgo(150),
      reviewBy: daysAhead(215),
    },
    {
      title: 'Checkout v2 is a single page, with no step-by-step wizard',
      statement: 'Checkout v2 fits on one page. We do not split it into steps, tabs or a wizard.',
      rationale:
        'In the spring experiment every extra step cost us customers. The single page converted best on mobile, which is most of our traffic.',
      alternatives: [{ option: 'Three-step wizard', reason: 'lost the experiment' }],
      watchTerms: ['wizard', 'multi-step', 'stepper', 'step-by-step'],
      tags: ['product', 'ux'],
      anchors: [epicAnchor],
      decidedAt: daysAgo(64),
    },
    {
      title: 'Every customer-facing change ships behind a feature flag',
      statement: 'Customer-facing changes ship dark behind a feature flag and are released by turning the flag on, not by deploying.',
      rationale: 'Lets us release during business hours, roll back in seconds and test with a small audience first.',
      watchTerms: ['release branch', 'big bang', 'without a flag', 'no feature flag'],
      tags: ['delivery'],
      anchors: [space],
      decidedAt: daysAgo(320),
      // Deliberately overdue, to show how a decision past its review date is surfaced.
      reviewBy: daysAgo(12),
    },
    {
      title: 'Guest checkout is always available',
      statement: 'Customers can always complete a purchase without creating an account.',
      rationale: 'Forced sign-up is the most common reason shoppers abandon a first purchase.',
      watchTerms: ['require an account', 'require sign-up', 'mandatory registration', 'force login'],
      tags: ['product'],
      status: 'proposed',
      anchors: [epicAnchor],
      decidedAt: daysAgo(9),
    },
    {
      // Recorded on one work item, so that the item it blocks shows a decision arriving through
      // a blocking link instead of through a parent.
      title: 'A checkout session ends after 30 minutes without activity',
      statement:
        'A checkout session ends after 30 minutes without activity. Everything held for the session, including a chosen saved card, is dropped with it.',
      rationale: 'Many of our customers shop on shared devices. A short session limits what the next person at the device can see or buy.',
      alternatives: [{ option: 'Sessions that last until the browser closes', reason: 'browsers on shared devices are rarely closed' }],
      watchTerms: ['never expires', 'persistent session', 'keep me signed in', 'remember this device'],
      tags: ['security', 'product'],
      anchors: [{ kind: 'issue', ref: String(issues.sessionStore.id), label: issues.sessionStore.key }],
      decidedAt: daysAgo(21),
    },
  ];
}

const REST_ORIGINAL = {
  title: 'All APIs are REST with JSON',
  statement: 'Every API we build, public or internal, is REST with JSON over HTTPS.',
  rationale: 'One style keeps tooling, documentation and onboarding simple.',
  watchTerms: ['rpc', 'soap', 'binary protocol'],
  tags: ['architecture', 'api'],
  anchors: [{ kind: 'global', ref: '*', label: 'Everyone' }],
  decidedAt: daysAgo(400),
};

const REST_SUCCESSOR = {
  title: 'Public APIs are REST; internal service calls may use binary RPC',
  statement: 'Public and partner APIs stay REST with JSON. Calls between our own services may use a binary RPC protocol where latency matters.',
  rationale: 'Internal calls on the order path were spending a third of their time on JSON. Partners still need the simplicity of REST.',
  alternatives: [{ option: 'One gateway that translates for every client', reason: 'no client currently needs it' }],
  watchTerms: ['soap', 'xml-rpc'],
  decidedAt: daysAgo(95),
};

export async function loadSampleData({ projectKey, actor }) {
  if (!projectKey) throw new InputError('Pick the space to create the sample work in.');
  let project;
  try {
    project = await getProject(String(projectKey).toUpperCase(), { asUser: true });
  } catch (error) {
    if (needsConsent(error)) throw error;
    throw new InputError(`You cannot see a space with key ${projectKey}.`);
  }

  // Work items first. If this space will not take them, nothing has been recorded yet and the
  // person gets Jira's own reason instead of half a scenario.
  let work;
  try {
    work = await createWork(project);
  } catch (error) {
    if (needsConsent(error) || error instanceof InputError || ![400, 403, 404].includes(error.status)) throw error;
    const reason = jiraReason(error);
    throw new InputError(
      `Jira would not create the sample work in ${project.name}.${reason ? ` It said: ${reason}` : ''} Pick another space, or create an empty one for the sample.`
    );
  }
  const { epic, issues, linked, comment } = work;

  await clearSampleData();

  const sample = { sourceType: 'sample', isSample: true };
  const later = { publishNow: false };
  const ids = [];
  const [database, euData, singlePage, featureFlag, guestCheckout, sessionExpiry] = scenarioDecisions(project, epic, issues);
  for (const input of [database, euData, singlePage, featureFlag, guestCheckout]) {
    ids.push((await createDecision({ ...input, ...sample }, actor, later)).id);
  }
  // A superseded pair, so the lineage view has real history to show.
  const original = await createDecision({ ...REST_ORIGINAL, ...sample }, actor, later);
  ids.push(original.id);
  ids.push((await supersedeDecision(original.id, { ...REST_SUCCESSOR, ...sample }, actor, later)).id);
  ids.push((await createDecision({ ...sessionExpiry, ...sample }, actor, later)).id);

  const names = STORIES.map((story) => story.name);
  const settings = await getSettings();
  const site = await getSite();
  const found = detectDecision(THREAD_COMMENT);

  await Promise.all([
    // Jira does not send an app the events its own requests cause, so the check the trigger runs
    // on work that people create is run here for the sample stories.
    ...(settings.autoFlag
      ? names.map(async (name) => flagAndNotify(await evaluateIssue({ issueIdOrKey: issues[name].id, asUser: false }), settings))
      : []),
    // The inbox entry is written directly as well as by the comment trigger; the unique source
    // reference makes the second write a no-op, and the inbox is ready without waiting.
    found && comment?.id
      ? repo.insertCandidate({
          sourceType: 'jira_comment',
          sourceRef: `comment:${comment.id}`,
          sourceUrl: issueUrl(site, issues.savedCards.key),
          issueId: issues.savedCards.id,
          issueKey: issues.savedCards.key,
          issueSummary: STORIES.find((story) => story.name === 'savedCards').summary,
          excerpt: found.excerpt,
          suggestedTitle: suggestTitle(found.excerpt),
          author: actor,
        })
      : null,
    // One request for all of them, after the superseded pair has settled into its final state.
    repo.getDecisions(ids).then(pushDecisions).catch((error) => {
      console.warn('Graph push failed for the sample decisions', error?.message || error);
    }),
  ]);

  await publishStatus(names.map((name) => issues[name].id));

  const keys = { epic: epic?.key || null };
  for (const name of names) keys[name] = issues[name].key;
  const scenario = {
    project: { key: project.key, name: project.name },
    decisions: ids.length,
    issues: keys,
    // Spaces without a "Blocks" link type still get the scenario, minus the blocking relationship.
    linked,
    issueIds: names.map((name) => String(issues[name].id)),
  };
  await kvs.set(SCENARIO_KEY, scenario);
  return scenario;
}

export async function sampleScenario() {
  return (await kvs.get(SCENARIO_KEY)) || null;
}

export async function clearSampleData() {
  const scenario = await sampleScenario();
  if (scenario) {
    await repo.deleteCandidatesForIssues(scenario.issueIds || []);
    await kvs.delete(SCENARIO_KEY);
  }
  const { ids, issueIds } = await repo.deleteSampleData();
  await publishStatus(issueIds);
  await removeDecisions(ids);
  return { removed: ids.length };
}

/** Spaces the current user can create work in. The ones they looked at lately come first, as in Jira's own pickers. */
export async function listWritableProjects() {
  const get = async (path) => {
    const response = await api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });
    return response.ok ? response.json() : null;
  };
  const [page, recent] = await Promise.all([get(route`/rest/api/3/project/search?action=create&maxResults=50&orderBy=name`), get(route`/rest/api/3/project/recent`)]);
  const projects = (page?.values || []).map((p) => ({ id: String(p.id), key: p.key, name: p.name, type: p.projectTypeKey }));
  const seen = (recent || []).map((p) => String(p.id));
  const place = (project) => (seen.includes(project.id) ? seen.indexOf(project.id) : seen.length);
  return projects.sort((x, y) => place(x) - place(y));
}
