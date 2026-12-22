import React, { useMemo, useState } from 'react';
import { ACTIVE_STATUSES } from '../../../../src/engine/pressure.js';
import { assessProposal } from '../../../../src/engine/proposal.js';
import { reasonFor } from '../../../../src/engine/watch.js';
import { askAgent } from '../api.js';
import { Banner, Button, Empty, Icon, Lozenge, StatusLozenge, Term } from '../ui.jsx';

const EXAMPLES = [
  'Store uploaded invoices in a new document database so finance can search them.',
  'Keep shopping baskets in Couchbase so they survive a restart.',
  'Require an account before a customer can pay.',
];

// Fewer characters than this is a word on its way, not a plan.
const ENOUGH = 8;

function Verdict({ likely, found, canAsk }) {
  if (likely) {
    return (
      <Banner tone="warning" icon="warning" title={`${likely} recorded decision${likely > 1 ? 's' : ''} may stand in the way`}>
        Read {likely > 1 ? 'each one' : 'it'} before you start. Either the plan changes, or the decision is replaced by the people who own it.
      </Banner>
    );
  }
  if (found) {
    return (
      <Banner tone="info" icon="lineage" title="No watched word matched, but these decisions are related">
        A plan can go against a decision in other words. Read them{canAsk ? ', or ask the agent to judge the plan,' : ''} before you start.
      </Banner>
    );
  }
  return (
    <Banner tone="success" icon="check" title="No recorded decision looks related to this">
      If the plan involves a choice the team will want to remember, record it once it is made.
    </Banner>
  );
}

// Kept while the app is open, so that opening a decision and coming back does not lose the plan.
let typed = '';

/** Runs the same check the agents use, in the page itself, so the answer is there while you type. */
export default function Check({ hub, go, canAsk }) {
  const [plan, setText] = useState(typed);
  const setPlan = (value) => {
    typed = value;
    setText(value);
  };
  const inForce = useMemo(() => hub.list.decisions.filter((d) => ACTIVE_STATUSES.includes(d.status)), [hub.list]);
  const text = plan.trim();
  const results = useMemo(() => (text.length < ENOUGH ? null : assessProposal(text, inForce)), [text, inForce]);
  const likely = results?.filter((r) => r.watchTermsFound.length).length;

  if (!inForce.length) {
    return (
      <Empty icon="watch" title="Nothing to check against yet" action={<Button onClick={() => go('/setup')}>Load sample data</Button>}>
        Once decisions are recorded, describe a plan here and see which ones it runs into.
      </Empty>
    );
  }

  return (
    <section className="check">
      <div className="card check-form">
        <h3>
          <Icon name="watch" />
          Check a plan before you start
        </h3>
        <p>Describe what you are about to build or change. Precedent compares it with every current decision while you type and shows the ones it runs into.</p>
        <textarea value={plan} onChange={(event) => setPlan(event.target.value)} rows={3} placeholder="We plan to…" aria-label="The plan to check" />
        {plan ? null : (
          <div className="check-examples">
            <span className="muted">Try:</span>
            {EXAMPLES.map((example) => (
              <button type="button" key={example} className="text-link" onClick={() => setPlan(example)}>
                {example}
              </button>
            ))}
          </div>
        )}
        {canAsk ? (
          <div className="check-actions">
            <Button kind="primary" icon="sparkle" disabled={!results} onClick={() => askAgent(`Check this plan against our recorded decisions and tell me whether anything conflicts: ${text}`)}>
              Ask the agent to judge it
            </Button>
          </div>
        ) : null}
      </div>

      {results ? (
        <div className="check-result" aria-live="polite">
          <Verdict likely={likely} found={results.length} canAsk={canAsk} />
          {results.length ? (
            <ul className="rows">
              {results.map(({ decision, watchTermsFound }) => (
                <li key={decision.key}>
                  <button type="button" className="row" onClick={() => go(`/decision/${decision.id}`)}>
                    <span className="row-key">{decision.key}</span>
                    <span className="row-body">
                      <span className="row-title">
                        <strong>{decision.title}</strong>
                        {decision.status === 'proposed' ? <StatusLozenge status="proposed" /> : null}
                        <Lozenge tone={watchTermsFound.length ? 'warning' : 'neutral'}>{watchTermsFound.length ? 'Likely conflict' : 'Related'}</Lozenge>
                      </span>
                      <span className="row-statement">{decision.statement}</span>
                      {watchTermsFound.length ? (
                        <span className="row-meta">
                          <span className="muted">Your plan mentions</span>
                          {watchTermsFound.map((term) => (
                            <React.Fragment key={term}>
                              <Term hit>{term}</Term>
                              {reasonFor(decision, term) ? <span className="muted">{reasonFor(decision, term)}</span> : null}
                            </React.Fragment>
                          ))}
                        </span>
                      ) : null}
                    </span>
                    <Icon name="chevron" className="row-chevron" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="hint">
            Compared with {inForce.length} current decision{inForce.length === 1 ? '' : 's'}. This compares names and words: each decision&apos;s watch terms, what it rejected, and other names for the same kind of thing{canAsk ? '; the agent reads the meaning.' : '.'}
          </p>
        </div>
      ) : null}
    </section>
  );
}
