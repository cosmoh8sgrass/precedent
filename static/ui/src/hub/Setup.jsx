import React, { useEffect, useRef, useState } from 'react';
import { askAgent, call, notify, openInNewTab, searchUrl } from '../api.js';
import { Banner, Button, Icon, IssueLink, Lozenge, Spinner, Toggle, ago, useResolver } from '../ui.jsx';

const STARTERS = ['Does moving checkout sessions to a NoSQL document store go against anything we decided?', 'Which decisions are overdue for review?', 'Draft a decision record from the discussion on this work item.'];

function SampleData({ go, setInboxCount }) {
  const [projects, setProjects] = useState(null);
  const [projectKey, setProjectKey] = useState('');
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    // The scenario's own space is preselected when there is one, so re-creating it lands in the same place.
    Promise.all([call('projects.list'), call('sample.status').catch(() => ({}))]).then(
      ([{ projects: list }, { scenario }]) => {
        setProjects(list);
        const preferred = list.find((p) => p.key === scenario?.project?.key) || list.find((p) => p.type === 'software') || list[0];
        if (preferred) setProjectKey(preferred.key);
        if (scenario) setResult((current) => current || scenario);
      },
      (failure) => {
        setProjects([]);
        setError(failure.message);
      }
    );
  }, []);

  async function run(action) {
    setBusy(action);
    setError('');
    try {
      if (action === 'load') {
        setResult(await call('sample.load', { projectKey }));
        notify('Sample scenario created');
      } else {
        const { removed } = await call('sample.clear');
        setResult(null);
        notify(`Removed ${removed} sample decision${removed === 1 ? '' : 's'}`);
      }
      // Both actions change what is waiting in the inbox.
      call('inbox.list').then(({ candidates }) => setInboxCount(candidates.length), () => {});
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card setup-card">
      <h3>
        <Icon name="sparkle" />
        See it working in a minute
      </h3>
      <p>
        Creates a small, realistic scenario in a space you choose: a checkout rebuild with eight recorded decisions and an epic with six work items under it, four of which run into a decision. Sample work items are real Jira work items; sample decisions are marked and can be removed in one click.
      </p>
      {error ? (
        <Banner tone="danger" icon="warning" title="That did not work">
          {error}
        </Banner>
      ) : null}
      {projects === null ? (
        <Spinner />
      ) : projects.length ? (
        <div className="inline-form">
          <select value={projectKey} onChange={(event) => setProjectKey(event.target.value)} aria-label="Space for the sample work">
            {projects.map((project) => (
              <option key={project.id} value={project.key}>
                {project.name} ({project.key})
              </option>
            ))}
          </select>
          <Button kind="primary" busy={busy === 'load'} disabled={!projectKey || Boolean(busy)} onClick={() => run('load')}>
            {result ? 'Create again' : 'Create sample scenario'}
          </Button>
          <Button kind="subtle" busy={busy === 'clear'} disabled={Boolean(busy)} onClick={() => run('clear')}>
            Remove sample decisions
          </Button>
        </div>
      ) : (
        <p className="muted">You need permission to create work items in at least one space.</p>
      )}
      {busy === 'load' ? <p className="hint">Creating work items and decisions. This takes about ten seconds.</p> : null}
      {result ? (
        <div className="sample-result">
          <strong>
            Created {result.decisions} decisions and {Object.values(result.issues).filter(Boolean).length} work items in {result.project.name}.
          </strong>
          <ol>
            <li>
              Open <IssueLink issueKey={result.issues.sessionStore} /> (session store). The Precedent panel on the right shows the decision it runs into, and why. Choose <em>Check with Precedent</em> for the agent's verdict.
            </li>
            <li>
              Open <IssueLink issueKey={result.issues.cache} /> (delivery estimates). It trips the same watch term but stays inside the decision. The agent tells the two apart.
            </li>
            <li>
              Open <IssueLink issueKey={result.issues.stepper} /> (progress stepper).{' '}
              {result.issues.epic ? (
                <>
                  It inherits a decision from its parent <IssueLink issueKey={result.issues.epic} />.
                </>
              ) : (
                'It is covered by a decision recorded on the whole space.'
              )}
            </li>
            <li>
              Open <IssueLink issueKey={result.issues.savedCards} /> (saved cards).{' '}
              {result.linked ? (
                <>
                  It inherits a decision from <IssueLink issueKey={result.issues.sessionStore} />, the work item that blocks it.{' '}
                </>
              ) : null}
              A decision made in its comments is waiting in the{' '}
              <button type="button" className="text-link" onClick={() => go('/inbox')}>
                Inbox
              </button>
              .
            </li>
          </ol>
          <p className="hint">Creating the scenario again adds new work items. The earlier ones stay in the space.</p>
        </div>
      ) : null}
    </section>
  );
}

