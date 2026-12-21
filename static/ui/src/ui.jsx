import React, { useCallback, useEffect, useRef, useState } from 'react';
import { askAgent, call, issueUrl, openInNewTab } from './api.js';

const ICONS = {
  plus: <path d="M8 3v10M3 8h10" />,
  check: <path d="M3 8.5l3.2 3.2L13 5" />,
  x: <path d="M4 4l8 8M12 4l-8 8" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.25" />
      <path d="M10.2 10.2l3.3 3.3" />
    </>
  ),
  warning: <path d="M8 2.5l6 10.5H2L8 2.5ZM8 6.5v3M8 11.3v.2" />,
  conflict: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.5M8 10.8v.2" />
    </>
  ),
  global: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.5 8h11M8 2.5c2.2 2.2 2.2 8.8 0 11M8 2.5c-2.2 2.2-2.2 8.8 0 11" />
    </>
  ),
  project: <path d="M2.5 4.5h4l1.2 1.5h5.8v6.5h-11z" />,
  issue: (
    <>
      <rect x="3" y="3" width="10" height="10" rx="2" />
      <path d="M5.8 8.2l1.6 1.6 3-3.4" />
    </>
  ),
  label: (
    <>
      <path d="M2.5 2.5h5l6 6-5 5-6-6z" />
      <circle cx="5.4" cy="5.4" r=".6" />
    </>
  ),
  component: <path d="M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z" />,
  goal: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <circle cx="8" cy="8" r="2.3" />
    </>
  ),
  sparkle: <path d="M7 2.5l1.3 3.2L11.5 7 8.3 8.3 7 11.5 5.7 8.3 2.5 7l3.2-1.3zM12 10.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" />,
  inbox: <path d="M2.5 9l2-5.5h7l2 5.5v3.5h-11zM2.5 9h3.2l.8 1.5h3l.8-1.5h3.2" />,
  chart: <path d="M3.5 13V8.5M8 13V3M12.5 13V6" />,
  setup: (
    <>
      <path d="M2.5 5h5.5M11 5h2.5M2.5 11h2.5M8 11h5.5" />
      <circle cx="9.5" cy="5" r="1.5" />
      <circle cx="6.5" cy="11" r="1.5" />
    </>
  ),
  list: <path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.2M2.5 8h.2M2.5 12h.2" />,
  arrow: <path d="M3 8h10M9 4l4 4-4 4" />,
  back: <path d="M13 8H3M7 4L3 8l4 4" />,
  external: <path d="M6.5 3.5h-3v9h9v-3M9 3.5h3.5V7M12.5 3.5l-5 5" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2 1.3" />
    </>
  ),
  lineage: (
    <>
      <circle cx="4.5" cy="3.6" r="1.6" />
      <circle cx="4.5" cy="12.4" r="1.6" />
      <circle cx="11.5" cy="6" r="1.6" />
      <path d="M4.5 5.2v5.6M11.5 7.6c0 2.2-3.4 1.6-5.6 3.4" />
    </>
  ),
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </>
  ),
  chevron: <path d="M6 3.5L10.5 8 6 12.5" />,
  down: <path d="M3.5 6L8 10.5 12.5 6" />,
  watch: (
    <>
      <path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8Z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  graph: (
    <>
      <circle cx="8" cy="3.6" r="1.7" />
      <circle cx="3.6" cy="12" r="1.7" />
      <circle cx="12.4" cy="12" r="1.7" />
      <path d="M7.2 5.1l-2.8 5.4M8.8 5.1l2.8 5.4M5.3 12h5.4" />
    </>
  ),
  trash: <path d="M3 4.5h10M6.5 4.5v-2h3v2M4.5 4.5l.6 9h5.8l.6-9" />,
  edit: <path d="M3 13l.6-2.8 7-7 2.2 2.2-7 7zM9.6 4.2l2.2 2.2" />,
  comment: <path d="M2.5 3.5h11v7.5H8l-3 2.5v-2.5H2.5z" />,
  blocker: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M4.2 4.2l7.6 7.6" />
    </>
  ),
  parent: <path d="M8 2.5v4.5M3.5 13.5V9.5h9v4M8 7v2.5" />,
  linked: <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.9-.9" />,
  swap: <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" />,
  plug: <path d="M6 2.5v3M10 2.5v3M4 5.5h8v2.5a4 4 0 0 1-8 0zM8 12v1.5" />,
};

