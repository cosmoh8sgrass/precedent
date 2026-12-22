import React, { useMemo, useState } from 'react';
import { decisionsInNotes } from '../../../../src/engine/notes.js';
import { askAgent, notify } from '../api.js';
import { change, edit, useResolver } from '../store.js';
import { Banner, Button, Empty, Icon, IssueLink, Skeleton, ago, usePeople } from '../ui.jsx';
import { startFrom } from './Editor.jsx';

const SOURCE = { jira_comment: 'a comment on', jira_issue: 'the description of' };

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Reads the discussions that were there before the app was. Without it the inbox starts out empty. */
function LookBack() {
  const { data } = useResolver('projects.list');
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const projects = data?.projects;
  const projectId = chosen || data?.suggested || '';

  async function run() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await change('inbox.lookBack', { projectId }));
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
        <select value={projectId} disabled={!projects || busy} onChange={(event) => setChosen(event.target.value)} aria-label="Space to look through">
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
            ? `Read ${plural(result.read, 'work item')} in ${result.project.name} that talk${result.read === 1 ? 's' : ''} about decisions and found ${plural(result.found, 'decision')}, ${result.added ? result.found === 1 ? 'which is new' : `${result.added} of them new` : result.found === 1 ? 'which was already known' : 'none of them new'}.`
            : `Read ${plural(result.read, 'work item')} in ${result.project.name} and found no decisions in the discussions.`}
          {result.more ? ' Older work was not read.' : ''}
        </p>
      ) : null}
    </div>
  );
}

// Kept while the app is open, so that recording one decision does not lose the others.
let pasted = '';

/** Decisions that were never in Jira. The text is read in the browser and goes nowhere. */
function FromNotes({ decisions, go }) {
  const [text, setText] = useState(pasted);
  const drafts = useMemo(() => decisionsInNotes(text), [text]);
  const update = (value) => {
    pasted = value;
    setText(value);
  };
  const recorded = (draft) => decisions.find((d) => d.statement === draft.statement);

  async function open(files) {
    const texts = await Promise.all([...files].map((file) => file.text()));
    update(texts.join('\n\n'));
  }

  return (
    <div className="card notes">
      <div className="look-back-text">
        <strong>Bring in decisions from anywhere else</strong>
        <small className="muted">Paste meeting notes, a Confluence page or a chat, or open decision records kept as files. The text stays in your browser; only what you record is saved.</small>
      </div>
      <textarea value={text} onChange={(event) => update(event.target.value)} rows={text ? 6 : 2} placeholder="Ana: we decided to keep card data out of our systems, because…" aria-label="Notes to look through" />
      <div className="notes-foot">
        <span role="status">
          {drafts.length ? <strong>{plural(drafts.length, 'decision')} found</strong> : text.trim() ? <span className="muted">Nothing here reads like a decision yet.</span> : null}
        </span>
        <label className="btn btn-default file-button">
          <Icon name="plus" />
          Open files
          <input
            type="file"
            multiple
            accept=".md,.markdown,.txt,.adoc,.rst"
            onChange={(event) => {
              open(event.target.files);
              event.target.value = '';
            }}
          />
        </label>
      </div>
      {drafts.length ? (
        <ul className="notes-found">
          {drafts.map((draft) => {
            const known = recorded(draft);
            return (
              <li key={draft.statement}>
                <div>
                  <strong>{draft.title}</strong>
                  {draft.rationale ? <span className="muted">Why: {draft.rationale}</span> : null}
                  {draft.alternatives.length ? <span className="muted">Instead of: {draft.alternatives.map((a) => a.option).join(', ')}</span> : null}
                </div>
                {known ? (
                  <Button kind="subtle" icon="check" onClick={() => go(`/decision/${known.id}`)}>
                    {known.key}
                  </Button>
                ) : (
                  <Button
                    icon="plus"
                    onClick={() => {
                      startFrom(draft);
                      go('/new/inbox');
                    }}
                  >
                    Record
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export default function Inbox({ hub, go, canAsk }) {
  const { data, error, loading, reload } = useResolver('inbox.list');
  const nameOf = usePeople(data ? data.candidates.map((c) => c.author) : []);

  if (error) return <Banner tone="danger" icon="warning" title="Could not load the inbox" action={<Button onClick={reload}>Retry</Button>}>{error}</Banner>;

  async function dismiss(candidate) {
    try {
      await change('inbox.resolve', { id: candidate.id, action: 'dismiss' }, () => {
        const undoList = edit('inbox.list', undefined, ({ candidates }) => ({ candidates: candidates.filter((c) => c.id !== candidate.id) }));
        const undoCount = edit('hub.load', undefined, (hub) => ({ ...hub, inbox: Math.max(0, hub.inbox - 1) }));
        return () => [undoList, undoCount].forEach((undo) => undo());
      });
    } catch (failure) {
      notify('Could not dismiss the suggestion', 'error', failure.message);
    }
  }

  return (
    <section>
      <div className="lede">
        <h2>Decisions hiding in conversations</h2>
        <p>Teams decide things in comment threads and then lose them. Precedent reads new comments and work items for decision language and queues what it finds here. Nothing is recorded until a person confirms it.</p>
      </div>

      <LookBack />
      <FromNotes decisions={hub.list.decisions} go={go} />

      {loading ? (
        <Skeleton rows={2} className="skeleton-cards" />
      ) : data.candidates.length ? (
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
                <Button kind="subtle" onClick={() => dismiss(candidate)}>
                  Not a decision
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="inbox" title="Inbox zero">
          When someone writes “we decided…”, “we’re going with…” or “Decision:” in a comment or a work item, it lands here for you to confirm.
        </Empty>
      )}
    </section>
  );
}
