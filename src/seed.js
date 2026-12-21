import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import * as repo from './db/repo.js';
import { createDecision, supersedeDecision, InputError } from './decisions.js';
import { removeDecisions } from './graph/connector.js';
import { evaluateIssue } from './engine/applicability.js';
import { detectDecision, suggestTitle } from './engine/detect.js';
import { addComment, createIssue, doc, getProject, linkIssues, needsConsent, paragraph, text } from './jira.js';
import { getSettings, getSite, issueUrl } from './site.js';
import { flagAndNotify } from './triggers.js';

// Where the sample scenario was created, so its guide stays on the Setup page and its inbox
// entries can be removed with it.
const SCENARIO_KEY = 'sample:scenario';

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
const daysAhead = (days) => new Date(Date.now() + days * 86400000).toISOString();

const body = (...paragraphs) => doc(...paragraphs.map((p) => paragraph(text(p))));

/**
 * A small, believable scenario: a team rebuilding its checkout, with decisions made over the
 * last year and new work that collides with some of them. It exists so that someone installing
 * the app for the first time can see every feature working in under a minute.
 */
function workTypes(project) {
  const types = (project.issueTypes || []).filter((t) => !t.subtask);
  const byName = (name) => types.find((t) => t.name.toLowerCase() === name);
  const epicType = byName('epic');
  const workType = byName('story') || byName('task') || types.find((t) => t.name.toLowerCase() !== 'epic') || types[0];
  if (!workType) throw new InputError('This space has no work type we can create. Pick another space.');
  return { epicType, workType };
}

async function make(project, summary, description, type, parentKey) {
  const fields = { project: { id: project.id }, summary, description, issuetype: { id: type.id } };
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

async function createEpic(project) {
  const { epicType } = workTypes(project);
  if (!epicType) return null;
  return make(
    project,
    'Checkout v2: one-page checkout',
    body(
      'Rebuild checkout as a single page to cut drop-off between cart and payment.',
      'Scope: saved cards, guest checkout, order confirmation, and the analytics to measure the change.'
    ),
    epicType
  );
}

async function createStories(project, epic) {
  const { workType } = workTypes(project);
  const parent = epic?.key;

  const savedCards = await make(
    project,
    'Let returning customers pay with a saved card',
    body(
      'Returning customers should see their saved cards on the checkout page and pay in one tap.',
      'Open question: where do the card details live so we can show the last four digits and the expiry date?'
    ),
    workType,
    parent
  );
  const sessionStore = await make(
    project,
    'Move checkout session state into a NoSQL document store',
    body(
      'Checkout reads the session on every keystroke. Proposal: move session state out of the main database into a NoSQL document store, so reads stop competing with order writes.',
      'Acceptance: p95 session read under 20 ms at peak.'
    ),
    workType,
    parent
  );
  const analytics = await make(
    project,
    'Export checkout events to the US-hosted analytics warehouse',
    body(
      'Product wants funnel analytics for Checkout v2. Stream every checkout event, including email and delivery address, to the us-east warehouse the growth team already uses.'
    ),
    workType,
    parent
  );
  const stepper = await make(
    project,
    'Add a progress stepper to checkout',
    body('Break checkout into a multi-step wizard with a progress stepper: cart, address, payment, review.'),
    workType,
    parent
  );
  const confirmation = await make(
    project,
    'Send an order confirmation email after payment',
    body('After a successful payment, email the customer an order summary and a link to track the order.'),
    workType,
    parent
  );

  try {
    await linkIssues('Blocks', sessionStore.key, savedCards.key);
  } catch (error) {
    console.warn('Could not link sample work items', error?.message || error);
  }

  const threadComment =
    'Talked this through with security and payments. We decided to keep card data out of our systems entirely and tokenise with the payment provider vault, so card numbers never reach our servers and the yearly audit stays small. We store only the token, the last four digits and the expiry date.';
  let comment = null;
  try {
    comment = await addComment(savedCards.key, body(threadComment), { asUser: true });
  } catch (error) {
    console.warn('Could not add sample comment', error?.message || error);
  }

  return { savedCards, sessionStore, analytics, stepper, confirmation, threadComment, comment };
}

function scenarioDecisions(project, epic) {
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
      watchTerms: ['us-east', 'us-west', 'us-hosted', 'us region', 'cross-region', 'outside the eu'],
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
  ];
}

