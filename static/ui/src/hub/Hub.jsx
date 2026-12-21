import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { view } from '@forge/bridge';
import { askAgent, rovoEnabled } from '../api.js';
import { Button, Icon, Mark } from '../ui.jsx';
import Check from './Check.jsx';
import Decisions from './Decisions.jsx';
import Decision from './Decision.jsx';
import Editor from './Editor.jsx';
import Inbox from './Inbox.jsx';
import Insights from './Insights.jsx';
import Setup from './Setup.jsx';

const TABS = [
  { id: 'decisions', path: '/', label: 'Decisions', icon: 'list' },
  { id: 'check', path: '/check', label: 'Check a plan', icon: 'watch' },
  { id: 'inbox', path: '/inbox', label: 'Inbox', icon: 'inbox' },
  { id: 'insights', path: '/insights', label: 'Insights', icon: 'chart' },
  { id: 'setup', path: '/setup', label: 'Setup', icon: 'setup' },
];

function parseRoute(pathname) {
  const parts = (pathname || '/').split('/').filter(Boolean);
  if (parts[0] === 'decision' && Number(parts[1])) {
    const mode = parts[2] === 'edit' || parts[2] === 'supersede' ? parts[2] : 'decision';
    return { view: mode, tab: 'decisions', id: Number(parts[1]) };
  }
  if (parts[0] === 'new') {
    return {
      view: 'new',
      tab: parts[1] === 'inbox' ? 'inbox' : 'decisions',
      issueKey: parts[1] === 'from' ? parts[2] : null,
      candidateId: parts[1] === 'inbox' ? Number(parts[2]) : null,
    };
  }
  if (['check', 'inbox', 'insights', 'setup'].includes(parts[0])) return { view: parts[0], tab: parts[0] };
  return { view: 'decisions', tab: 'decisions' };
}

/** Jira owns the address bar; this keeps the app's own routes in step with it. */
function useRoute() {
  const [history, setHistory] = useState(null);
  const [pathname, setPathname] = useState(null);
  useEffect(() => {
    let stop = null;
    view.createHistory().then(
      (created) => {
        setHistory(created);
        setPathname(created.location.pathname);
        stop = created.listen((location) => setPathname(location.pathname));
      },
      // Without Jira's history the app still navigates; only the address bar stops following.
      () => setPathname('/')
    );
    return () => stop?.();
  }, []);
  const go = useCallback((to) => (history ? history.push(to) : setPathname(to)), [history]);
  return { pathname, go };
}

export default function Hub({ boot }) {
  const { pathname, go } = useRoute();
  const [inboxCount, setInboxCount] = useState(boot.counts.inbox);
  // null until the bridge answers, so nothing claims Rovo is off while the answer is still on its way
  const [canAsk, setCanAsk] = useState(null);
  const route = useMemo(() => parseRoute(pathname), [pathname]);

  useEffect(() => {
    rovoEnabled().then(setCanAsk, () => setCanAsk(false));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (pathname === null) return null;

  const shared = { boot, go, canAsk, setInboxCount };

  return (
    <div className="hub">
      <header className="hub-head">
        <div className="brand" onClick={() => go('/')} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && go('/')}>
          <Mark />
          <div>
            <h1>Precedent</h1>
            <p>What your team already decided, where the work happens.</p>
          </div>
        </div>
        <div className="hub-actions">
          {canAsk ? (
            <Button kind="default" icon="sparkle" onClick={() => askAgent('What can you help me with?')}>
              Ask Precedent
            </Button>
          ) : null}
          <Button kind="primary" icon="plus" onClick={() => go('/new')}>
            Record decision
          </Button>
        </div>
      </header>

      <nav className="tabs" aria-label="Precedent sections">
        {TABS.map((tab) => (
          <button key={tab.id} type="button" className={`tab ${route.tab === tab.id ? 'tab-on' : ''}`} onClick={() => go(tab.path)} aria-current={route.tab === tab.id ? 'page' : undefined}>
            <Icon name={tab.icon} />
            {tab.label}
            {tab.id === 'inbox' && inboxCount > 0 ? <span className="count">{inboxCount}</span> : null}
          </button>
        ))}
      </nav>

      <main className="hub-main">
        {route.view === 'decisions' ? <Decisions {...shared} /> : null}
        {route.view === 'decision' ? <Decision key={route.id} id={route.id} {...shared} /> : null}
        {route.view === 'edit' || route.view === 'supersede' ? <Editor key={`${route.view}-${route.id}`} mode={route.view} id={route.id} {...shared} /> : null}
        {route.view === 'new' ? <Editor key={`new-${route.issueKey}-${route.candidateId}`} mode="new" issueKey={route.issueKey} candidateId={route.candidateId} {...shared} /> : null}
        {route.view === 'check' ? <Check {...shared} /> : null}
        {route.view === 'inbox' ? <Inbox {...shared} /> : null}
        {route.view === 'insights' ? <Insights {...shared} /> : null}
        {route.view === 'setup' ? <Setup {...shared} /> : null}
      </main>
    </div>
  );
}
