import test from 'node:test';
import assert from 'node:assert/strict';
import { callerOf } from '../src/util/caller.js';

// Shapes as Forge sends them, copied from production logs with the values changed.
const jira = { issueKey: 'PAY-1', projectKey: 'PAY' };

test('a chat opened from the decision hub is the agent, though no work item comes with it', () => {
  assert.equal(callerOf({ context: { agentId: 'a1', accountId: 'u1', cloudId: 'c1', moduleKey: 'log-check' } }), 'agent');
});

test('a chat on a work item is the agent', () => {
  assert.equal(callerOf({ context: { agentId: 'a1', jira, cloudId: 'c1', moduleKey: 'log-check' } }), 'agent');
});

test('a call over MCP is an outside agent', () => {
  assert.equal(callerOf({ context: { cloudId: 'c1', moduleKey: 'log-check', userAccess: { enabled: true, hasAccess: true } } }), 'mcp');
});
