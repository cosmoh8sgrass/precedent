import React, { useEffect, useState } from 'react';
import { events, realtime } from '@forge/bridge';
import { reasonFor } from '../../../../src/engine/watch.js';
import { askAgent, hubUrl, notify, openInNewTab, rovoEnabled, setSession } from '../api.js';
import { change, edit, heardOfChange, useResolver } from '../store.js';
import { Banner, Button, Icon, Mark, Skeleton, StateLozenge, StatusLozenge, Term, Via } from '../ui.jsx';

// Decisions that reach a work item through a relationship are the ones people do not expect, so
// they are listed in full. Site-wide and space-wide decisions apply to everything and stay folded.
const INHERITED = ['parent', 'blocker', 'goal', 'linked', 'component', 'label'];
const IN_FORCE = ['applies', 'acknowledged', 'clear'];
const GROUPS = [
  { id: 'attention', title: 'Needs a decision from you', test: (item) => item.state === 'conflict' || item.state === 'flagged' },
  { id: 'checked', title: 'Checked, and in line', test: (item) => item.state === 'clear' },
  { id: 'direct', title: 'Recorded on this work item', test: (item) => IN_FORCE.includes(item.state) && item.via[0].kind === 'direct' },
  { id: 'inherited', title: 'Inherited through the graph', test: (item) => IN_FORCE.includes(item.state) && INHERITED.includes(item.via[0].kind) },
  { id: 'standing', title: 'Standing decisions', folded: true, test: (item) => IN_FORCE.includes(item.state) },
  { id: 'suggested', title: 'Possibly related', test: (item) => item.state === 'suggested' },
];

function summarise(tally) {
  const parts = [];
  if (tally.conflict) parts.push({ tone: 'danger', text: `${tally.conflict} conflict${tally.conflict > 1 ? 's' : ''}` });
  if (tally.flagged) parts.push({ tone: 'warning', text: `${tally.flagged} to review` });
  const inForce = tally.applies + tally.acknowledged + tally.clear;
  if (inForce) parts.push({ tone: 'plain', text: `${inForce} appl${inForce > 1 ? 'y' : 'ies'}` });
  return parts;
}

