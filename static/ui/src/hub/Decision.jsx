import React, { useState } from 'react';
import { askAgent, notify, openInNewTab, searchUrl } from '../api.js';
import { change, edit, prefetch, useResolver } from '../store.js';
import { AlsoWatched, AnchorChip, Banner, Button, Icon, IssueLink, Lozenge, Person, Skeleton, StatusLozenge, Term, VerdictLozenge, ago, daysAgo, fullDate, usePeople } from '../ui.jsx';
import { ACTIVE_STATUSES } from '../../../../src/engine/pressure.js';
import { lineageOf } from '../../../../src/engine/lineage.js';
import { watchRecord } from '../../../../src/engine/terms.js';
import ReachMap from './ReachMap.jsx';

const SOURCE_LABEL = {
  manual: 'Recorded by hand',
  agent: 'Recorded by the Precedent agent',
  mcp: 'Recorded by a coding agent over MCP',
  jira_comment: 'Captured from a comment',
  jira_issue: 'Captured from a work item',
  sample: 'Sample data',
};
const FIELD = { title: 'the title', statement: 'what was decided', rationale: 'the reason', alternatives: 'the alternatives', consequences: 'the consequences', watchTerms: 'the watch terms', anchors: 'what it applies to', reviewBy: 'the review date', decidedAt: 'the decision date' };
const MARKED = { conflicts: 'going against this', complies: 'following this', acknowledged: 'seen', dismissed: 'not relevant' };
const CHECK_SOURCE = { rule: 'Watch term', agent: 'Precedent agent', user: 'A person', mcp: 'Coding agent (MCP)' };

function describeEvent(event, nameOf) {
  const who = nameOf(event.actor);
  const d = event.detail || {};
  switch (event.type) {
    case 'created':
      return d.supersedes ? `${who} recorded this to replace ${d.supersedes}` : `${who} recorded this decision`;
    case 'updated':
      return `${who} edited ${(d.fields || []).length ? d.fields.map((field) => FIELD[field] || field).join(', ') : 'the decision'}`;
    case 'status_changed':
      return `${who} changed status from ${d.from} to ${d.to}`;
    case 'superseded':
      return `${who} superseded this with ${d.by}`;
    case 'flagged':
      return `Flagged on ${d.issueKey} for mentioning ${(d.terms || []).map((t) => `“${t}”`).join(', ')}`;
    case 'swept':
      return `Open work was checked and ${d.flagged} item${d.flagged === 1 ? '' : 's'} flagged`;
    case 'taught':
      return `${who} added ${d.terms.map((t) => `“${t}”`).join(', ')} to the watch terms${d.from ? `, learned from ${d.from}` : ''}`;
    case 'checked':
      return `${who} marked ${d.issueKey} as ${MARKED[d.verdict] || d.verdict}`;
    default:
      return event.type;
  }
}

// Enough to clear a normal backlog in one go, few enough that each work item is read properly.
const AGENT_BATCH = 5;

const checkPrompt = (decision, checks) =>
  checks.length > 1
    ? `Check these work items against ${decision.key} only, one by one, and log a verdict for each: ${checks.slice(0, AGENT_BATCH).map((c) => c.issueKey).join(', ')}.`
    : `Check ${checks[0].issueKey} against ${decision.key} only, and log your verdict.`;

