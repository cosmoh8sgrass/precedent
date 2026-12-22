import React, { useState } from 'react';
import { askAgent, call } from '../api.js';
import { Banner, Button, Icon, Lozenge, StatusLozenge, Term } from '../ui.jsx';

const EXAMPLES = [
  'Store uploaded invoices in a new document database so finance can search them.',
  'Send customer emails and addresses to a US-hosted analytics tool.',
  'Require an account before a customer can pay.',
];

const idOf = (key) => Number(String(key).split('-').pop());

function Verdict({ result, canAsk }) {
  if (result.likelyConflicts) {
    return (
      <Banner tone="warning" icon="warning" title={`${result.likelyConflicts} recorded decision${result.likelyConflicts > 1 ? 's' : ''} may stand in the way`}>
        Read each one before you start. Either the plan changes, or the decision is replaced by the people who own it.
      </Banner>
    );
  }
  if (result.decisions.length) {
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

export default function Check({ go, canAsk }) {
  const [plan, setPlan] = useState('');
  const [checked, setChecked] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(text) {
    const proposal = text.trim();
    if (!proposal) return;
    setBusy(true);
    setError('');
    try {
      setResult(await call('plan.check', { proposal }));
      setChecked(proposal);
    } catch (failure) {
      setResult(null);
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="check">
      <form
        className="card check-form"
        onSubmit={(event) => {
          event.preventDefault();
          run(plan);
        }}
      >
        <h3>
          <Icon name="watch" />
          Check a plan before you start
        </h3>
        <p>Describe what you are about to build or change. Precedent compares it with every current decision and shows the ones it runs into.</p>
        <textarea
          value={plan}
          onChange={(event) => setPlan(event.target.value)}
          rows={3}
          placeholder="We plan to…"
          aria-label="The plan to check"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) run(plan);
          }}
        />
        <div className="check-actions">
          <Button kind="primary" type="submit" busy={busy} disabled={plan.trim().length < 8}>
            Check plan
          </Button>
          {canAsk ? (
            <Button icon="sparkle" disabled={plan.trim().length < 8} onClick={() => askAgent(`Check this plan against our recorded decisions and tell me whether anything conflicts: ${plan.trim()}`)}>
              Ask the agent to judge it
            </Button>
          ) : null}
        </div>
        <div className="check-examples">
          <span className="muted">Try:</span>
          {EXAMPLES.map((example) => (
            <button
              type="button"
              key={example}
              className="text-link"
              onClick={() => {
                setPlan(example);
                run(example);
              }}
            >
              {example}
            </button>
          ))}
        </div>
      </form>

      {error ? (
        <Banner tone="danger" icon="warning" title="That could not be checked">
          {error}
        </Banner>
      ) : null}

      {result ? (
        <div className="check-result" aria-live="polite">
          <Verdict result={result} canAsk={canAsk} />
          {result.decisions.length ? (
            <ul className="rows">
              {result.decisions.map((decision) => (
                <li key={decision.key}>
                  <button type="button" className="row" onClick={() => go(`/decision/${idOf(decision.key)}`)}>
                    <span className="row-key">{decision.key}</span>
                    <span className="row-body">
                      <span className="row-title">
                        <strong>{decision.title}</strong>
                        {decision.status === 'proposed' ? <StatusLozenge status="proposed" /> : null}
                        <Lozenge tone={decision.watchTermsFound.length ? 'warning' : 'neutral'}>{decision.watchTermsFound.length ? 'Likely conflict' : 'Related'}</Lozenge>
                      </span>
                      <span className="row-statement">{decision.statement}</span>
                      {decision.watchTermsFound.length ? (
                        <span className="row-meta">
                          <span className="muted">Your plan mentions</span>
                          {decision.watchTermsFound.map((term) => (
                            <Term hit key={term}>
                              {term}
                            </Term>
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
            Checked “{checked.length > 90 ? `${checked.slice(0, 90)}…` : checked}” against {result.checkedAgainst} current decision{result.checkedAgainst === 1 ? '' : 's'}. This is a wording match on each decision&apos;s watch terms and text{canAsk ? '; the agent reads the meaning.' : '.'}
          </p>
        </div>
      ) : null}
    </section>
  );
}