export function Icon({ name, size = 16, className = '' }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

export function Mark({ size = 28 }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--pc-brand)" />
      <path d="M16 11.5v5M16 16.5c0 3-5.5 2-5.5 5M16 16.5c0 3 5.5 2 5.5 5" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <circle cx="16" cy="9.5" r="2.6" fill="#fff" />
      <circle cx="10.5" cy="22.5" r="2.2" fill="#fff" fillOpacity=".85" />
      <circle cx="21.5" cy="22.5" r="2.2" fill="#fff" fillOpacity=".85" />
    </svg>
  );
}

export function Button({ kind = 'default', icon, busy, disabled, children, className = '', ...rest }) {
  return (
    <button type="button" className={`btn btn-${kind} ${children ? '' : 'btn-icon'} ${className}`} {...rest} disabled={busy || disabled}>
      {busy ? <span className="spinner spinner-sm" /> : icon ? <Icon name={icon} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}

const STATUS_TONE = { accepted: 'success', proposed: 'info', superseded: 'neutral', retired: 'neutral' };
const STATE_META = {
  conflict: { tone: 'danger', label: 'Conflict' },
  flagged: { tone: 'warning', label: 'To review' },
  applies: { tone: 'neutral', label: 'Applies' },
  acknowledged: { tone: 'info', label: 'Acknowledged' },
  clear: { tone: 'success', label: 'Complies' },
  suggested: { tone: 'discovery', label: 'Possibly related' },
};
const VERDICT_META = {
  conflicts: { tone: 'danger', label: 'Conflict' },
  flagged: { tone: 'warning', label: 'To review' },
  complies: { tone: 'success', label: 'Complies' },
  acknowledged: { tone: 'info', label: 'Acknowledged' },
  dismissed: { tone: 'neutral', label: 'Not relevant' },
};

export const Lozenge = ({ tone = 'neutral', children }) => <span className={`lozenge lozenge-${tone}`}>{children}</span>;
export const StatusLozenge = ({ status }) => <Lozenge tone={STATUS_TONE[status] || 'neutral'}>{status}</Lozenge>;
export const StateLozenge = ({ state }) => <Lozenge tone={STATE_META[state]?.tone}>{STATE_META[state]?.label || state}</Lozenge>;
export const VerdictLozenge = ({ verdict }) => <Lozenge tone={VERDICT_META[verdict]?.tone}>{VERDICT_META[verdict]?.label || verdict}</Lozenge>;

const ANCHOR_NOUN = { global: 'Everyone', project: 'Space', issue: 'Work item', label: 'Label', component: 'Component', goal: 'Goal' };

export function AnchorChip({ anchor, onRemove }) {
  return (
    <span className={`chip chip-${anchor.kind}`} title={ANCHOR_NOUN[anchor.kind]}>
      <Icon name={anchor.kind} size={14} />
      <span className="chip-text">{anchor.kind === 'global' ? 'Everyone' : anchor.label}</span>
      {onRemove ? (
        <button type="button" className="chip-x" onClick={onRemove} aria-label={`Remove ${anchor.label}`}>
          <Icon name="x" size={12} />
        </button>
      ) : null}
    </span>
  );
}

export const Term = ({ children, hit }) => <span className={`term ${hit ? 'term-hit' : ''}`}>{children}</span>;

export function IssueLink({ issueKey, children }) {
  const url = issueUrl(issueKey);
  return (
    <a
      className="issue-link"
      href={url}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        openInNewTab(url);
      }}
    >
      {children || issueKey}
    </a>
  );
}

export const Spinner = ({ label }) => (
  <div className="loading" role="status">
    <span className="spinner" />
    {label ? <span>{label}</span> : null}
  </div>
);

