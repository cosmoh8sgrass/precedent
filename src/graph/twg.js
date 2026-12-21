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

const SPACE_TEAMS_QUERY = `
query precedent_spaceTeams($spaceAri: ID!) {
  teams: atlassianTeamsBySpace(spaceAri: $spaceAri, first: 25) { edges { node { ... on AtlassianTeam { id displayName } } } }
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
    return body?.data || null;
  } catch (error) {
    console.warn('Teamwork Graph request failed', error?.message || error);
    return null;
  }
}

/** Everything upstream of a work item that could hand it a decision. */
export async function workContext(cloudId, issueId) {
  const data = await run(WORK_CONTEXT_QUERY, { id: issueAri(cloudId, issueId) });
  if (!data) return null;
  const parents = nodes(data.parents).map(toWorkItem);

  // The hierarchy query returns one level; walk up so an initiative-level decision still reaches a subtask.
  const ancestors = [...parents];
  let frontier = parents;
  for (let depth = 0; depth < 2 && frontier.length; depth += 1) {
    const next = [];
    for (const item of frontier.slice(0, 3)) {
      const more = await run(PARENTS_QUERY, { id: item.ari });
      for (const node of nodes(more?.parents)) {
        const parent = toWorkItem(node);
        if (!ancestors.some((a) => a.id === parent.id)) {
          ancestors.push(parent);
          next.push(parent);
        }
      }
    }
    frontier = next;
  }

  return {
    ancestors,
    blockers: nodes(data.blockers).map(toWorkItem),
    linked: nodes(data.linked).map(toWorkItem),
    goals: nodes(data.goals).map((g) => ({ ari: g.id, key: g.key || '', name: g.name || g.key || 'Goal', url: g.url || null })),
  };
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

export async function spaceTeams(cloudId, projectId) {
  const data = await run(SPACE_TEAMS_QUERY, { spaceAri: projectAri(cloudId, projectId) });
  return data ? nodes(data.teams).map((t) => ({ ari: t.id, name: t.displayName || 'Team' })) : null;
}

export async function ping() {
  const data = await run('query precedent_ping { echo(myString: "ok") }', {});
  return data?.echo === 'ok';
}
