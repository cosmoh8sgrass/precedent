import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addIssue, announced, calls, comments, context, roundsDuring } from './support/forge.mjs';

const { resolver, onIssueEvent, dailySweep, checkProposal, recordDecision, logCheck, addWatchTerms, getDecision, listForReview, getWorkItemDiscussion } = await import('../src/index.js');

const call = async (name, payload = {}, extension = {}) => {
  const answer = await resolver[name]({ payload, context: { ...context, extension } });
  if (!answer.ok) throw new Error(answer.error);
  return answer.data;
};
const everyone = [{ kind: 'global' }];
const panel = (id, key) => call('panel.load', {}, { issue: { id: String(id), key } });

const record = (decision) => call('decisions.save', { decision: { title: 'A decision', statement: 'Something was decided.', anchors: everyone, ...decision } });

test('the first request after an install creates the tables and still answers', async () => {
  const { list, inbox } = await call('hub.load');
  assert.deepEqual(list.decisions, []);
  assert.equal(inbox, 0);
});

test('decisions are numbered one after another and numbers are never reused', async () => {
  const first = await record({ title: 'One' });
  const second = await record({ title: 'Two' });
  assert.equal(second.decision.id, first.decision.id + 1);
  await call('decisions.delete', { id: second.decision.id });
  const third = await record({ title: 'Three' });
  assert.equal(third.decision.id, second.decision.id + 1);
});

test('a decision recorded on an epic reaches the work under it, and says how', async () => {
  addIssue({ id: 100, key: 'PAY-1', summary: 'Checkout rebuild' });
  addIssue({ id: 101, key: 'PAY-2', summary: 'Show a delivery estimate', parent: { id: '100', key: 'PAY-1' } });
  const { decision } = await record({ title: 'One page', anchors: [{ kind: 'issue', ref: '100', label: 'PAY-1' }] });
  const item = (await panel(101, 'PAY-2')).items.find((i) => i.decision.id === decision.id);
  assert.equal(item.state, 'applies');
  assert.deepEqual(item.via.map((v) => [v.kind, v.label]), [['parent', 'PAY-1']]);
});

test('new work that mentions a watch term is flagged and commented on once', async () => {
  await record({ title: 'One database', watchTerms: ['document store'] });
  addIssue({ id: 102, key: 'PAY-3', summary: 'Keep baskets in a document store' });
  const event = { eventType: 'avi:jira:created:issue', issue: { id: '102', key: 'PAY-3' } };
  await Promise.all([onIssueEvent(event, {}), onIssueEvent(event, {})]);
  assert.equal(comments.filter((c) => c.issue === '102').length, 1);
  assert.equal((await panel(102, 'PAY-3')).tally.flagged, 1);
  assert.equal(fakeForge.properties.get('102').status, 'review');
});

test('finishing the work takes the flag away, and reopening it brings the flag back', async () => {
  const move = async (status) => {
    addIssue({ id: 110, key: 'PAY-10', summary: 'Keep wish lists in a document store', status });
    await onIssueEvent({ eventType: 'avi:jira:updated:issue', issue: { id: '110', key: 'PAY-10' }, changelog: { items: [{ field: 'status' }] } }, {});
    return (await panel(110, 'PAY-10')).tally.flagged;
  };
  assert.equal(await move('new'), 1);
  assert.equal(await move('done'), 0);
  assert.equal(fakeForge.properties.get('110').status, 'none');
  assert.equal(await move('new'), 1);
});

test('the daily run clears flags on finished work, and statuses left over from an earlier install', async () => {
  addIssue({ id: 111, key: 'PAY-11', summary: 'Keep reviews in a document store' });
  await onIssueEvent({ eventType: 'avi:jira:created:issue', issue: { id: '111', key: 'PAY-11' } }, {});
  addIssue({ id: 111, key: 'PAY-11', summary: 'Keep reviews in a document store', status: 'done' });
  assert.equal(fakeForge.properties.get('111').status, 'review');
  addIssue({ id: 112, key: 'PAY-12', summary: 'Flagged before the app was reinstalled' });
  fakeForge.properties.set('112', { status: 'conflict', decisions: ['PRC-1'] });
  await dailySweep();
  assert.equal(fakeForge.properties.get('111').status, 'none');
  assert.equal(fakeForge.properties.get('112').status, 'none');
});

