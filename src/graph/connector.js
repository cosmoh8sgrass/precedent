import { graph } from '@forge/teamwork-graph';
import { kvs } from '@forge/kvs';
import { listDecisions } from '../db/repo.js';
import { decisionUrl, getSite } from '../site.js';

const CONNECTION_KEY = 'graph:connection';
const BATCH_SIZE = 100;

export const externalId = (decisionId) => `precedent-decision-${decisionId}`;

function toDocument(decision, site) {
  const body = [
    `Decision ${decision.key}: ${decision.title}`,
    `Status: ${decision.status}`,
    '',
    decision.statement,
    decision.rationale ? `\nWhy: ${decision.rationale}` : '',
    decision.alternatives.length
      ? `\nAlternatives considered: ${decision.alternatives.map((a) => `${a.option}${a.reason ? ` (${a.reason})` : ''}`).join('; ')}`
      : '',
    decision.consequences ? `\nConsequences: ${decision.consequences}` : '',
    decision.anchors.length ? `\nApplies to: ${decision.anchors.map((a) => a.label).join(', ')}` : '',
  ]
    .filter((line) => line !== '')
    .join('\n');

  const issueRefs = decision.anchors.filter((a) => a.kind === 'issue').map((a) => String(a.ref));
  const userRef = (accountId) => ({ accountId, externalId: accountId });

  const object = {
    schemaVersion: '2.0',
    id: externalId(decision.id),
    // Last write wins on this number, so it must grow with every change to the decision.
    updateSequenceNumber: Date.parse(decision.updatedAt) || Date.now(),
    displayName: `${decision.key}: ${decision.title}`,
    description: decision.statement.slice(0, 500),
    url: decisionUrl(site, decision.id) || site.baseUrl,
    createdAt: decision.createdAt,
    lastUpdatedAt: decision.updatedAt,
    permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }],
    'atlassian:document': {
      type: { category: 'DOCUMENT' },
      content: { mimeType: 'text/plain', text: body },
      labels: ['decision', decision.status, ...decision.tags].slice(0, 20),
    },
  };
  if (decision.createdBy) object.createdBy = userRef(decision.createdBy);
  if (decision.deciders.length) object.owners = decision.deciders.map(userRef);
  // This association is what makes a decision show up as linked context on the work item.
  if (issueRefs.length) object.associations = { lastUpdatedAt: decision.updatedAt, set: [{ associationType: 'issueIdOrKeys', values: issueRefs }] };
  return object;
}

export async function getConnection() {
  return (await kvs.get(CONNECTION_KEY)) || null;
}

export async function connectionStatus() {
  const connection = await getConnection();
  return {
    connected: Boolean(connection?.connectionId),
    name: connection?.name || null,
    lastSyncAt: connection?.lastSyncAt || null,
    lastSyncCount: connection?.lastSyncCount ?? null,
    lastError: connection?.lastError || null,
  };
}

/** Pushes decisions into the Teamwork Graph. A no-op until an admin connects the connector. */
export async function pushDecisions(decisions) {
  const connection = await getConnection();
  if (!connection?.connectionId || !decisions.length) return { pushed: 0, connected: Boolean(connection?.connectionId) };
  const site = await getSite();
  if (!site.baseUrl) return { pushed: 0, connected: true, error: 'Site URL not known yet' };

  let pushed = 0;
  let lastError = null;
  for (let start = 0; start < decisions.length; start += BATCH_SIZE) {
    const objects = decisions.slice(start, start + BATCH_SIZE).map((d) => toDocument(d, site));
    try {
      const response = await graph.setObjects({ objects, connectionId: connection.connectionId });
      if (response.success) {
        pushed += response.results?.accepted?.length ?? objects.length;
        const rejected = response.results?.rejected || [];
        if (rejected.length) lastError = JSON.stringify(rejected[0]).slice(0, 400);
      } else {
        lastError = String(response.error || 'setObjects failed').slice(0, 400);
      }
    } catch (error) {
      lastError = String(error?.message || error).slice(0, 400);
    }
  }
  if (lastError) console.warn('Teamwork Graph ingestion problem:', lastError);
  await kvs.set(CONNECTION_KEY, { ...connection, lastSyncAt: new Date().toISOString(), lastSyncCount: pushed, lastError });
  return { pushed, connected: true, error: lastError };
}

export async function removeDecisions(ids) {
  const connection = await getConnection();
  if (!connection?.connectionId || !ids.length) return;
  try {
    await graph.deleteObjectsByExternalId({
      objectType: 'atlassian:document',
      externalIds: ids.map(externalId),
      connectionId: connection.connectionId,
    });
  } catch (error) {
    console.warn('Could not remove decisions from Teamwork Graph', error?.message || error);
  }
}

export async function syncAll() {
  return pushDecisions(await listDecisions());
}

/** Called by Atlassian when an admin connects, edits or disconnects the connector. */
export async function onConnectionChange(request) {
  const change = request?.body || request || {};
  const { action, connectionId, name } = change;
  try {
    if (action === 'DELETED') {
      // Atlassian deletes the ingested objects itself; we only forget the connection.
      await kvs.delete(CONNECTION_KEY);
    } else if (connectionId) {
      await kvs.set(CONNECTION_KEY, { connectionId, name: name || 'Precedent', connectedAt: new Date().toISOString() });
      await syncAll();
    }
    return { success: true, message: `Connection ${action} handled` };
  } catch (error) {
    console.error('Connection change failed', error?.message || error);
    return { success: false, message: 'Connection change failed' };
  }
}
