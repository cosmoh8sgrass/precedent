import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ACTIVE_STATUSES } from '../../../../src/engine/pressure.js';
import { relatedDecisions } from '../../../../src/engine/related.js';
import { alsoWatched } from '../../../../src/engine/watch.js';
import { askAgent, call, notify } from '../api.js';
import { change, edit, peek, read, useResolver } from '../store.js';
import { AlsoWatched, AnchorChip, Banner, Button, Icon, IssueLink, Skeleton, Term } from '../ui.jsx';

const EVERYONE = { kind: 'global', ref: '*', label: 'Everyone' };
const BLANK = { title: '', statement: '', rationale: '', alternatives: [], consequences: '', watchTerms: [], anchors: [EVERYONE], status: 'accepted', reviewBy: '', decidedAt: '' };

// Date fields are calendar days in the person's own time zone. Storing local noon keeps the day
// from slipping to the one before or after when someone in another zone reads it.
const pad = (n) => String(n).padStart(2, '0');
function dateOnly(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const fromDateInput = (value) => (value ? new Date(`${value}T12:00`).toISOString() : null);
const today = () => dateOnly(new Date().toISOString());
const sameAnchor = (a, b) => a.kind === b.kind && String(a.ref) === String(b.ref);

function TermInput({ terms, onChange }) {
  const [draft, setDraft] = useState('');
  const add = (raw) => {
    const next = raw
      .split(/[,\n]/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t && !terms.includes(t));
    if (next.length) onChange([...terms, ...next]);
    setDraft('');
  };
  return (
    <div className="term-input">
      {terms.map((term) => (
        <span className="term term-edit" key={term}>
          {term}
          <button type="button" onClick={() => onChange(terms.filter((t) => t !== term))} aria-label={`Remove ${term}`}>
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(event) => (event.target.value.includes(',') ? add(event.target.value) : setDraft(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add(draft);
          } else if (event.key === 'Backspace' && !draft && terms.length) {
            onChange(terms.slice(0, -1));
          }
        }}
        onBlur={() => add(draft)}
        onPaste={(event) => {
          event.preventDefault();
          add(event.clipboardData.getData('text'));
        }}
        placeholder={terms.length ? 'Add another' : 'nosql, wizard, us-hosted'}
        aria-label="Add a watch term"
      />
    </div>
  );
}

function ScopePicker({ anchors, onChange, draft, setDraft }) {
  const projects = useResolver('projects.list').data?.projects || [];
  const [problem, setProblem] = useState('');
  const [resolving, setResolving] = useState(false);

  const add = (extra) => onChange([...anchors, ...extra.filter((a) => !anchors.some((b) => sameAnchor(a, b)))]);
  const everyone = anchors.some((a) => a.kind === 'global');

  async function resolve() {
    const text = draft.trim();
    if (!text) return;
    setResolving(true);
    setProblem('');
    try {
      const result = await call('scope.resolve', { text });
      add(result.anchors);
      setDraft(result.unresolved.join(', '));
      if (result.unresolved.length) setProblem(`Could not find: ${result.unresolved.join(', ')}. Use a work item key, or write label:name or component:name.`);
    } catch (failure) {
      setProblem(failure.message);
    } finally {
      setResolving(false);
    }
  }

  return (
    <div className="scope">
      <div className="chips scope-current">
        {anchors.length ? anchors.map((anchor) => <AnchorChip key={`${anchor.kind}:${anchor.ref}`} anchor={anchor} onRemove={() => onChange(anchors.filter((a) => !sameAnchor(a, anchor)))} />) : <span className="muted">Nothing yet. Pick what this decision governs.</span>}
      </div>
      <div className="scope-add">
        <Button icon="global" disabled={everyone} onClick={() => add([EVERYONE])}>
          Everyone
        </Button>
        <select
          value=""
          onChange={(event) => {
            const project = projects.find((p) => p.id === event.target.value);
            if (project) add([{ kind: 'project', ref: project.id, label: `${project.name} (${project.key})` }]);
          }}
          aria-label="Add a space"
        >
          <option value="">Add a space…</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name} ({project.key})
            </option>
          ))}
        </select>
        <div className="scope-text">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                resolve();
              }
            }}
            placeholder="PAY-12, label:payments, component:api"
            aria-label="Add a work item, label or component"
          />
          <Button busy={resolving} disabled={!draft.trim()} onClick={resolve}>
            Add
          </Button>
        </div>
      </div>
      {problem ? <p className="field-error">{problem}</p> : null}
    </div>
  );
}

