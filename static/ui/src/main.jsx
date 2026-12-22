import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { openStore } from './store.js';
import Hub from './hub/Hub.jsx';
import Panel from './panel/Panel.jsx';
import './styles.css';

// The styles are written against Atlassian design tokens, so the app follows Jira's light or dark theme.
view.theme.enable().catch((error) => console.warn('Theme could not be applied', error));

view.getContext().then(({ accountId, cloudId, extension }) => {
  openStore(`${cloudId} ${accountId}`);
  const onIssue = extension.type === 'jira:issueContext';
  document.documentElement.dataset.module = onIssue ? 'panel' : 'hub';
  createRoot(document.getElementById('root')).render(onIssue ? <Panel issueId={extension.issue.id} /> : <Hub />);
});
