import React, { useState } from 'react';
import { askAgent, call, notify, openInNewTab, searchUrl } from '../api.js';
import { AnchorChip, Banner, Button, Icon, IssueLink, Lozenge, Person, Spinner, StatusLozenge, Term, VerdictLozenge, ago, daysAgo, fullDate, useAskAndWatch, usePeople, useResolver } from '../ui.jsx';

const SOURCE_LABEL = {
  manual: 'Recorded by hand',
  agent: 'Recorded by the Precedent agent',
  mcp: 'Recorded by a coding agent over MCP',
  jira_comment: 'Captured from a comment',
  jira_issue: 'Captured from a work item',
  sample: 'Sample data',
};
const CHECK_SOURCE = { rule: 'Watch term', agent: 'Precedent agent', user: 'A person', mcp: 'Coding agent (MCP)' };
const STATUS_CATEGORY_TONE = { done: 'success', indeterminate: 'info', new: 'neutral' };

function describeEvent(event, nameOf) {
  const who = nameOf(event.actor);
  const d = event.detail || {};
  switch (event.type) {
    case 'created':
      return d.supersedes ? `${who} recorded this to replace ${d.supersedes}` : `${who} recorded this decision`;
    case 'updated':
      return `${who} edited ${(d.fields || []).length ? d.fields.join(', ') : 'the decision'}`;
    case 'status_changed':
      return `${who} changed status from ${d.from} to ${d.to}`;
    case 'superseded':
      return `${who} superseded this with ${d.by}`;
    case 'flagged':
      return `Flagged on ${d.issueKey} for mentioning ${(d.terms || []).map((t) => `“${t}”`).join(', ')}`;
    case 'swept':
      return `Open work was checked and ${d.flagged} item${d.flagged === 1 ? '' : 's'} flagged`;
    case 'checked':
      return `${who} marked ${d.issueKey} as ${d.verdict}`;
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

function Reach({ reach, checks }) {
  const verdictByIssue = new Map();
  for (const check of [...checks].reverse()) verdictByIssue.set(String(check.issueId), check.verdict);
  const groups = reach.groups.filter((g) => g.anchor.kind !== 'global');
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  const everyone = reach.groups.some((g) => g.anchor.kind === 'global');

  return (
    <section className="block">
      <div className="block-head">
        <h3>
          <Icon name="graph" />
          Work this decision governs
        </h3>
        {reach.source ? (
          <span className={`source source-${reach.source === 'jira' ? 'jira' : 'teamwork-graph'}`} title="Where the work below was read from">
            {{ 'teamwork-graph': 'From the Teamwork Graph', mixed: 'From the Teamwork Graph and Jira' }[reach.source] || 'From Jira'}
          </span>
        ) : null}
      </div>
      {everyone ? <p className="muted">Applies to everyone, so it is shown on every work item. Watch terms decide where it raises a flag.</p> : null}
      {groups.map((group) => (
        <div className="reach-group" key={`${group.anchor.kind}:${group.anchor.ref}`}>
          <div className="reach-anchor">
            <AnchorChip anchor={group.anchor} />
            <span className="muted">
              {group.items.length ? `hands this decision to ${group.items.length} work item${group.items.length > 1 ? 's' : ''}` : 'no work underneath it yet'}
            </span>
          </div>
          {group.items.length ? (
            <ul className="reach-items">
              {group.items.map((item) => (
                <li key={`${item.id}:${item.relation}`}>
                  <span className="reach-branch" />
                  <IssueLink issueKey={item.key} />
                  <span className="reach-summary">{item.summary}</span>
                  <span className="muted reach-relation">{item.relation}</span>
                  {verdictByIssue.has(String(item.id)) ? <VerdictLozenge verdict={verdictByIssue.get(String(item.id))} /> : null}
                  {item.status ? <Lozenge tone={STATUS_CATEGORY_TONE[item.statusCategory] || 'neutral'}>{item.status}</Lozenge> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      {!everyone && !total && !groups.length ? <p className="muted">This decision has no scope yet. Edit it to say what it applies to.</p> : null}
    </section>
  );
}

export default function Decision({ id, go, canAsk }) {
  const { data, error, loading, reload } = useResolver('decisions.get', { id }, [id]);
  const onAsk = useAskAndWatch(reload);
  const [busy, setBusy] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameOf = usePeople(data ? [...data.decision.deciders, data.decision.createdBy, ...data.events.map((e) => e.actor), ...data.checks.map((c) => c.actor)] : []);

  if (loading) return <Spinner label="Loading decision" />;
  if (error) {
    return (
      <Banner tone="danger" icon="warning" title="Could not open this decision" action={<Button onClick={() => go('/')}>Back to decisions</Button>}>
        {error}
      </Banner>
    );
  }

  const { decision, lineage, checks, events, reach } = data;
  const superseded = decision.status === 'superseded';
  const successor = lineage.later[0];

  async function setStatus(status, message) {
    setBusy(status);
    try {
      await call('decisions.save', { id, decision: { status } });
      notify(message);
      await reload({ quiet: true });
    } catch (failure) {
      notify('Could not update the decision', 'error', failure.message);
    } finally {
      setBusy(null);
    }
  }

  async function checkOpenWork() {
    setBusy('open-work');
    try {
      const { found, flagged } = await call('openWork.check', { id });
      notify(
        flagged ? `${flagged} open work item${flagged > 1 ? 's' : ''} flagged for review` : found ? 'Nothing new in open work' : 'No open work mentions the watch terms',
        'success',
        !flagged && found ? `${found} open work item${found > 1 ? 's mention' : ' mentions'} a watch term, and ${found > 1 ? 'all are' : 'it is'} already listed.` : undefined
      );
      await reload({ quiet: true });
    } catch (failure) {
      notify('Could not check open work', 'error', failure.message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    try {
      await call('decisions.delete', { id });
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
  const openChecks = [...standing.values()].filter((c) => c.verdict === 'flagged' || c.verdict === 'conflicts');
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
              <Button icon="edit" onClick={() => go(`/decision/${id}/edit`)}>
                Edit
              </Button>
              <Button icon="swap" onClick={() => go(`/decision/${id}/supersede`)}>
                Supersede
              </Button>
            </>
          ) : null}
        </div>
      </header>

      {superseded && successor ? (
        <Banner tone="warning" icon="lineage" title="This decision is no longer in force" action={<Button onClick={() => go(`/decision/${successor.id}`)}>Open {successor.key}</Button>}>
          It was replaced by {successor.key}: {successor.title}
        </Banner>
      ) : null}
      {decision.status === 'proposed' ? (
        <Banner tone="info" icon="clock" title="Proposed, not yet agreed" action={<Button kind="primary" busy={busy === 'accepted'} onClick={() => setStatus('accepted', `${decision.key} accepted`)}>Accept decision</Button>}>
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
              <Button icon="sparkle" onClick={() => onAsk(checkPrompt(decision, unjudged))}>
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

          <Reach reach={reach} checks={checks} />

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
            ) : (
              <p className="muted">No work has been checked against this decision yet.</p>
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
          </section>

          <Lineage lineage={lineage} current={decision} go={go} />

          <section className="side-block">
            <h3>
              <Icon name="clock" />
              Activity
            </h3>
            <ul className="activity">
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
              <Button kind="subtle" busy={busy === 'retired'} onClick={() => setStatus('retired', `${decision.key} retired`)}>
                Retire decision
              </Button>
            ) : null}
            {decision.status === 'retired' ? (
              <Button kind="subtle" busy={busy === 'accepted'} onClick={() => setStatus('accepted', `${decision.key} is in force again`)}>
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