export async function loadSampleData({ projectKey, actor }) {
  if (!projectKey) throw new InputError('Pick the space to create the sample work in.');
  let project;
  try {
    project = await getProject(String(projectKey).toUpperCase(), { asUser: true });
  } catch (error) {
    if (needsConsent(error)) throw error;
    throw new InputError(`You cannot see a space with key ${projectKey}.`);
  }

  await clearSampleData();
  const epic = await createEpic(project);

  const created = [];
  for (const input of scenarioDecisions(project, epic)) {
    created.push(await createDecision({ ...input, sourceType: 'sample', isSample: true }, actor));
  }

  // A superseded pair, so the lineage view has real history to show.
  const original = await createDecision(
    {
      title: 'All APIs are REST with JSON',
      statement: 'Every API we build, public or internal, is REST with JSON over HTTPS.',
      rationale: 'One style keeps tooling, documentation and onboarding simple.',
      watchTerms: ['rpc', 'soap', 'binary protocol'],
      tags: ['architecture', 'api'],
      anchors: [{ kind: 'global', ref: '*', label: 'Everyone' }],
      decidedAt: daysAgo(400),
      sourceType: 'sample',
      isSample: true,
    },
    actor
  );
  created.push(original);
  created.push(
    await supersedeDecision(
      original.id,
      {
        title: 'Public APIs are REST; internal service calls may use binary RPC',
        statement: 'Public and partner APIs stay REST with JSON. Calls between our own services may use a binary RPC protocol where latency matters.',
        rationale: 'Internal calls on the order path were spending a third of their time on JSON. Partners still need the simplicity of REST.',
        alternatives: [{ option: 'One gateway that translates for every client', reason: 'no client currently needs it' }],
        watchTerms: ['soap', 'xml-rpc'],
        decidedAt: daysAgo(95),
        sourceType: 'sample',
        isSample: true,
      },
      actor
    )
  );

  const issues = await createStories(project, epic);
  const names = ['savedCards', 'sessionStore', 'analytics', 'stepper', 'confirmation'];

  // Jira does not send an app the events its own requests cause, so the check the trigger runs
  // on work that people create is run here for the sample stories.
  const settings = await getSettings();
  if (settings.autoFlag) {
    await Promise.all(names.map(async (name) => flagAndNotify(await evaluateIssue({ issueIdOrKey: issues[name].id, asUser: false }), settings)));
  }

  // The inbox entry is written directly as well as by the comment trigger; the unique source
  // reference makes the second write a no-op, and the inbox is ready without waiting.
  const found = detectDecision(issues.threadComment);
  if (found && issues.comment?.id) {
    const site = await getSite();
    await repo.insertCandidate({
      sourceType: 'jira_comment',
      sourceRef: `comment:${issues.comment.id}`,
      sourceUrl: issueUrl(site, issues.savedCards.key),
      issueId: issues.savedCards.id,
      issueKey: issues.savedCards.key,
      issueSummary: 'Let returning customers pay with a saved card',
      excerpt: found.excerpt,
      suggestedTitle: suggestTitle(found.excerpt),
      author: actor,
    });
  }

  const keys = { epic: epic?.key || null };
  for (const name of names) keys[name] = issues[name].key;
  const scenario = {
    project: { key: project.key, name: project.name },
    decisions: created.length,
    issues: keys,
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
  const ids = await repo.deleteSampleData();
  await removeDecisions(ids);
  return { removed: ids.length };
}

/** Lists spaces the current user can create work in, for the sample-data picker. */
export async function listWritableProjects() {
  const response = await api.asUser().requestJira(route`/rest/api/3/project/search?action=create&maxResults=50&orderBy=name`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) return [];
  const data = await response.json();
  return (data.values || []).map((p) => ({ id: String(p.id), key: p.key, name: p.name, type: p.projectTypeKey }));
}