function Item({ item, issue, canAsk, onCheck }) {
  const [open, setOpen] = useState(item.state === 'conflict' || item.state === 'flagged');
  const { decision, via, state, check, signal, leaving } = item;
  const act = (verdict, explanation) => onCheck(decision, verdict, explanation);

  return (
    <li className={`p-item p-${state}`}>
      <button type="button" className="p-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={open ? 'down' : 'chevron'} size={14} />
        <span className="p-title">
          <span className="row-key">{decision.key}</span> {decision.title}
        </span>
        {decision.status === 'proposed' && state === 'applies' ? <StatusLozenge status="proposed" /> : <StateLozenge state={state} />}
      </button>

      <div className="p-why">
        {via.slice(0, open ? via.length : 1).map((entry) => (
          <Via key={`${entry.kind}:${entry.label}`} via={entry} />
        ))}
        {!open && via.length > 1 ? <span className="muted">+{via.length - 1} more</span> : null}
      </div>

      {open ? (
        <div className="p-body">
          <p className="p-statement">{decision.statement}</p>
          {decision.rationale ? (
            <p className="p-rationale">
              <strong>Why:</strong> {decision.rationale}
            </p>
          ) : null}
          {signal.length && state !== 'clear' ? (
            <p className="p-signal">
              This work item mentions{' '}
              {signal.map((term, index) => (
                <React.Fragment key={term}>
                  {index ? ', ' : ''}
                  <Term hit>{term}</Term>
                  {reasonFor(decision, term) ? ` (${reasonFor(decision, term)})` : null}
                </React.Fragment>
              ))}
              , which this decision watches for.
            </p>
          ) : null}
          {canAsk && state === 'conflict' && !signal.length ? (
            <p className="p-signal">
              No watched word gave this away.{' '}
              <button
                type="button"
                className="text-link"
                onClick={() => askAgent(`${issue.key} goes against ${decision.key}, but no watch term gave it away. Suggest short phrases from ${issue.key} that would have, and add the ones I agree to.`)}
              >
                Teach {decision.key} to catch the next one
              </button>
            </p>
          ) : null}
          {leaving.length && state === 'applies' ? (
            <p className="p-signal">
              Not flagged: it mentions {leaving.map((term) => `“${term}”`).join(', ')}, but to move away from {leaving.length > 1 ? 'them' : 'it'}.
            </p>
          ) : null}
          {check?.explanation && check.source !== 'rule' ? (
            <p className="p-verdict">
              <strong>{check.source === 'agent' ? 'Precedent agent' : check.source === 'mcp' ? 'Coding agent' : 'A person'}:</strong> {check.explanation}
            </p>
          ) : null}
          {decision.status === 'proposed' ? (
            <p className="muted">
              <StatusLozenge status="proposed" /> Not agreed yet. Treat it as the likely direction.
            </p>
          ) : null}

          {canAsk && state === 'flagged' ? (
            <div className="p-actions">
              <Button kind="primary" icon="sparkle" onClick={() => askAgent(`Check ${issue.key} against decision ${decision.key}. Tell me whether it conflicts, and what the ways forward are.`)}>
                Check with Precedent
              </Button>
            </div>
          ) : null}
          {state === 'conflict' ? (
            <div className="p-actions">
              {/* The two honest ways out: change the work and have it judged again, or change the decision. */}
              {canAsk ? (
                <Button kind="primary" icon="sparkle" onClick={() => askAgent(`${issue.key} was changed. Check it against decision ${decision.key} again, as it is written now, and log your verdict.`)}>
                  Check again
                </Button>
              ) : null}
              <Button onClick={() => openInNewTab(hubUrl(`/decision/${decision.id}/supersede`))}>Change the decision</Button>
            </div>
          ) : null}
          {/* The agent's button is the prominent choice; a person's own verdict is a quiet row under it. */}
          <div className="p-own">
            {canAsk && (state === 'flagged' || state === 'conflict') ? <span>Or decide:</span> : null}
            {state === 'flagged' ? (
              <>
                <Button kind="subtle" onClick={() => act('complies', 'This work follows the decision.')}>
                  It complies
                </Button>
                <Button kind="subtle" onClick={() => act('conflicts', 'This work goes against the decision.')}>
                  It conflicts
                </Button>
              </>
            ) : null}
            {state === 'conflict' ? (
              <Button kind="subtle" onClick={() => act('complies', 'The work was changed to follow the decision.')}>
                Work now complies
              </Button>
            ) : null}
            {state === 'clear' ? (
              <Button kind="subtle" onClick={() => act('conflicts', 'This work goes against the decision.')}>
                It conflicts after all
              </Button>
            ) : null}
            {state === 'applies' ? (
              <Button icon="check" onClick={() => act('acknowledged', '')}>
                Got it
              </Button>
            ) : null}
            {state === 'suggested' ? (
              <Button onClick={() => act('acknowledged', 'Marked as relevant from a wording match.')}>
                Relevant
              </Button>
            ) : null}
            {state === 'flagged' || state === 'suggested' ? (
              <Button kind="subtle" onClick={() => act('dismissed', '')}>
                Not relevant
              </Button>
            ) : null}
            {/* Beside three verdicts the word would wrap onto a line of its own. */}
            <Button kind="subtle" icon="external" aria-label={`Open ${decision.key}`} title={`Open ${decision.key}`} onClick={() => openInNewTab(hubUrl(`/decision/${decision.id}`))}>
              {state === 'flagged' ? null : 'Open'}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function ContextLine({ context }) {
  const parts = [];
  if (context.ancestors.length) parts.push(`parent ${context.ancestors.map((a) => a.key).join(' › ')}`);
  if (context.blockers.length) parts.push(`blocked by ${context.blockers.map((b) => b.key).join(', ')}`);
  if (context.linked.length) parts.push(`${context.linked.length} linked`);
  if (context.goals.length) parts.push(`goal ${context.goals.map((g) => g.name).join(', ')}`);
  return (
    <p className="p-context" title="The relationships Precedent followed to find decisions this work item inherits">
      <Icon name="graph" size={14} />
      <span>
        {parts.length ? `Followed ${parts.join(' · ')}` : 'No parents, blockers or goals to inherit from'}
        <em> · {{ 'teamwork-graph': 'Teamwork Graph', mixed: 'Teamwork Graph and Jira links' }[context.source] || 'Jira links'}</em>
      </span>
    </p>
  );
}

const STATE_AFTER = { conflicts: 'conflict', complies: 'clear', acknowledged: 'acknowledged' };

/** The panel as it will look once a verdict is in, so it answers the click and not the network. */
function withVerdict(data, decision, verdict, explanation) {
  const items = data.items
    .map((item) => {
      if (item.decision.id !== decision.id) return item;
      // Dismissing a match says the work item does not touch the decision. One that covers it anyway stays listed.
      const state = STATE_AFTER[verdict] || (item.anchored ? 'applies' : null);
      return { ...item, state, check: { ...item.check, verdict, explanation, source: 'user' } };
    })
    .filter((item) => item.state);
  const tally = Object.fromEntries(Object.keys(data.tally).map((state) => [state, items.filter((item) => item.state === state).length]));
  return { ...data, items, tally };
}

export default function Panel({ issueId }) {
  // The backend takes the work item from Jira's own context. The id is only here to tell one panel's data from another's.
  const { data, error, reload } = useResolver('panel.load', { issueId });
  const [canAsk, setCanAsk] = useState(false);
  const [unfolded, setUnfolded] = useState(false);

  useEffect(() => {
    rovoEnabled().then(setCanAsk, () => setCanAsk(false));
    // The agent works from the chat, the card and the workflow, and people work in other windows.
    const subscriptions = [events.on('JIRA_ISSUE_CHANGED', heardOfChange), realtime.subscribeGlobal(`issue-${issueId}`, heardOfChange)];
    window.addEventListener('focus', heardOfChange);
    return () => {
      window.removeEventListener('focus', heardOfChange);
      for (const subscription of subscriptions) subscription.then((handle) => handle.unsubscribe());
    };
  }, [issueId]);

  if (!data) {
    if (!error) return <Skeleton rows={3} className="skeleton-panel" />;
    return (
      <Banner tone="danger" icon="warning" title="Could not check decisions" action={<Button onClick={reload}>Retry</Button>}>
        {error}
      </Banner>
    );
  }

  setSession(data.session);
  const { issue, items, tally, context, candidates } = data;

  async function onCheck(decision, verdict, explanation) {
    try {
      await change('issue.check', { issueKey: issue.key, decisionId: decision.id, verdict, explanation }, () =>
        edit('panel.load', { issueId }, (known) => withVerdict(known, decision, verdict, explanation))
      );
    } catch (failure) {
      notify('Could not record that', 'error', failure.message);
    }
  }

  const summary = summarise(tally);

  return (
    <div className="panel">
      <header className="p-summary">
        <Mark size={20} />
        {summary.length ? (
          <span className="p-tally">
            {summary.map((part) => (
              <span key={part.text} className={`tally tally-${part.tone}`}>
                {part.text}
              </span>
            ))}
          </span>
        ) : (
          <span className="p-tally">
            <span className="tally tally-success">No recorded decision applies</span>
          </span>
        )}
        <button type="button" className="p-refresh" onClick={reload} aria-label="Check again" title="Check again">
          <Icon name="swap" size={14} />
        </button>
      </header>

      {GROUPS.map((group) => {
        // Each decision is listed once, in the first group it fits.
        const members = items.filter((item) => GROUPS.find((g) => g.test(item)) === group);
        if (!members.length) return null;
        const open = !group.folded || unfolded;
        return (
          <section key={group.id} className={`p-group p-group-${group.id}`}>
            {group.folded ? (
              <button type="button" className="p-fold" onClick={() => setUnfolded(!unfolded)} aria-expanded={open}>
                <Icon name={open ? 'down' : 'chevron'} size={14} />
                <h4>
                  {group.title} · {members.length}
                </h4>
                <span className="muted">apply to the whole space or site</span>
              </button>
            ) : (
              <h4>{group.title}</h4>
            )}
            {open ? (
              <ul>
                {members.map((item) => (
                  <Item key={item.decision.id} item={item} issue={issue} canAsk={canAsk} onCheck={onCheck} />
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}

      {candidates.length ? (
        <div className="p-candidate">
          <Icon name="comment" size={14} />
          <div>
            <strong>This thread may contain a decision</strong>
            <p>“{candidates[0].excerpt}”</p>
            <Button onClick={() => openInNewTab(hubUrl(`/new/inbox/${candidates[0].id}`))}>Review and record</Button>
          </div>
        </div>
      ) : null}

      <ContextLine context={context} />

      <footer className="p-foot">
        <Button icon="plus" onClick={() => openInNewTab(hubUrl(`/new/from/${issue.key}`))}>
          Record a decision
        </Button>
        {canAsk ? (
          <Button icon="sparkle" onClick={() => askAgent(`Check ${issue.key} against our recorded decisions and tell me whether anything conflicts.`)}>
            Ask Precedent
          </Button>
        ) : null}
      </footer>
    </div>
  );
}
