import api from '@forge/api';

const WORK_ITEM_FIELDS = `
  ... on JiraWorkItem {
    id
    issueId
    key
    summary
    webUrl
    issueType { name }
    status { name statusCategory { key } }
  }`;

// Operation names are prefixed with the app name, as the Teamwork Graph docs ask.
const WORK_CONTEXT_QUERY = `
query precedent_workContext($id: ID!) {
  parents: jiraWorkItemHierarchy(id: $id, kinds: [PARENT], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
  blockers: jiraWorkItemHierarchy(id: $id, kinds: [BLOCKED_BY], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
  linked: jiraWorkItemHierarchy(id: $id, kinds: [LINKED], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
  goals: jiraWorkItemGoals(id: $id, first: 25) { edges { node { ... on AtlassianGoal { id key name url } } } }
}`;

const PARENTS_QUERY = `
query precedent_parents($id: ID!) {
  parents: jiraWorkItemHierarchy(id: $id, kinds: [PARENT], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
}`;

const GOVERNED_WORK_QUERY = `
query precedent_governedWork($id: ID!) {
  children: jiraWorkItemHierarchy(id: $id, kinds: [CHILD], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
  blocked: jiraWorkItemHierarchy(id: $id, kinds: [BLOCKS], first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
}`;

const SPACE_WORK_QUERY = `
query precedent_spaceWork($spaceAri: ID!) {
  items: jiraSpaceWorkItems(spaceAri: $spaceAri, first: 25) { edges { node { ${WORK_ITEM_FIELDS} } } }
}`;

export const issueAri = (cloudId, issueId) => `ari:cloud:jira:${cloudId}:issue/${issueId}`;
export const projectAri = (cloudId, projectId) => `ari:cloud:jira:${cloudId}:project/${projectId}`;

const nodes = (connection) => (connection?.edges || []).map((edge) => edge?.node).filter((node) => node && node.id);

const toWorkItem = (node) => ({
  // issueId is the numeric Jira id; fall back to the tail of the ARI if the field is absent.
  id: String(node.issueId || node.id.split('/').pop()),
  ari: node.id,
  key: node.key || '',
  summary: node.summary || '',
  url: node.webUrl || null,
  type: node.issueType?.name || '',
  status: node.status?.name || '',
  statusCategory: node.status?.statusCategory?.key || '',
});

/**
 * Runs a Teamwork Graph query as the current user. Returns data, or null when the graph is
 * unavailable (missing scope grant, no user context, preview outage) so callers can fall back
 * to plain Jira REST instead of failing the whole request.
 */
async function run(queryText, variables) {
  try {
    const response = await api.asUser().requestTeamworkGraph(queryText, variables);
    const body = await response.json();
    if (body?.errors?.length && !body.data) {
      console.warn('Teamwork Graph returned errors', JSON.stringify(body.errors).slice(0, 500));
      return null;
    }
    // Some relationship kinds can fail on their own; the rest of the answer is still used.
    if (body?.errors?.length) {
      const failed = [...new Set(body.errors.map((e) => `${e?.path?.[0] || 'query'}: ${e?.extensions?.classification || 'error'}`))];
      console.warn('Teamwork Graph answered in part.', failed.join('; '));
    }
    return body?.data || null;
  } catch (error) {
    console.warn('Teamwork Graph request failed', error?.message || error);
    return null;
  }
}

/** What sits directly around a work item in the graph and could hand it a decision. */
export async function workContext(cloudId, issueId) {
  const data = await run(WORK_CONTEXT_QUERY, { id: issueAri(cloudId, issueId) });
  if (!data) return null;
  return {
    parents: nodes(data.parents).map(toWorkItem),
    blockers: nodes(data.blockers).map(toWorkItem),
    linked: nodes(data.linked).map(toWorkItem),
    goals: nodes(data.goals).map((g) => ({ ari: g.id, key: g.key || '', name: g.name || g.key || 'Goal', url: g.url || null })),
  };
}

/** Walks up from a work item, one level at a time, so an initiative-level decision still reaches a subtask. */
export async function ancestorsAbove(cloudId, issueId, levels = 2) {
  const found = [];
  let frontier = [issueAri(cloudId, issueId)];
  for (let level = 0; level < levels && frontier.length; level += 1) {
    const answers = await Promise.all(frontier.slice(0, 3).map((id) => run(PARENTS_QUERY, { id })));
    const above = answers.flatMap((data) => nodes(data?.parents).map(toWorkItem)).filter((item) => !found.some((known) => known.id === item.id));
    found.push(...above);
    frontier = above.map((item) => item.ari);
  }
  return found;
}

/** Work a decision reaches when it is anchored to this work item. */
export async function governedWork(cloudId, issueId) {
  const data = await run(GOVERNED_WORK_QUERY, { id: issueAri(cloudId, issueId) });
  if (!data) return null;
  return { children: nodes(data.children).map(toWorkItem), blocked: nodes(data.blocked).map(toWorkItem) };
}

export async function spaceWork(cloudId, projectId) {
  const data = await run(SPACE_WORK_QUERY, { spaceAri: projectAri(cloudId, projectId) });
  return data ? nodes(data.items).map(toWorkItem) : null;
}

export async function ping() {
  const data = await run('query precedent_ping { echo(myString: "ok") }', {});
  return data?.echo === 'ok';
}