function Lineage({ lineage, current, go }) {
  if (!lineage.earlier.length && !lineage.later.length) return null;
  const steps = [...lineage.earlier.map((d) => ({ ...d, where: 'earlier' })), { ...current, where: 'current' }, ...lineage.later.map((d) => ({ ...d, where: 'later' }))];
  return (
    <section className="side-block">
      <h3>
        <Icon name="lineage" />
        How this decision evolved
      </h3>
      <ol className="lineage">
        {steps.map((step) => (
          <li key={step.id} className={`lineage-step lineage-${step.where}`}>
            <span className="lineage-dot" />
            {step.where === 'current' ? (
              <div className="lineage-card">
                <span className="row-key">{step.key}</span> <strong>This decision</strong>
                <small>{fullDate(step.decidedAt)}</small>
              </div>
            ) : (
              <button type="button" className="lineage-card lineage-link" onClick={() => go(`/decision/${step.id}`)}>
                <span className="row-key">{step.key}</span> {step.title}
                <small>
                  {fullDate(step.decidedAt)} · {step.status}
                </small>
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const REACH_SOURCE = { 'teamwork-graph': 'From the Teamwork Graph', mixed: 'From the Teamwork Graph and Jira', jira: 'From Jira' };

function Reach({ decision, reach, standing }) {
  return (
    <section className="block">
      <div className="block-head">
        <h3>
          <Icon name="graph" />
          Work this decision governs
        </h3>
        {reach?.source ? (
          <span className={`source source-${reach.source === 'jira' ? 'jira' : 'teamwork-graph'}`} title="Where the work below was read from">
            {REACH_SOURCE[reach.source]}
          </span>
        ) : null}
      </div>
      {decision.anchors.length ? <ReachMap decision={decision} reach={reach} standing={standing} /> : <p className="muted">This decision has no scope yet. Edit it to say what it applies to.</p>}
    </section>
  );
}

/** What the flags so far say about the choice of words. */
function WatchRecord({ decision, checks, events, canAsk, onStop, onAdd }) {
  const { noisy, missed: unseen } = watchRecord(checks);
  const learnedFrom = events.filter((e) => e.type === 'taught').map((e) => e.detail.from);
  const missed = unseen.filter((key) => !learnedFrom.includes(key));
  const teach = `${missed.slice(0, 3).join(', ')} went against ${decision.key}, but no watch term gave that away. Read ${missed.length > 1 ? 'them' : 'it'}, suggest short phrases that would have, and add the ones I agree to.`;
  // Names that came in through a family were never typed, so there is nothing to take off the list.
  return (
    <>
      {noisy.filter(({ term }) => decision.watchTerms.includes(term)).map(({ term, cleared }) => (
        <div className="watch-note" key={term}>
          “{term}” was flagged {cleared} times and never went against this.{' '}
          <button type="button" className="text-link" onClick={() => onStop(term)}>
            Stop watching it
          </button>
        </div>
      ))}
      {missed.length ? (
        <div className="watch-note">
          {missed.slice(0, 3).map((key, index) => (
            <span key={key}>
              {index ? ', ' : ''}
              <IssueLink issueKey={key} />
            </span>
          ))}{' '}
          went against this without a watched word.{' '}
          <button type="button" className="text-link" onClick={canAsk ? () => askAgent(teach) : onAdd}>
            {canAsk ? 'Teach it the words' : 'Add a word'}
          </button>
        </div>
      ) : null}
    </>
  );
}

export default function Decision({ hub, id, go, canAsk }) {
  const { data: detail, error, reload } = useResolver('decisions.get', { id });
  const { data: reach } = useResolver('decisions.reach', { id });
  const [busy, setBusy] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The list already has the decision itself. Its history and the work it reaches follow.
  const decision = hub.list.decisions.find((d) => d.id === id) || detail?.decision;
  const checks = detail?.checks || [];
  const events = detail?.events || [];
  const nameOf = usePeople(decision ? [...decision.deciders, decision.createdBy, ...events.map((e) => e.actor)] : []);

  if (!decision) {
    if (!error) return <Skeleton rows={6} className="skeleton-cards" />;
    return (
      <Banner tone="danger" icon="warning" title="Could not open this decision" action={<Button onClick={() => go('/')}>Back to decisions</Button>}>
        {error}
      </Banner>
    );
  }

  const lineage = lineageOf(decision, hub.list.decisions);
  const superseded = decision.status === 'superseded';
  const successor = lineage.later[0];

  async function setStatus(status, message) {
    try {
      await change('decisions.save', { id, decision: { status } }, () =>
        edit('hub.load', undefined, (known) => ({
          ...known,
          list: { ...known.list, decisions: known.list.decisions.map((d) => (d.id === id ? { ...d, status } : d)) },
        }))
      );
      notify(message);
    } catch (failure) {
      notify('Could not update the decision', 'error', failure.message);
    }
  }

  async function stopWatching(term) {
    try {
      await change('decisions.save', { id, decision: { watchTerms: decision.watchTerms.filter((t) => t !== term) } });
      notify(`${decision.key} no longer watches for “${term}”`);
    } catch (failure) {
      notify('Could not update the decision', 'error', failure.message);
    }
  }

  async function checkOpenWork() {
    setBusy('open-work');
    try {
      const { found, flagged } = await change('openWork.check', { id });
      notify(
        flagged ? `${flagged} open work item${flagged > 1 ? 's' : ''} flagged for review` : found ? 'Nothing new in open work' : 'No open work mentions the watch terms',
        'success',
        !flagged && found ? `${found} open work item${found > 1 ? 's mention' : ' mentions'} a watch term, and ${found > 1 ? 'all are' : 'it is'} already listed.` : undefined
      );
    } catch (failure) {
      notify('Could not check open work', 'error', failure.message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    try {
      await change('decisions.delete', { id });
      notify(`${decision.key} deleted`);
      go('/');
    } catch (failure) {
      notify('Could not delete the decision', 'error', failure.message);
      setBusy(null);
    }
  }

  // Checks arrive newest first, so the first one seen for a work item is where it stands now.
  const standing = new Map();
  for (const check of checks) if (!standing.has(String(check.issueId))) standing.set(String(check.issueId), check);
  const inForce = ACTIVE_STATUSES.includes(decision.status);
  const openChecks = inForce ? [...standing.values()].filter((c) => c.verdict === 'flagged' || c.verdict === 'conflicts') : [];
  const unjudged = openChecks.filter((c) => c.verdict === 'flagged');

  return (
    <article className="detail">
      <button type="button" className="crumb" onClick={() => go('/')}>
        <Icon name="back" />
        All decisions
      </button>

      <header className="detail-head">
        <div>
          <div className="detail-kicker">
            <span className="row-key">{decision.key}</span>
            <StatusLozenge status={decision.status} />
            {decision.reviewDue ? <Lozenge tone="warning">Review due</Lozenge> : null}
            {decision.isSample ? <Lozenge tone="discovery">Sample</Lozenge> : null}
          </div>
          <h2>{decision.title}</h2>
        </div>
        <div className="detail-actions">
          {canAsk ? (
            <Button icon="sparkle" onClick={() => askAgent(`Explain decision ${decision.key}: what it means in practice, why it was made, and which current work it affects.`)}>
              Ask Precedent
            </Button>
          ) : null}
          {!superseded ? (
            <>
              <Button icon="edit" onPointerEnter={() => prefetch('decisions.get', { id })} onClick={() => go(`/decision/${id}/edit`)}>
                Edit
              </Button>
              <Button icon="swap" onClick={() => go(`/decision/${id}/supersede`)}>
                Supersede
              </Button>
            </>
          ) : null}
        </div>
      </header>

      {error ? (
        <Banner tone="danger" icon="warning" title="Could not load the checks and activity" action={<Button onClick={reload}>Try again</Button>}>
          {error}
        </Banner>
      ) : null}
      {superseded && successor ? (
        <Banner tone="warning" icon="lineage" title="This decision is no longer in force" action={<Button onClick={() => go(`/decision/${successor.id}`)}>Open {successor.key}</Button>}>
          It was replaced by {successor.key}: {successor.title}
        </Banner>
      ) : null}
      {decision.status === 'proposed' ? (
        <Banner tone="info" icon="clock" title="Proposed, not yet agreed" action={<Button kind="primary" onClick={() => setStatus('accepted', `${decision.key} accepted`)}>Accept decision</Button>}>
          It already shows on the work it would govern, marked as a proposal.
        </Banner>
      ) : null}
      {decision.reviewDue ? (
        <Banner tone="warning" icon="clock" title={`Review was due ${daysAgo(decision.reviewBy)}`}>
          Check that this still holds. Edit it to set a new review date, or supersede it if the team has moved on.
        </Banner>
      ) : null}
      {openChecks.length ? (
        <Banner
          tone={openChecks.some((c) => c.verdict === 'conflicts') ? 'danger' : 'warning'}
          icon="conflict"
          title={unjudged.length ? `${openChecks.length} work item${openChecks.length > 1 ? 's' : ''} may go against this decision` : openChecks.length > 1 ? `${openChecks.length} work items go against this decision` : '1 work item goes against this decision'}
          action={
            canAsk && unjudged.length ? (
              <Button icon="sparkle" onClick={() => askAgent(checkPrompt(decision, unjudged))}>
                {unjudged.length > 1 ? `Have the agent check ${Math.min(unjudged.length, AGENT_BATCH)}` : 'Have the agent check it'}
              </Button>
            ) : null
          }
        >
          {openChecks.slice(0, 4).map((check, index) => (
            <span key={check.id}>
              {index ? ', ' : ''}
              <IssueLink issueKey={check.issueKey} />
            </span>
          ))}
        </Banner>
      ) : null}

      <div className="detail-grid">
        <div className="detail-main">
          <section className="block statement">
            <h3>Decision</h3>
            <p>{decision.statement}</p>
          </section>

          {decision.rationale ? (
            <section className="block">
              <h3>Why</h3>
              <p>{decision.rationale}</p>
            </section>
          ) : null}

          {decision.alternatives.length ? (
            <section className="block">
              <h3>Alternatives considered</h3>
              <ul className="alternatives">
                {decision.alternatives.map((alternative) => (
                  <li key={alternative.option}>
                    <strong>{alternative.option}</strong>
                    {alternative.reason ? <span>Rejected: {alternative.reason}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {decision.consequences ? (
            <section className="block">
              <h3>Consequences</h3>
              <p>{decision.consequences}</p>
            </section>
          ) : null}

          <Reach decision={decision} reach={reach} standing={standing} />

          <section className="block">
            <div className="block-head">
              <h3>
                <Icon name="check" />
                Checks against this decision
              </h3>
              <div className="block-actions">
                {checks.length && ['accepted', 'proposed'].includes(decision.status) ? (
                  <Button kind="subtle" icon="external" onClick={() => openInNewTab(searchUrl(`precedentDecision = "${decision.key}" ORDER BY updated DESC`))}>
                    Open in Jira search
                  </Button>
                ) : null}
                {decision.watchTerms.length && ['accepted', 'proposed'].includes(decision.status) ? (
                  <Button icon="search" busy={busy === 'open-work'} onClick={checkOpenWork}>
                    Check open work
                  </Button>
                ) : null}
              </div>
            </div>
            {checks.length ? (
              <ul className="checks">
                {checks.map((check) => (
                  <li key={check.id}>
                    <VerdictLozenge verdict={check.verdict} />
                    <div className="check-body">
                      <div>
                        <IssueLink issueKey={check.issueKey} /> <span>{check.issueSummary}</span>
                      </div>
                      {check.explanation ? <p>{check.explanation}</p> : null}
                      <small className="muted">
                        {CHECK_SOURCE[check.source] || check.source} · {ago(check.createdAt)}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : detail ? (
              <p className="muted">No work has been checked against this decision yet.</p>
            ) : (
              error ? null : <Skeleton rows={2} />
            )}
          </section>
        </div>

        <aside className="detail-side">
          <section className="side-block">
            <dl className="facts">
              <dt>Decided</dt>
              <dd>
                {fullDate(decision.decidedAt)} <span className="muted">({daysAgo(decision.decidedAt)})</span>
              </dd>
              {decision.deciders.length ? (
                <>
                  <dt>Decided by</dt>
                  <dd className="people">
                    {decision.deciders.map((personId) => (
                      <Person key={personId} id={personId} nameOf={nameOf} />
                    ))}
                  </dd>
                </>
              ) : null}
              <dt>Review by</dt>
              <dd>{decision.reviewBy ? fullDate(decision.reviewBy) : <span className="muted">No review date</span>}</dd>
              <dt>Source</dt>
              <dd>{SOURCE_LABEL[decision.sourceType] || decision.sourceType}</dd>
            </dl>
          </section>

          <section className="side-block">
            <h3>
              <Icon name="graph" />
              Applies to
            </h3>
            <div className="chips">
              {decision.anchors.map((anchor) => (
                <AnchorChip key={`${anchor.kind}:${anchor.ref}`} anchor={anchor} />
              ))}
            </div>
            <p className="hint">Everything underneath these in the graph inherits the decision.</p>
          </section>

          <section className="side-block">
            <h3>
              <Icon name="watch" />
              Watch terms
            </h3>
            {decision.watchTerms.length ? (
              <div className="chips">
                {decision.watchTerms.map((term) => (
                  <Term key={term}>{term}</Term>
                ))}
              </div>
            ) : (
              <p className="muted">None. Add some so new work that goes against this decision gets flagged.</p>
            )}
            <AlsoWatched decision={decision} />
            {superseded ? null : <WatchRecord decision={decision} checks={checks} events={events} canAsk={canAsk} onStop={stopWatching} onAdd={() => go(`/decision/${id}/edit`)} />}
          </section>

          <Lineage lineage={lineage} current={decision} go={go} />

          <section className="side-block">
            <h3>
              <Icon name="clock" />
              Activity
            </h3>
            <ul className="activity">
              {detail || error ? null : <Skeleton rows={2} />}
              {events.slice(0, 12).map((event) => (
                <li key={event.id}>
                  <span>{describeEvent(event, nameOf)}</span>
                  <small className="muted">{ago(event.createdAt)}</small>
                </li>
              ))}
            </ul>
          </section>

          <section className="side-block side-danger">
            {decision.status === 'accepted' ? (
              <Button kind="subtle" onClick={() => setStatus('retired', `${decision.key} retired`)}>
                Retire decision
              </Button>
            ) : null}
            {decision.status === 'retired' ? (
              <Button kind="subtle" onClick={() => setStatus('accepted', `${decision.key} is in force again`)}>
                Put back in force
              </Button>
            ) : null}
            {confirmDelete ? (
              <div className="confirm">
                <span>Delete {decision.key} and its history for good?</span>
                <Button kind="danger" busy={busy === 'delete'} onClick={remove}>
                  Delete
                </Button>
                <Button kind="subtle" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </div>
            ) : (
              <Button kind="subtle" icon="trash" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </section>
        </aside>
      </div>
    </article>
  );
}