test('a verdict replaces the flag, and an open panel is told', async () => {
  const flagged = (await panel(102, 'PAY-3')).items.find((i) => i.state === 'flagged');
  announced.length = 0;
  await call('issue.check', { issueKey: 'PAY-3', decisionId: flagged.decision.id, verdict: 'conflicts', explanation: 'It does.' });
  assert.equal((await panel(102, 'PAY-3')).tally.conflict, 1);
  assert.equal(fakeForge.properties.get('102').status, 'conflict');
  assert.ok(announced.includes('issue-102'));
});

test('a new decision flags the open work that already goes against it', async () => {
  addIssue({ id: 103, key: 'PAY-4', summary: 'Add a multi-step wizard to checkout' });
  const { flagged, decision } = await record({ title: 'No wizard', watchTerms: ['wizard'] });
  assert.equal(flagged, 1);
  const { checks } = await call('decisions.get', { id: decision.id });
  assert.deepEqual(checks.map((c) => [c.issueKey, c.verdict]), [['PAY-4', 'flagged']]);
});

test('replacing a decision keeps its history in both directions', async () => {
  const { decision: original } = await record({ title: 'REST everywhere', watchTerms: ['soap'] });
  const { decision: next } = await call('decisions.supersede', { id: original.id, decision: { title: 'REST outside only', statement: 'Internal calls are free.' } });
  assert.deepEqual(next.watchTerms, ['soap']);
  assert.deepEqual((await call('decisions.get', { id: next.id })).lineage.earlier.map((d) => d.id), [original.id]);
  assert.deepEqual((await call('decisions.get', { id: original.id })).lineage.later.map((d) => d.id), [next.id]);
});

test('an outside agent can record a decision and is stopped by it afterwards', async () => {
  const recorded = await recordDecision(
    { title: 'Customer data stays in the EU', statement: 'It is not copied to another region.', rationale: 'Legal asked for it.', watchTerms: 'us region', context: { cloudId: 'cloud' } },
    { principal: { accountId: 'me' } }
  );
  const checked = await checkProposal({ proposal: 'Copy customer orders to the US region for reporting', context: { cloudId: 'cloud' } }, {});
  assert.equal(checked.decisions[0].key, recorded.recorded.key);
  assert.match(checked.guidance, /^STOP/);
  await checkProposal({ proposal: 'Paint the meeting room in another colour', context: { cloudId: 'cloud' } }, {});
  assert.deepEqual((await call('insights')).plans, { total: 2, stopped: 1 });
});

test('a plan that shares no words with the decision it breaks is never waved through', async () => {
  const { decision } = await record({ title: 'Ward screens stay silent', statement: 'No sound is played on a ward at night.', rationale: 'Patients slept badly.', watchTerms: ['alarm tone'] });
  const checked = await checkProposal({ proposal: 'Ring a bell whenever somebody presses the call button', context: { cloudId: 'cloud' } }, {});
  assert.ok(!checked.decisions.some((d) => d.key === decision.key));
  assert.deepEqual(checked.otherDecisions.find((d) => d.key === decision.key), { key: decision.key, title: decision.title, statement: decision.statement, rationale: 'Patients slept badly.' });
  assert.doesNotMatch(checked.guidance, /Proceed/);
  assert.match(checked.guidance, /otherDecisions/);
});

