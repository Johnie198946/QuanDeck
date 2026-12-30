import { localValues, protectLegacyDrafts } from './integration/protectedStorage';
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./quiet.css";
import "./components/layout/workbench-display.css";
import { desktopHost } from './integration/desktop';
import { CONFIGURED_AGENTS_KEY, getConfiguredAgents, isEmptyAgentSetting } from './integration/configuredAgents';
import { readPreferences } from './state/preferences';
import { refreshWorkBuddyReceipt } from './integration/agentConnectionReplacement';
import { gateway, saveGatewaySettings } from './integration/gateway';
import { AgentQuestions } from './components/runtime/AgentQuestions';
import { RuntimeConsole } from './components/runtime/RuntimeConsole';
import { installSegmentMotion } from './components/ui/segmentMotion';
import { LaunchBoundary } from './components/ui/LaunchBoundary';

import { installCustomDropdowns } from '../ui/workbench/customDropdowns';
import '../ui/workbench/design.css';
import '../ui/workbench/task-views.css';
import '../ui/workbench/dropdown-review.css';
import './components/layout/desktop-glass.css';
import '../ui/workbench/component-surfaces.css';
import '../ui/workbench/header-controls.css';
import './components/ui/secondary-surfaces.css';
import './components/ui/surface-motion.css';

export async function startWorkbench(applyMotion: () => void) {
  installCustomDropdowns();
  const host = desktopHost();
  let offerAgentWelcome = false;
  if (host) {
    const keys = ['quandeck.projects.v1', CONFIGURED_AGENTS_KEY, 'quandeck.preferences.v1'];
    const values = await host.bootstrap(Object.fromEntries(keys.map(key => [key, localValues.getItem(key)])));
    // A successful desktop bootstrap has imported legacy browser data into the
    // authoritative backend. Never mirror the whole project archive in each window.
    for (const [key, value] of Object.entries(values)) {
      if (key === 'quandeck.projects.v1' || value === null) localStorage.removeItem(key);
      else localValues.setItem(key, value);
    }
    protectLegacyDrafts();
    offerAgentWelcome = isEmptyAgentSetting(values[CONFIGURED_AGENTS_KEY]) && !readPreferences().agentWelcomeDismissed;
    saveGatewaySettings(await host.getConnection());
    host.onStorageError(message => window.dispatchEvent(new CustomEvent('quandeck:storage-error', { detail: message })));
  }
  const run = new URLSearchParams(location.search).get('run');
  if (host && !run) {
    // Older desktop-only connections have an identity but no task capabilities. Recheck
    // once on startup without sending a prompt; unavailable clients can retry in Settings.
    void (async () => {
      for (const config of getConfiguredAgents().filter(item => item.tool === 'workbuddy' && item.connectionId && !item.capabilities?.dispatch)) {
        try {
          const receipt = await gateway.testConnection({tool:config.tool,agentId:config.agentId,projectPath:config.projectPath,
            binary:config.binary,nodePath:config.nodePath,displayName:config.displayName});
          await refreshWorkBuddyReceipt(config, receipt);
        } catch { /* Keep the existing preference when detection fails or the profile was edited. */ }
      }
    })();
  }
  if (host) applyMotion();
  const disposeSegments = installSegmentMotion();
  import.meta.hot?.dispose(disposeSegments);
  ReactDOM.hydrateRoot(document.getElementById('root')!, <React.StrictMode>
    <LaunchBoundary mainWindow={!!host && !run}>
      {host && <AgentQuestions/>}
      {run && host ? <RuntimeConsole runId={run} /> : <App offerAgentWelcome={offerAgentWelcome}/>}
    </LaunchBoundary>
  </React.StrictMode>);
}
