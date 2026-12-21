import React, { useMemo, useState } from 'react';
import { AnchorChip, Banner, Button, Empty, Icon, Spinner, StatusLozenge, daysAgo, useResolver } from '../ui.jsx';

const FILTERS = [
  { id: 'active', label: 'In force', test: (d) => d.status === 'accepted' },
  { id: 'proposed', label: 'Proposed', test: (d) => d.status === 'proposed' },
  { id: 'attention', label: 'Under pressure', test: (d, p) => Boolean(p && (p.open || p.conflicts)) || d.reviewDue },
  { id: 'history', label: 'History', test: (d) => d.status === 'superseded' || d.status === 'retired' },
  { id: 'all', label: 'All', test: () => true },
];

const matches = (decision, needle) =>
  !needle ||
  [decision.key, decision.title, decision.statement, decision.rationale, ...decision.tags, ...decision.watchTerms, ...decision.anchors.map((a) => a.label)]
    .join(' ')
    .toLowerCase()
    .includes(needle);

function Pressure({ pressure, reviewDue }) {
  if (!pressure && !reviewDue) return null;
  return (
    <div className="row-pressure">
      {pressure?.conflicts ? (
        <span className="signal signal-danger">
          <Icon name="conflict" size={14} />
          {pressure.conflicts} conflict{pressure.conflicts > 1 ? 's' : ''}
        </span>
      ) : null}
      {pressure?.open ? (
        <span className="signal signal-warning">
          <Icon name="warning" size={14} />
          {pressure.open} to review
        </span>
      ) : null}
      {reviewDue ? (
        <span className="signal signal-info">
          <Icon name="clock" size={14} />
          Review due
        </span>
      ) : null}
    </div>
  );
}

export default function Decisions({ go }) {
  const { data, error, loading, reload } = useResolver('decisions.list');
  const [filter, setFilter] = useState('active');
  const [search, setSearch] = useState('');

  const needle = search.trim().toLowerCase();
  const counts = useMemo(() => {
    if (!data) return {};
    return Object.fromEntries(FILTERS.map((f) => [f.id, data.decisions.filter((d) => f.test(d, data.pressure[d.id])).length]));
  }, [data]);

  if (loading) return <Spinner label="Loading decisions" />;
  if (error) return <Banner tone="danger" icon="warning" title="Could not load decisions" action={<Button onClick={() => reload()}>Retry</Button>}>{error}</Banner>;

  if (!data.decisions.length) {
    return (
      <Empty
        icon="lineage"
        title="No decisions recorded yet"
        action={
          <div className="empty-actions">
            <Button kind="primary" icon="plus" onClick={() => go('/new')}>
              Record your first decision
            </Button>
            <Button icon="search" onClick={() => go('/inbox')}>
              Find past decisions
            </Button>
            <Button onClick={() => go('/setup')}>Load sample data</Button>
          </div>
        }
      >
        Record what your team decided and why, or let Precedent find what was already decided in your comments. Each decision is attached to the work it governs, and work that goes against it is flagged.
      </Empty>
    );
  }

  const active = FILTERS.find((f) => f.id === filter);
  // A search looks everywhere: a decision you cannot find is the one you are about to contradict.
  const visible = data.decisions.filter((d) => (needle ? matches(d, needle) : active.test(d, data.pressure[d.id])));

  return (
    <section>
      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search decisions, reasons, watch terms" aria-label="Search decisions" />
        </label>
        <div className="segments" role="tablist" aria-label="Filter decisions">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={!needle && filter === f.id} className={`segment ${!needle && filter === f.id ? 'segment-on' : ''}`} onClick={() => { setFilter(f.id); setSearch(''); }}>
              {f.label}
              <span className="segment-count">{counts[f.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {needle ? <p className="result-note">{visible.length} of {data.decisions.length} decisions match “{search.trim()}”, including history.</p> : null}

      {visible.length ? (
        <ul className="rows">
          {visible.map((decision) => (
            <li key={decision.id}>
              <button type="button" className={`row row-${decision.status}`} onClick={() => go(`/decision/${decision.id}`)}>
                <span className="row-key">{decision.key}</span>
                <span className="row-body">
                  <span className="row-title">
                    <strong>{decision.title}</strong>
                    <StatusLozenge status={decision.status} />
                  </span>
                  <span className="row-statement">{decision.statement}</span>
                  <span className="row-meta">
                    {decision.anchors.slice(0, 3).map((anchor) => (
                      <AnchorChip key={`${anchor.kind}:${anchor.ref}`} anchor={anchor} />
                    ))}
                    {decision.anchors.length > 3 ? <span className="muted">+{decision.anchors.length - 3} more</span> : null}
                    {decision.watchTerms.length ? (
                      <span className="muted meta-item">
                        <Icon name="watch" size={14} />
                        Watches {decision.watchTerms.length} term{decision.watchTerms.length > 1 ? 's' : ''}
                      </span>
                    ) : null}
                    <span className="muted meta-item">Decided {daysAgo(decision.decidedAt)}</span>
                  </span>
                </span>
                <Pressure pressure={data.pressure[decision.id]} reviewDue={decision.reviewDue} />
                <Icon name="chevron" className="row-chevron" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="search" title="Nothing here">
          {needle ? 'No decision mentions that. If the team has decided it, record it so the next person finds it.' : 'No decisions in this view.'}
        </Empty>
      )}
    </section>
  );
}
