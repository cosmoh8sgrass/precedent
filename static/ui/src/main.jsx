import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { call, setSession } from './api.js';
import Hub from './hub/Hub.jsx';
import Panel from './panel/Panel.jsx';
import './styles.css';

const root = createRoot(document.getElementById('root'));

function Fatal({ message }) {
  return (
    <div className="fatal">
      <h2>Precedent could not start</h2>
      <p>{message}</p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}

function Starting() {
  const [slow, setSlow] = useState(false);
  // The first person to open the app after an install waits while its tables are created.
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="loading loading-page" role="status">
      <span className="spinner" />
      {slow ? <span>Starting Precedent. The first time takes a little longer.</span> : null}
    </div>
  );
}

async function start() {
  // The styles are written against Atlassian design tokens, so the app follows Jira's light or dark theme.
  view.theme.enable().catch((error) => console.warn('Theme could not be applied', error));
  try {
    const boot = await call('bootstrap');
    setSession(boot);
    document.documentElement.dataset.module = boot.moduleType === 'jira:issueContext' ? 'panel' : 'hub';
    root.render(boot.moduleType === 'jira:issueContext' ? <Panel boot={boot} /> : <Hub boot={boot} />);
  } catch (error) {
    root.render(<Fatal message={error.message} />);
  }
}

root.render(<Starting />);
start();