const PREVIEW_ROWS = 5;

/** What the decision would run into in the backlog, looked up while its watch terms are being chosen. */
function OpenWork({ draft, onSave }) {
  const [state, setState] = useState({ issues: null, failed: false });
  const watches = draft.watchTerms.length > 0 || alsoWatched(draft).length > 0;
  const signature = JSON.stringify([draft.watchTerms, draft.alternatives, draft.anchors.filter((a) => a.kind === 'issue').map((a) => a.ref)]);

  useEffect(() => {
    if (!watches) return undefined;
    let alive = true;
    setState({ issues: null, failed: false });
    const timer = setTimeout(() => {
      call('openWork.preview', { decision: draft }).then(
        ({ issues }) => alive && setState({ issues, failed: false }),
        () => alive && setState({ issues: null, failed: true })
      );
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // The signature stands for what decides the answer; the draft itself is new on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (!watches || state.failed) return null;
  if (!state.issues) {
    return (
      <div className="open-work" role="status">
        <span className="spinner spinner-sm" /> <span className="muted">Looking for these words in open work</span>
      </div>
    );
  }
  const { issues } = state;
  if (!issues.length) {
    return (
      <div className="open-work" role="status">
        <strong>No open work mentions these</strong>
        <span className="field-hint">New work that does is flagged as soon as it is created.</span>
      </div>
    );
  }
  return (
    <div className="open-work open-work-hits" role="status">
      <strong>
        {issues.length} open work item{issues.length > 1 ? 's' : ''} already mention{issues.length > 1 ? '' : 's'} these
      </strong>
      <ul>
        {issues.slice(0, PREVIEW_ROWS).map((issue) => (
          <li key={issue.id}>
            <IssueLink issueKey={issue.key} />
            <span className="open-work-summary">{issue.summary}</span>
            <span className="open-work-terms">
              {issue.terms.slice(0, 2).map((term) => (
                <Term key={term} hit>
                  {term}
                </Term>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {issues.length > PREVIEW_ROWS ? <span className="field-hint">and {issues.length - PREVIEW_ROWS} more</span> : null}
      {onSave ? <span className="field-hint">Saving flags them for review. No comments are posted on them.</span> : null}
    </div>
  );
}

function Field({ label, hint, required, children }) {
  return (
    <div className="field">
      <label>
        <span className="field-label">
          {label}
          {required ? <em> required</em> : null}
        </span>
        {hint ? <span className="field-hint">{hint}</span> : null}
        {children}
      </label>
    </div>
  );
}

// Text that was typed or read elsewhere and is waiting for this form to open. The id is the
// decision it replaces, or null for a new one.
let handedOver = null;

/** Fills in the next new decision. */
export const startFrom = (form) => {
  handedOver = { id: null, form };
};

const HOW = { contradicts: 'may say the opposite', overlaps: 'covers the same subject' };

/** Said while the decision is being written, when changing course is still free. */
function Related({ related, onReplace }) {
  return related.map(({ decision, kind }) => (
    <Banner
      key={decision.id}
      tone={kind === 'contradicts' ? 'warning' : 'info'}
      icon={kind === 'contradicts' ? 'conflict' : 'lineage'}
      title={`${decision.key} ${HOW[kind]}: ${decision.title}`}
      action={
        <Button icon="swap" onClick={() => onReplace(decision)}>
          Replace it instead
        </Button>
      }
    >
      {decision.statement}
    </Banner>
  ));
}

export default function Editor({ hub, mode, id, issueKey, candidateId, fromInbox, go, canAsk }) {
  const [form, setForm] = useState(BLANK);
  const [origin, setOrigin] = useState(null);
  const [candidate, setCandidate] = useState(null);
  const [loading, setLoading] = useState(mode !== 'new' || Boolean(issueKey) || Boolean(candidateId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Scope text that has been typed but not added yet. Saving adds it first, so a decision meant
  // for one work item is never recorded against everything.
  const [scopeDraft, setScopeDraft] = useState('');

  // Before the first paint, so text brought from elsewhere never shows as an empty form first.
  useLayoutEffect(() => {
    let alive = true;
    async function prepare() {
      if (mode === 'edit' || mode === 'supersede') {
        const { decision } = await read('decisions.get', { id });
        if (!alive) return;
        setOrigin(decision);
        const anchors = decision.anchors.map(({ kind, ref, label }) => ({ kind, ref, label }));
        if (mode === 'edit') {
          setForm({ ...BLANK, ...decision, anchors, reviewBy: dateOnly(decision.reviewBy), decidedAt: dateOnly(decision.decidedAt) });
        } else {
          // The successor keeps the old scope and guardrails; the reasoning is what has to be new.
          const typed = handedOver?.id === id ? handedOver.form : { title: decision.title, statement: decision.statement };
          handedOver = null;
          setForm({ ...BLANK, ...typed, decidedAt: today(), anchors, watchTerms: [...new Set([...decision.watchTerms, ...(typed.watchTerms || [])])] });
        }
      } else if (candidateId) {
        const waiting = (list) => list?.candidates.find((c) => c.id === candidateId);
        const found = waiting(peek('inbox.list')) || waiting(await read('inbox.list'));
        if (!alive) return;
        if (!found) throw new Error('That suggestion is no longer in the inbox.');
        setCandidate(found);
        setForm({
          ...BLANK,
          // The day it was said, which can be long before the day someone records it.
          decidedAt: dateOnly(found.createdAt),
          title: found.suggestedTitle,
          statement: found.excerpt,
          anchors: found.issueId ? [{ kind: 'issue', ref: found.issueId, label: found.issueKey }] : [EVERYONE],
        });
      } else if (issueKey) {
        const result = await call('scope.resolve', { text: issueKey });
        if (alive) setForm({ ...BLANK, decidedAt: today(), anchors: result.anchors.length ? result.anchors : BLANK.anchors });
      } else {
        const written = handedOver?.id === null ? handedOver.form : {};
        handedOver = null;
        setForm({ ...BLANK, decidedAt: today(), ...written });
      }
    }
    prepare()
      .catch((failure) => alive && setError(failure.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [mode, id, issueKey, candidateId]);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setAlternative = (index, patch) => set({ alternatives: form.alternatives.map((a, i) => (i === index ? { ...a, ...patch } : a)) });

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    let anchors = form.anchors;
    try {
      if (scopeDraft.trim()) {
        const typed = await call('scope.resolve', { text: scopeDraft.trim() });
        if (typed.unresolved.length) throw new Error(`Under "Applies to", ${typed.unresolved.join(', ')} could not be found. Correct it or clear the box, then save again.`);
        anchors = [...anchors, ...typed.anchors.filter((a) => !anchors.some((b) => sameAnchor(a, b)))];
        set({ anchors });
        setScopeDraft('');
      }
      if (!anchors.length) throw new Error('Choose what this decision applies to. Pick Everyone if it covers all work.');
    } catch (failure) {
      setError(failure.message);
      setSaving(false);
      return;
    }
    const decision = {
      title: form.title,
      statement: form.statement,
      rationale: form.rationale,
      consequences: form.consequences,
      alternatives: form.alternatives.filter((a) => a.option.trim()),
      watchTerms: form.watchTerms,
      anchors,
    };
    // An untouched date is left out, so saving an edit never rewrites when something was decided.
    const dateChanged = (field) => mode !== 'edit' || form[field] !== dateOnly(origin?.[field]);
    if (dateChanged('reviewBy')) decision.reviewBy = fromDateInput(form.reviewBy);
    if (form.decidedAt && dateChanged('decidedAt')) decision.decidedAt = fromDateInput(form.decidedAt);
    if (mode !== 'supersede') decision.status = form.status;
    try {
      let result;
      if (mode === 'supersede') result = await change('decisions.supersede', { id, decision });
      else if (candidate) result = await change('inbox.resolve', { id: candidate.id, action: 'record', decision });
      else result = await change('decisions.save', { id: mode === 'edit' ? id : undefined, decision });
      const { decision: saved, flagged } = result;
      const title = mode === 'supersede' ? `${saved.key} now replaces ${origin.key}` : `${saved.key} ${mode === 'edit' ? 'updated' : 'recorded'}`;
      // Shown at once; the list that comes back from the backend a moment later replaces it.
      edit('hub.load', undefined, (known) => ({ ...known, list: { ...known.list, decisions: known.list.decisions.map((d) => (d.id === saved.id ? saved : d)) } }));
      if (candidate) edit('inbox.list', undefined, ({ candidates }) => ({ candidates: candidates.filter((c) => c.id !== candidate.id) }));
      notify(title, 'success', flagged ? `${flagged} open work item${flagged > 1 ? 's' : ''} flagged for review.` : undefined);
      go(`/decision/${saved.id}`);
    } catch (failure) {
      setError(failure.message);
      setSaving(false);
    }
  }

  const draft = useMemo(() => ({ ...form, id: mode === 'new' ? null : id, tags: [] }), [form, mode, id]);
  const current = useMemo(() => hub.list.decisions.filter((d) => ACTIVE_STATUSES.includes(d.status)), [hub.list]);
  const related = useMemo(() => (mode === 'new' && form.title.trim().length > 7 ? relatedDecisions(draft, current) : []), [mode, form.title, draft, current]);

  /** The older decision is replaced by this one instead, with everything typed so far. */
  function replaceInstead(older) {
    handedOver = { id: older.id, form };
    go(`/decision/${older.id}/supersede`);
  }

  if (loading) return <Skeleton rows={6} className="skeleton-cards" />;

  const heading = mode === 'edit' ? `Edit ${origin?.key || 'decision'}` : mode === 'supersede' ? `Supersede ${origin?.key || 'decision'}` : 'Record a decision';
  const back = mode === 'new' ? (fromInbox ? '/inbox' : '/') : `/decision/${id}`;

  return (
    <form className="editor" onSubmit={save}>
      <button type="button" className="crumb" onClick={() => go(back)}>
        <Icon name="back" />
        Back
      </button>
      <header className="editor-head">
        <h2>{heading}</h2>
        {canAsk && mode === 'new' ? (
          <Button icon="sparkle" onClick={() => askAgent(candidate?.issueKey || issueKey ? `Draft a decision record from the discussion on ${candidate?.issueKey || issueKey}.` : 'Help me record a decision. Ask me what was decided.')}>
            Draft with Precedent
          </Button>
        ) : null}
      </header>

      {mode === 'supersede' && origin ? (
        <Banner tone="info" icon="lineage" title={`This replaces ${origin.key}: ${origin.title}`}>
          {origin.key} stays in the history, marked superseded, and links here. Its scope and watch terms are carried over below so no guardrail disappears.
        </Banner>
      ) : null}
      {candidate ? (
        <Banner tone="discovery" icon="comment" title={`Captured from ${candidate.issueKey || 'a discussion'}`}>
          “{candidate.excerpt}”
        </Banner>
      ) : null}
      {error ? (
        <Banner tone="danger" icon="warning" title={candidateId && !candidate ? 'Already dealt with' : 'This could not be saved'}>
          {error}
        </Banner>
      ) : null}

      <Related related={related} onReplace={replaceInstead} />

      <div className="editor-grid">
        <div className="editor-main">
          <Field label="Title" required hint="One line someone will recognise in a list.">
            <input value={form.title} onChange={(event) => set({ title: event.target.value })} maxLength={255} placeholder="One relational database is the system of record for every service" required />
          </Field>
          <Field label="What was decided" required hint="State the rule plainly, so that someone can tell whether their work follows it.">
            <textarea value={form.statement} onChange={(event) => set({ statement: event.target.value })} rows={4} required />
          </Field>
          <Field label={mode === 'supersede' ? 'What changed, and why' : 'Why'} hint="The reasoning is what stops the same debate from happening again.">
            <textarea value={form.rationale} onChange={(event) => set({ rationale: event.target.value })} rows={4} />
          </Field>

          <div className="field">
            <span className="field-label">Alternatives considered</span>
            <span className="field-hint">What you chose not to do, and why not.</span>
            {form.alternatives.map((alternative, index) => (
              <div className="alternative-row" key={index}>
                <input value={alternative.option} onChange={(event) => setAlternative(index, { option: event.target.value })} placeholder="Option" aria-label="Alternative" />
                <input value={alternative.reason} onChange={(event) => setAlternative(index, { reason: event.target.value })} placeholder="Why it was rejected" aria-label="Reason it was rejected" />
                <Button kind="subtle" icon="x" aria-label="Remove alternative" onClick={() => set({ alternatives: form.alternatives.filter((_, i) => i !== index) })} />
              </div>
            ))}
            <Button kind="subtle" icon="plus" onClick={() => set({ alternatives: [...form.alternatives, { option: '', reason: '' }] })}>
              Add an alternative
            </Button>
          </div>

          <Field label="Consequences" hint="What this commits the team to, and what would have to happen to revisit it.">
            <textarea value={form.consequences} onChange={(event) => set({ consequences: event.target.value })} rows={3} />
          </Field>
        </div>

        <aside className="editor-side">
          <div className="field">
            <span className="field-label">
              <Icon name="graph" /> Applies to
            </span>
            <span className="field-hint">Work underneath these in the graph inherits the decision: children of an epic, work blocked by an item, everything in a space.</span>
            <ScopePicker anchors={form.anchors} onChange={(anchors) => set({ anchors })} draft={scopeDraft} setDraft={setScopeDraft} />
          </div>

          <div className="field">
            <span className="field-label">
              <Icon name="watch" /> Watch terms
            </span>
            <span className="field-hint">Words that mean someone may be about to go against this. Work that mentions one is flagged the moment it is created.</span>
            <TermInput terms={form.watchTerms} onChange={(watchTerms) => set({ watchTerms })} />
            {form.watchTerms.length || alsoWatched(draft).length ? null : <span className="field-hint">Without watch terms, this decision is shown on work but never raises a flag.</span>}
            <AlsoWatched decision={draft} />
            <OpenWork draft={draft} onSave={hub.session.settings.autoFlag && form.status !== 'retired'} />
          </div>

          {mode !== 'supersede' ? (
            <Field label="Status">
              <select value={form.status} onChange={(event) => set({ status: event.target.value })}>
                <option value="accepted">Accepted: in force</option>
                <option value="proposed">Proposed: not agreed yet</option>
                {mode === 'edit' ? <option value="retired">Retired: no longer applies</option> : null}
              </select>
            </Field>
          ) : null}

          <div className="field-pair">
            <Field label="Decided on">
              <input type="date" value={form.decidedAt} onChange={(event) => set({ decidedAt: event.target.value })} />
            </Field>
            <Field label="Review by">
              <input type="date" value={form.reviewBy} onChange={(event) => set({ reviewBy: event.target.value })} />
            </Field>
          </div>
        </aside>
      </div>

      <footer className="editor-foot">
        <Button kind="primary" type="submit" busy={saving}>
          {mode === 'edit' ? 'Save changes' : mode === 'supersede' ? 'Record replacement' : 'Record decision'}
        </Button>
        <Button kind="subtle" onClick={() => go(back)}>
          Cancel
        </Button>
      </footer>
    </form>
  );
}
