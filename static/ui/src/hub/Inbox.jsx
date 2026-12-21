import React, { useEffect, useState } from 'react';
import { askAgent, call, notify } from '../api.js';
import { Banner, Button, Empty, Icon, IssueLink, Spinner, ago, usePeople, useResolver } from '../ui.jsx';

const SOURCE = { jira_comment: 'a comment on', jira_issue: 'the description of' };

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Reads the discussions that were there before the app was. Without it the inbox starts out empty. */
function LookBack({ onFound }) {
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([call('projects.list'), call('sample.status').catch(() => ({}))]).then(
      ([{ projects: list }, { scenario }]) => {
        setProjects(list);
        const preferred = list.find((p) => p.key === scenario?.project?.key) || list.find((p) => p.type === 'software') || list[0];
        if (preferred) setProjectId(preferred.id);
      },
      () => setProjects([])
    );
  }, []);

  async function run() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const found = await call('inbox.lookBack', { projectId });
      setResult(found);
      if (found.added) await onFound();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (projects && !projects.length) return null;

  return (
    <div className="card look-back">
      <div className="look-back-text">
        <strong>Find decisions already made</strong>
        <small className="muted">Reads the descriptions and comments of existing work in a space, and queues what reads like a decision.</small>
      </div>
      <div className="inline-form">
        <select value={projectId} disabled={!projects || busy} onChange={(event) => setProjectId(event.target.value)} aria-label="Space to look through">
          {(projects || []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name} ({project.key})
            </option>
          ))}
        </select>
        <Button icon="search" busy={busy} disabled={!projectId} onClick={run}>
          Look through past work
        </Button>
      </div>
      {error ? <p className="field-error">{error}</p> : null}
      {result ? (
        <p className="look-back-result" role="status">
          {result.found
            ? `Read ${plural(result.read, 'work item')} in ${result.project.name} that talk${result.read === 1 ? 's' : ''} about decisions and found ${plural(result.found, 'decision')}, ${result.added ? `${result.added} of them new` : 'none of them new'}.`
            : `Read ${plural(result.read, 'work item')} in ${result.project.name} and found no decisions in the discussions.`}
          {result.more ? ' Older work was not read.' : ''}
        </p>
      ) : null}
    </div>
  );
}

export default function Inbox({ go, canAsk, setInboxCount }) {
  const { data, error, loading, reload } = useResolver('inbox.list');
  const [busy, setBusy] = useState(null);
  const nameOf = usePeople(data ? data.candidates.map((c) => c.author) : []);

  if (loading) return <Spinner label="Loading the inbox" />;
  if (error) return <Banner tone="danger" icon="warning" title="Could not load the inbox" action={<Button onClick={() => reload()}>Retry</Button>}>{error}</Banner>;

  async function foundMore() {
    await reload({ quiet: true });
    call('inbox.list').then(({ candidates }) => setInboxCount(candidates.length), () => {});
  }

  async function dismiss(candidate) {
    setBusy(candidate.id);
    try {
      await call('inbox.resolve', { id: candidate.id, action: 'dismiss' });
      setInboxCount((count) => Math.max(0, count - 1));
      await reload({ quiet: true });
    } catch (failure) {
      notify('Could not dismiss the suggestion', 'error', failure.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section>
      <div className="lede">
        <h2>Decisions hiding in conversations</h2>
        <p>Teams decide things in comment threads and then lose them. Precedent reads new comments and work items for decision language and queues what it finds here. Nothing is recorded until a person confirms it.</p>
      </div>

      <LookBack onFound={foundMore} />

      {data.candidates.length ? (
        <ul className="cards">
          {data.candidates.map((candidate) => (
            <li className="card candidate" key={candidate.id}>
              <div className="candidate-source">
                <Icon name="comment" />
                <span>
                  {nameOf(candidate.author)} in {SOURCE[candidate.sourceType] || 'a discussion on'} {candidate.issueKey ? <IssueLink issueKey={candidate.issueKey} /> : 'a work item'}
                  {candidate.issueSummary ? <span className="muted"> · {candidate.issueSummary}</span> : null}
                </span>
                <small className="muted">{ago(candidate.createdAt)}</small>
              </div>
              <blockquote>{candidate.excerpt}</blockquote>
              <div className="candidate-actions">
                <Button kind="primary" icon="plus" onClick={() => go(`/new/inbox/${candidate.id}`)}>
                  Record as a decision
                </Button>
                {canAsk && candidate.issueKey ? (
                  <Button icon="sparkle" onClick={() => askAgent(`Draft a decision record from the discussion on ${candidate.issueKey}.`)}>
                    Draft with Precedent
                  </Button>
                ) : null}
                <Button kind="subtle" busy={busy === candidate.id} onClick={() => dismiss(candidate)}>
                  Not a decision
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="inbox" title="Inbox zero">
          When someone writes “we decided…”, “going with…” or “Decision:” in a comment or a work item, it lands here for you to confirm.
        </Empty>
      )}
    </section>
  );
}
