import React, { useState } from 'react';
import { AnchorChip, Icon, IssueLink, VerdictLozenge } from '../ui.jsx';

const ROW = 34;
const SHOWN = 8;
const CURVES = 100;
// Where each column ends and the next begins, as parts of the width. The curves run in between.
const FROM_DECISION = 13;
const TO_ANCHOR = 19;
const FROM_ANCHOR = 42;
const TO_WORK = 48;

const TONE = { conflicts: 'danger', flagged: 'warning', complies: 'success', acknowledged: 'info' };
const URGENCY = { conflicts: 0, flagged: 1, complies: 2, acknowledged: 3 };
const urgency = (verdict) => URGENCY[verdict] ?? 4;

/**
 * Puts work under the place it gets the decision from, worst standing first. Work that was checked
 * without being underneath any of those places came in through a watch term, so it gets its own.
 */
function branchesOf(decision, reach, standing) {
  const placed = new Set();
  const branches = decision.anchors.map((anchor) => {
    const group = reach?.groups.find((g) => g.anchor.kind === anchor.kind && String(g.anchor.ref) === String(anchor.ref));
    const items = (anchor.kind === 'global' ? [] : group?.items || []).map((item) => {
      placed.add(String(item.id));
      return { ...item, verdict: standing.get(String(item.id))?.verdict };
    });
    return { id: `${anchor.kind}:${anchor.ref}`, anchor, items };
  });
  const elsewhere = [...standing.values()]
    .filter((check) => check.verdict !== 'dismissed' && !placed.has(String(check.issueId)))
    .map((check) => ({ id: check.issueId, key: check.issueKey, summary: check.issueSummary, verdict: check.verdict }));
  if (elsewhere.length) {
    const everyone = branches.find((b) => b.anchor.kind === 'global');
    if (everyone) everyone.items = elsewhere;
    else branches.push({ id: 'watch', anchor: { kind: 'watch', label: 'Mentions a watch term' }, items: elsewhere });
  }
  for (const branch of branches) branch.items.sort((a, b) => urgency(a.verdict) - urgency(b.verdict));
  return branches;
}

const curve = (x1, y1, x2, y2) => {
  const bend = (x2 - x1) / 2;
  return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
};

/** How a decision travels: from where it was recorded, along the graph, to the work it lands on. */
export default function ReachMap({ decision, reach, standing }) {
  const [all, setAll] = useState(false);
  const branches = branchesOf(decision, reach, standing);

  let row = 0;
  const placed = branches.map((branch) => {
    const shown = all ? branch.items : branch.items.slice(0, SHOWN);
    const hidden = branch.items.length - shown.length;
    const first = row;
    row += Math.max(1, shown.length + (hidden ? 1 : 0));
    return { ...branch, shown, hidden, first, middle: ((first + row) / 2) * ROW };
  });
  const height = row * ROW;
  const middle = height / 2;
  const worst = (items) => items.reduce((found, item) => (urgency(item.verdict) < urgency(found) ? item.verdict : found), undefined);

  return (
    <div className="map" style={{ height }}>
      <svg className="map-lines" viewBox={`0 0 ${CURVES} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {placed.map((branch) => (
          <g key={branch.id}>
            <path className={`map-line map-${TONE[worst(branch.items)] || 'plain'}`} d={curve(FROM_DECISION, middle, TO_ANCHOR, branch.middle)} />
            {branch.shown.map((item, index) => (
              <path key={item.id} className={`map-line map-${TONE[item.verdict] || 'plain'}`} d={curve(FROM_ANCHOR, branch.middle, TO_WORK, (branch.first + index + 0.5) * ROW)} />
            ))}
          </g>
        ))}
      </svg>

      <span className="map-node map-decision" style={{ top: middle }}>
        <Icon name="lineage" size={14} />
        {decision.key}
      </span>

      {placed.map((branch) => (
        <React.Fragment key={branch.id}>
          <span className="map-node map-anchor" style={{ top: branch.middle }}>
            <AnchorChip anchor={branch.anchor} />
          </span>
          {branch.shown.map((item, index) => (
            <span key={item.id} className="map-node map-work" style={{ top: (branch.first + index + 0.5) * ROW }}>
              <span className={`map-dot map-dot-${TONE[item.verdict] || 'plain'}`} />
              <IssueLink issueKey={item.key} />
              <span className="map-summary" title={item.relation ? `${item.summary} (${item.relation})` : item.summary}>
                {item.summary}
              </span>
              {item.verdict ? <VerdictLozenge verdict={item.verdict} /> : null}
            </span>
          ))}
          {branch.hidden ? (
            <button type="button" className="map-node map-work text-link" style={{ top: (branch.first + branch.shown.length + 0.5) * ROW }} onClick={() => setAll(true)}>
              {branch.hidden} more
            </button>
          ) : null}
          {!branch.shown.length && reach ? (
            <span className="map-node map-work muted" style={{ top: branch.middle }}>
              {branch.anchor.kind === 'global' ? 'Shown on every work item. None has run into it.' : 'No work underneath it yet'}
            </span>
          ) : null}
        </React.Fragment>
      ))}
    </div>
  );
}
