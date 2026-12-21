import React, { useState } from 'react';
import { askAgent, call, notify } from '../api.js';
import { Banner, Button, Empty, Icon, IssueLink, Spinner, ago, usePeople, useResolver } from '../ui.jsx';

const SOURCE = { jira_comment: 'a comment on', jira_issue: 'the description of' };

export default function Inbox({ go, canAsk, setInboxCount }) {
  const { data, error, loading, reload } = useResolver('inbox.list');
  const [busy, setBusy] = useState(null);
  const nameOf = usePeople(data ? data.candidates.map((c) => c.author) : []);

  if (loading) return <Spinner label="Loading the inbox" />;
  if (error) return <Banner tone="danger" icon="warning" title="Could not load the inbox" action={<Button onClick={() => reload()}>Retry</Button>}>{error}</Banner>;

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