test('a conflict that no watched word gave away teaches the decision new ones, after they are tried on real work', async () => {
  const agent = { context: { cloudId: 'cloud', agentId: 'precedent' } };
  const { decision } = await record({ title: 'Guests can always check out', statement: 'We never force a login before payment.', watchTerms: ['mandatory account'] });
  addIssue({ id: 120, key: 'PAY-20', summary: 'Registration fields on the basket page', description: 'All fields required, no skip link.' });
  addIssue({ id: 121, key: 'PAY-21', summary: 'Send a receipt from the basket page', description: 'Guests get one too.' });

  const caught = await logCheck({ ...agent, issueKey: 'PAY-20', decisionKey: decision.key, verdict: 'conflicts', explanation: 'It forces an account.' }, {});
  assert.equal(caught.missedByWatchTerms, true);
  assert.match(caught.guidance, /add-watch-terms/);
  await logCheck({ ...agent, issueKey: 'PAY-21', decisionKey: decision.key, verdict: 'complies', explanation: 'A receipt needs no account.' }, {});

  const { added, refused } = await addWatchTerms({ ...agent, decisionKey: decision.key, watchTerms: 'registration fields, basket page, login wall, no skip link, guests', learnedFrom: 'PAY-20' }, {});
  assert.deepEqual(added, ['registration fields', 'no skip link']);
  assert.deepEqual(refused.map((r) => r.term), ['basket page', 'login wall', 'guests']);
  assert.match(refused[0].because, /PAY-21/);

  addIssue({ id: 122, key: 'PAY-22', summary: 'Two more registration fields before paying' });
  await onIssueEvent({ eventType: 'avi:jira:created:issue', issue: { id: '122', key: 'PAY-22' } }, {});
  assert.equal((await panel(122, 'PAY-22')).items.find((i) => i.decision.id === decision.id).state, 'flagged');
  const { events } = await call('decisions.get', { id: decision.id });
  assert.deepEqual(events.find((e) => e.type === 'taught').detail, { terms: added, from: 'PAY-20' });
});

test('a verdict on a conflict that was flagged asks for no new words', async () => {
  const { decision } = await record({ title: 'No fax', watchTerms: ['fax'] });
  addIssue({ id: 123, key: 'PAY-23', summary: 'Send receipts by fax' });
  const caught = await logCheck({ context: { cloudId: 'cloud' }, issueKey: 'PAY-23', decisionKey: decision.key, verdict: 'conflicts', explanation: 'Fax.' }, {});
  assert.ok(!caught.missedByWatchTerms);
});

// Every trip to the database, to Jira or to the graph costs the person waiting, unless it is made
// beside another one.
test('screens wait for as few round trips as possible', async () => {
  calls.length = 0;
  assert.equal(await roundsDuring(() => call('hub.load')), 1);
  assert.equal(await roundsDuring(() => call('decisions.get', { id: 1 })), 1);
  // The work item, then its parent's parent.
  assert.equal(await roundsDuring(() => panel(101, 'PAY-2')), 2);
  // Look up, store, sum up the standing of the work item, publish it.
  assert.equal(await roundsDuring(() => call('issue.check', { issueKey: 'PAY-4', decisionId: 1, verdict: 'complies' })), 4);
});

const agentCall = { context: { cloudId: 'cloud', agentId: 'precedent' } };
const asMe = { principal: { accountId: 'me' } };

test('a decision whose scope cannot be read is refused instead of being applied to the whole site', async () => {
  const before = (await call('hub.load')).list.decisions.length;
  const answer = await recordDecision({ ...agentCall, title: 'Payments only', statement: 'Only the payments team does this.', rationale: 'Asked.', appliesTo: 'Payments Team space' }, asMe);
  assert.equal(answer.ok, false);
  assert.match(answer.error, /Payments Team space/);
  assert.equal((await call('hub.load')).list.decisions.length, before);
});

