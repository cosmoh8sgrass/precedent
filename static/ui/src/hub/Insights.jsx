import React from 'react';
import { openInNewTab, searchUrl } from '../api.js';
import { useResolver } from '../store.js';
import { Banner, Button, Empty, Icon, IssueLink, Skeleton, VerdictLozenge, ago, fullDate } from '../ui.jsx';

const SOURCE_LABEL = { manual: 'Recorded by hand', agent: 'Precedent agent', mcp: 'Coding agents (MCP)', jira_comment: 'Captured from comments', jira_issue: 'Captured from work items', sample: 'Sample data' };
const CHECK_SOURCE = { rule: 'watch term', agent: 'Precedent agent', user: 'a person', mcp: 'coding agent' };

function Stat({ value, label, tone, hint }) {
  return (
    <div className={`stat stat-${tone || 'plain'}`}>
      <strong>{value}</strong>
      <span>{label}</span>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export default function Insights({ go }) {
  const { data, error, loading, reload } = useResolver('insights');

  if (loading) return <Skeleton rows={4} className="skeleton-cards" />;
  if (error) return <Banner tone="danger" icon="warning" title="Could not load insights" action={<Button onClick={reload}>Retry</Button>}>{error}</Banner>;

  if (!data.totals.decisions) {
    return (
      <Empty icon="chart" title="Nothing to measure yet" action={<Button onClick={() => go('/setup')}>Load sample data</Button>}>
        Once decisions are recorded, this page shows which ones new work keeps running into.
      </Empty>
    );
  }

  const mostHits = Math.max(1, ...data.contested.map((c) => c.hits));
  const sources = Object.entries(data.bySource).sort((a, b) => b[1] - a[1]);

  return (
    <section className="insights">
      <div className="stats">
        <Stat value={data.inForce} label="Decisions in force" hint={`${data.totals.decisions} recorded in total`} />
        <Stat value={data.totals.caught} label="Open flags and conflicts" tone={data.totals.caught ? 'warning' : 'plain'} hint="Work that may go against a decision" />
        <Stat value={data.totals.resolved} label="Checked and cleared" tone="success" hint="Confirmed to comply, or acknowledged" />
        <Stat value={data.plans.total} label="Plans checked by agents" tone={data.plans.stopped ? 'discovery' : 'plain'} hint={data.plans.total ? `${data.plans.stopped} ran into a decision before any work started` : 'Asked by Rovo and coding agents before they start'} />
        <Stat value={data.reviewDue.length} label="Past their review date" tone={data.reviewDue.length ? 'info' : 'plain'} hint="Decisions nobody has looked at lately" />
      </div>

      <div className="insight-grid">
        <section className="card">
          <h3>
            <Icon name="conflict" />
            Decisions under pressure
          </h3>
          <p className="hint">A decision that new work keeps colliding with is either unknown or wrong. Both are worth a conversation.</p>
          {data.contested.length ? (
            <ul className="bars">
              {data.contested.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => go(`/decision/${item.id}`)}>
                    <span className="bar-label">
                      <span className="row-key">{item.key}</span> {item.title}
                    </span>
                    <span className="bar-track">
                      <span className="bar-fill" style={{ width: `${(item.hits / mostHits) * 100}%` }} />
                    </span>
                    <span className="bar-value">{item.hits}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No decision is being contradicted right now.</p>
          )}
        </section>

        <section className="card">
          <h3>
            <Icon name="clock" />
            Due for review
          </h3>
          <p className="hint">Decisions age. A review date makes someone confirm they still hold.</p>
          {data.reviewDue.length ? (
            <ul className="plain-list">
              {data.reviewDue.map((item) => (
                <li key={item.id}>
                  <button type="button" className="text-link" onClick={() => go(`/decision/${item.id}`)}>
                    <span className="row-key">{item.key}</span> {item.title}
                  </button>
                  <small className="muted">was due {fullDate(item.reviewBy)}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing is overdue.</p>
          )}
        </section>

        <section className="card card-wide">
          <div className="block-head">
            <h3>
              <Icon name="warning" />
              Work that needs a look
            </h3>
            {data.openFlags.length ? (
              <Button kind="subtle" icon="external" onClick={() => openInNewTab(searchUrl('precedentStatus in (conflict, review) ORDER BY updated DESC'))}>
                Open in Jira search
              </Button>
            ) : null}
          </div>
          {data.openFlags.length ? (
            <ul className="flag-list">
              {data.openFlags.map((flag) => (
                <li key={flag.id}>
                  <VerdictLozenge verdict={flag.verdict} />
                  <span className="flag-issue">
                    <IssueLink issueKey={flag.issueKey} /> {flag.issueSummary}
                  </span>
                  <Icon name="arrow" className="muted" />
                  <button type="button" className="text-link" onClick={() => go(`/decision/${flag.decisionId}`)}>
                    <span className="row-key">{flag.decisionKey}</span> {flag.decisionTitle}
                  </button>
                  <small className="muted">
                    {CHECK_SOURCE[flag.source] || flag.source} · {ago(flag.createdAt)}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No open flags. New work is in line with what the team decided.</p>
          )}
        </section>

        <section className="card">
          <h3>
            <Icon name="check" />
            Latest checks
          </h3>
          {data.recent.length ? (
            <ul className="plain-list">
              {data.recent.map((check) => (
                <li key={check.id}>
                  <span>
                    <VerdictLozenge verdict={check.verdict} /> <IssueLink issueKey={check.issueKey} /> against <span className="row-key">{check.decisionKey}</span>
                  </span>
                  <small className="muted">
                    {CHECK_SOURCE[check.source] || check.source} · {ago(check.createdAt)}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No checks yet.</p>
          )}
        </section>

        <section className="card">
          <h3>
            <Icon name="inbox" />
            Where decisions come from
          </h3>
          <ul className="plain-list">
            {sources.map(([source, total]) => (
              <li key={source}>
                <span>{SOURCE_LABEL[source] || source}</span>
                <strong>{total}</strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}