function Graph() {
  const { data, loading, reload } = useResolver('graph.status');
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState('');

  async function sync() {
    setSyncing(true);
    setSyncNote('');
    try {
      const { result } = await call('graph.sync');
      setSyncNote(result.error ? `Sync finished with a problem: ${result.error}` : `Sent ${result.pushed} decision${result.pushed === 1 ? '' : 's'} to the Teamwork Graph.`);
      await reload({ quiet: true });
    } catch (failure) {
      setSyncNote(failure.message);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="card setup-card">
      <h3>
        <Icon name="graph" />
        Teamwork Graph
      </h3>
      <p>Precedent uses the graph in both directions: it reads how work is related to decide which decisions a work item inherits, and it writes every decision into the graph so Rovo Search and Rovo Chat can find them.</p>
      {loading ? (
        <Spinner />
      ) : (
        <ul className="status-list">
          <li>
            <Lozenge tone={data?.apiReachable ? 'success' : 'warning'}>{data?.apiReachable ? 'Reading' : 'Not available'}</Lozenge>
            <div>
              <strong>Relationships from the graph</strong>
              <small>{data?.apiReachable ? 'Parents, blockers, links and goals are read from the Teamwork Graph API.' : 'The Teamwork Graph API did not answer for your account, so relationships come from Jira links instead. Nothing else changes.'}</small>
            </div>
          </li>
          <li>
            <Lozenge tone={data?.connector.connected ? 'success' : 'neutral'}>{data?.connector.connected ? 'Connected' : 'Not connected'}</Lozenge>
            <div>
              <strong>Decisions in the graph</strong>
              {data?.connector.connected ? (
                <small>
                  {data.connector.lastSyncAt ? `Last sync ${ago(data.connector.lastSyncAt)}, ${data.connector.lastSyncCount ?? 0} sent.` : 'Connected. Waiting for the first sync.'}
                  {data.connector.lastError ? ` Last problem: ${data.connector.lastError}` : ''}
                </small>
              ) : (
                <small>
                  An admin turns this on once: in Atlassian Administration open Apps, then Sites, pick this site, open Connected apps, select Precedent, and on the Connections tab choose Connect next to the Precedent connector. No keys or forms are needed, because the data never leaves Atlassian.
                </small>
              )}
            </div>
            {data?.connector.connected ? (
              <Button busy={syncing} onClick={sync}>
                Sync now
              </Button>
            ) : (
              <Button onClick={() => reload()}>Check again</Button>
            )}
          </li>
        </ul>
      )}
      {syncNote ? <p className="hint">{syncNote}</p> : null}
    </section>
  );
}

function CopyRow({ text }) {
  const [copied, setCopied] = useState(false);
  const shown = useRef(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Jira may not let the frame use the clipboard. Selecting the text still lets the person copy it.
      const range = document.createRange();
      range.selectNodeContents(shown.current);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (!document.execCommand('copy')) return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="copy-row">
      <code ref={shown}>{text}</code>
      <Button icon={copied ? 'check' : 'copy'} onClick={copy}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

const SEARCHES = ['precedentStatus = conflict', 'precedentStatus in (conflict, review)', 'precedentDecision = "PRC-1"'];
const WORKFLOW_PROMPT = 'Check this work item against our recorded decisions. Log a verdict with log-precedent-check for every decision whose watch terms were found.';

/** What makes decisions count outside this app: Jira search, and the workflow work moves through. */
function Workflow() {
  return (
    <section className="card setup-card setup-tall">
      <h3>
        <Icon name="swap" />
        In your workflow, filters and boards
      </h3>
      <p>Let the agent check work as it moves, and stop work that goes against a decision before anyone starts on it. An admin sets this up per workflow.</p>
      <ol className="steps">
        <li>Open a space's settings, then Workflows, and edit the workflow.</li>
        <li>Choose Add agent, pick Precedent and an early transition such as Selected for Development, and give it this prompt:</li>
      </ol>
      <CopyRow text={WORKFLOW_PROMPT} />
      <ol className="steps" start="3">
        <li>Choose Add rule, then Precedent, and put “No open conflict with a recorded decision” on the transition that starts the work, such as In Progress.</li>
        <li>Update the workflow. The agent asks a person to confirm each verdict, and only a confirmed conflict stops the work.</li>
      </ol>
      <p>Every checked work item also carries its status, so it can be searched, filtered and used in automation rules:</p>
      <div className="starters">
        {SEARCHES.map((jql) => (
          <button type="button" key={jql} className="starter" onClick={() => openInNewTab(searchUrl(jql))}>
            <Icon name="search" />
            <code>{jql}</code>
          </button>
        ))}
      </div>
    </section>
  );
}

function Agents({ boot, canAsk }) {
  return (
    <>
      <section className="card setup-card">
        <h3>
          <Icon name="sparkle" />
          Precedent agent in Rovo
        </h3>
        <p>The agent checks proposals against recorded decisions, explains why a decision was made, drafts new records from a discussion, and logs its verdicts on the work item. It only ever cites decisions that exist.</p>
        {canAsk ? (
          <div className="starters">
            {STARTERS.map((prompt) => (
              <button type="button" key={prompt} className="starter" onClick={() => askAgent(prompt)}>
                <Icon name="comment" />
                {prompt}
              </button>
            ))}
          </div>
        ) : canAsk === false ? (
          <p className="muted">Rovo is not turned on for this site. Everything else in Precedent works without it.</p>
        ) : null}
      </section>

      <section className="card setup-card">
        <h3>
          <Icon name="plug" />
          Coding agents, over MCP
        </h3>
        <p>The same tools are exposed as an MCP server, so a coding agent can ask what has been decided before it writes code, and record what it decided afterwards.</p>
        <CopyRow text={boot.mcpUrl} />
        <ol className="steps">
          <li>An admin opens Atlassian Administration, then Apps, Sites, this site, Connected apps, selects Precedent and turns on the tools to expose.</li>
          <li>Add the address above to your client as a remote MCP server.</li>
          <li>The client opens an Atlassian consent screen. Pick this site and approve. Every call then runs with your own Jira permissions.</li>
        </ol>
      </section>
    </>
  );
}

function Automation({ boot }) {
  const [settings, setSettings] = useState(boot.settings);
  const [saving, setSaving] = useState(false);

  async function change(key, value) {
    const previous = settings;
    setSettings({ ...settings, [key]: value });
    setSaving(true);
    try {
      setSettings(await call('settings.save', { settings: { [key]: value } }));
    } catch (failure) {
      setSettings(previous);
      notify('Could not save the setting', 'error', failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card setup-card">
      <h3>
        <Icon name="setup" />
        What Precedent does on its own
      </h3>
      <div className="toggles">
        <Toggle checked={settings.autoFlag} disabled={saving} onChange={(value) => change('autoFlag', value)} label="Flag work that mentions a watch term" hint="Runs when a work item is created or its summary, description, labels or links change." />
        <Toggle checked={settings.autoComment} disabled={saving || !settings.autoFlag} onChange={(value) => change('autoComment', value)} label="Comment on the work item when a new flag is raised" hint="One comment per new flag, never repeated on later edits." />
        <Toggle checked={settings.detectDecisions} disabled={saving} onChange={(value) => change('detectDecisions', value)} label="Look for decisions in comments and new work items" hint="Matches phrases such as “we decided” or “going with”. Matches wait in the Inbox for a person." />
      </div>
    </section>
  );
}

export default function Setup({ boot, go, canAsk, setInboxCount }) {
  return (
    <div className="setup">
      <SampleData go={go} setInboxCount={setInboxCount} />
      <Graph />
      <Agents boot={boot} canAsk={canAsk} />
      <Workflow />
      <Automation boot={boot} />
    </div>
  );
}