test('watch terms that were all removed while replacing a decision stay removed', async () => {
  const { decision: original } = await record({ title: 'One relational database', watchTerms: ['graphdb'] });
  const { decision: next } = await call('decisions.supersede', { id: original.id, decision: { title: 'Any database is fine', statement: 'Teams choose.', watchTerms: [] } });
  assert.deepEqual(next.watchTerms, []);
});

test('an agent never repeats a note about work the person asking cannot open', async () => {
  const { decision } = await record({ title: 'Salaries stay in the payroll tool', watchTerms: ['salary sheet'] });
  addIssue({ id: 130, key: 'HR-1', summary: 'Prepare the salary sheet', description: '' });
  await logCheck({ ...agentCall, issueKey: 'HR-1', decisionKey: decision.key, verdict: 'conflicts', explanation: 'It says "layoff list for March".' }, asMe);
  const ask = async () => JSON.stringify([await getDecision({ ...agentCall, decisionKey: decision.key }, asMe), await listForReview(agentCall, asMe)]);
  assert.match(await ask(), /HR-1/);
  fakeForge.hidden.add('HR-1');
  const answer = await ask();
  assert.doesNotMatch(answer, /HR-1|layoff/);
  assert.doesNotMatch(JSON.stringify(await call('decisions.get', { id: decision.id })), /HR-1|layoff/);
  fakeForge.hidden.clear();
});

test('a verdict lands on the work item and the decision that were named, however they were written', async () => {
  const { decision } = await record({ title: 'Named clearly' });
  addIssue({ id: 131, key: 'PAY-31', summary: 'The one that was named' });
  addIssue({ id: 132, key: 'PAY-32', summary: 'The one on the screen' });
  const viewing = { context: { cloudId: 'cloud', agentId: 'precedent', jira: { issueKey: 'PAY-32' } } };
  const { logged } = await logCheck({ ...viewing, issueKey: 'https://team.example/browse/PAY-31', decisionKey: `${decision.key}: Checkout v2`, verdict: 'complies', explanation: 'Fine.' }, asMe);
  assert.deepEqual([logged.workItem, logged.decision], ['PAY-31', decision.key]);
  assert.equal((await logCheck({ ...viewing, decisionKey: 'PAY-142', verdict: 'complies', explanation: 'x' }, asMe)).ok, false);
});

test('the end of a long discussion, where it settles, reaches the agent', async () => {
  addIssue({ id: 133, key: 'PAY-33', summary: 'Which queue?' });
  const comment = (n) => ({ id: String(n), author: { accountId: 'ana', displayName: 'Ana' }, created: '2026-01-01T00:00:00.000Z', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: n === 60 ? 'We decided on one queue.' : `Thought ${n}` }] }] } });
  fakeForge.threads.set('PAY-33', Array.from({ length: 60 }, (_, i) => comment(i + 1)));
  const { comments: heard } = await getWorkItemDiscussion({ ...agentCall, issueKey: 'PAY-33' }, asMe);
  assert.equal(heard.at(-1).text, 'We decided on one queue.');
});

test('a flag from a decision made for other work shows on the panel but notifies nobody', async () => {
  addIssue({ id: 140, key: 'PAY-40', summary: 'Rebuild the invoices page' });
  const { decision } = await record({ title: 'Invoices are one document', watchTerms: ['split invoice'], anchors: [{ kind: 'issue', ref: '140', label: 'PAY-40' }] });
  addIssue({ id: 141, key: 'HR-2', summary: 'Explain what a split invoice is to new joiners' });
  addIssue({ id: 142, key: 'PAY-42', summary: 'Offer a split invoice', parent: { id: '140', key: 'PAY-40' } });
  const created = (id) => onIssueEvent({ eventType: 'avi:jira:created:issue', issue: fakeForge.issues.get(String(id)) }, context);
  const before = comments.length;
  await created(141);
  assert.equal(comments.length, before);
  assert.equal((await panel(141, 'HR-2')).items.find((i) => i.decision.id === decision.id).state, 'flagged');
  await created(142);
  assert.equal(comments.length, before + 1);
});