export function Empty({ icon = 'list', title, children, action }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Banner({ tone = 'info', icon, title, children, action }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      {icon ? <Icon name={icon} /> : null}
      <div className="banner-body">
        {title ? <strong>{title}</strong> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

/** Loads data from a resolver and keeps loading / error / reload in one place. */
export function useResolver(name, payload, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const request = useRef(0);
  const load = useCallback(
    async ({ quiet = false } = {}) => {
      const id = ++request.current;
      if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await call(name, payload);
        if (id === request.current) setState({ data, error: null, loading: false });
      } catch (error) {
        if (id !== request.current) return;
        // A background refresh that fails leaves what is already on screen alone.
        setState((s) => (quiet && s.data ? { ...s, loading: false } : { data: null, error: error.message, loading: false }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, ...deps]
  );
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load };
}

const WATCH_FOR = 180000;
const WATCH_EVERY = 5000;

/**
 * Hands a prompt to the agent, then looks for what it recorded. The agent writes its verdicts to
 * Precedent, which Jira does not announce to the page, so the page checks for a few minutes.
 */
export function useAskAndWatch(reload) {
  const watching = useRef(null);
  useEffect(() => () => clearInterval(watching.current), []);
  return useCallback(
    (prompt) => {
      askAgent(prompt);
      clearInterval(watching.current);
      const started = Date.now();
      watching.current = setInterval(() => {
        if (Date.now() - started > WATCH_FOR) clearInterval(watching.current);
        else reload({ quiet: true });
      }, WATCH_EVERY);
    },
    [reload]
  );
}

const peopleCache = new Map();

/** Resolves account ids to display names, once per id for the life of the page. */
export function usePeople(ids) {
  const wanted = [...new Set((ids || []).filter(Boolean))].sort();
  const signature = wanted.join(',');
  const [, bump] = useState(0);
  useEffect(() => {
    const missing = wanted.filter((id) => !peopleCache.has(id));
    if (!missing.length) return;
    let alive = true;
    call('people.lookup', { ids: missing })
      .then(({ people }) => {
        for (const id of missing) peopleCache.set(id, people[id] || { name: 'Unknown person', avatar: null });
        if (alive) bump((n) => n + 1);
      })
      .catch(() => {
        // Names are decoration; the page stays usable when the lookup fails.
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return (id) => peopleCache.get(id)?.name || (id ? 'Someone' : 'Precedent');
}

export function Person({ id, nameOf }) {
  const person = peopleCache.get(id);
  return (
    <span className="person">
      {person?.avatar ? <img src={person.avatar} alt="" /> : <span className="person-dot" />}
      {nameOf(id)}
    </span>
  );
}

const DAY = 86400000;

export function ago(iso) {
  if (!iso) return '';
  const diff = Date.now() - Date.parse(iso);
  const future = diff < 0;
  const abs = Math.abs(diff);
  const say = (n, unit) => (future ? `in ${n} ${unit}${n === 1 ? '' : 's'}` : `${n} ${unit}${n === 1 ? '' : 's'} ago`);
  if (abs < 60000) return future ? 'in a moment' : 'just now';
  if (abs < 3600000) return say(Math.round(abs / 60000), 'minute');
  if (abs < DAY) return say(Math.round(abs / 3600000), 'hour');
  if (abs < 45 * DAY) return say(Math.round(abs / DAY), 'day');
  if (abs < 365 * DAY) return say(Math.round(abs / (30.4 * DAY)), 'month');
  return say(Math.round(abs / (365 * DAY)), 'year');
}

/** For a calendar date with no time of day: a decision dated today was not decided "11 hours ago". */
export function daysAgo(iso) {
  if (!iso) return '';
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days === -1) return 'tomorrow';
  return ago(iso);
}

export const fullDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

const VIA_TEXT = {
  direct: () => 'Recorded on this work item',
  parent: (v) => `Inherited from parent ${v.label}`,
  blocker: (v) => `Inherited from blocker ${v.label}`,
  goal: (v) => `Inherited from goal ${v.label}`,
  linked: (v) => `Carried over from linked ${v.label}`,
  component: (v) => `Applies to component ${v.label}`,
  label: (v) => `Applies to label ${v.label}`,
  project: (v) => `Applies to all of ${v.label}`,
  global: () => 'Applies to everyone',
  watch: (v) => `Mentions ${v.label}`,
  similar: (v) => `Similar wording: ${v.label}`,
  checked: () => 'Checked on this work item',
};
const VIA_ICON = { direct: 'issue', parent: 'parent', blocker: 'blocker', goal: 'goal', linked: 'linked', component: 'component', label: 'label', project: 'project', global: 'global', watch: 'watch', similar: 'sparkle' };

export const viaText = (via) => (VIA_TEXT[via.kind] || (() => via.label))(via);

export function Via({ via }) {
  return (
    <span className={`via via-${via.kind}`}>
      <Icon name={VIA_ICON[via.kind] || 'graph'} size={14} />
      {viaText(via)}
    </span>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span className="toggle-text">
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}
