import { localValues, protectLegacyDrafts } from './integration/protectedStorage';
import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./quiet.css";
import "./components/layout/workbench-display.css";
import { desktopHost } from './integration/desktop';
import { CONFIGURED_AGENTS_KEY, getConfiguredAgents, isEmptyAgentSetting } from './integration/configuredAgents';
import { readPreferences } from './state/preferences';
import { refreshWorkBuddyReceipt } from './integration/agentConnectionReplacement';
import { gateway, saveGatewaySettings } from './integration/gateway';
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

async function bootstrap(host: ReturnType<typeof desktopHost>, run: string | null) {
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
  return offerAgentWelcome;
}

export async function startWorkbench(applyMotion: () => void) {
  installCustomDropdowns();
  const host = desktopHost();
  const run = host ? new URLSearchParams(location.search).get('run') : null;
  // Load only the requested window, in parallel with the native handshake.
  // The standalone console must never initialize App's project data source.
  const [view, {AgentQuestions}, offerAgentWelcome] = await Promise.all([
    run
      ? import('./components/runtime/RuntimeConsole').then(({RuntimeConsole}) =>
          () => <RuntimeConsole runId={run}/>)
      : import('./App').then(({default: App}) =>
          (welcome: boolean) => <App offerAgentWelcome={welcome}/>),
    import('./components/runtime/AgentQuestions'),
    bootstrap(host, run),
  ]);
  if (host) applyMotion();
  const disposeSegments = installSegmentMotion();
  import.meta.hot?.dispose(disposeSegments);
  ReactDOM.hydrateRoot(document.getElementById('root')!, <React.StrictMode>
    <LaunchBoundary mainWindow={!!host && !run}>
      {host && <AgentQuestions/>}
      {view(offerAgentWelcome)}
    </LaunchBoundary>
  </React.StrictMode>);
}
