import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ExternalSelectionToolbar } from "./components/knowledge/ExternalSelectionToolbar";
import "./index.css";
import "./quiet.css";
import "./components/layout/workbench-display.css";
import { desktopHost } from './integration/desktop';
import { getConfiguredAgents } from './integration/configuredAgents';
import { refreshWorkBuddyReceipt } from './integration/agentConnectionReplacement';
import { gateway, saveGatewaySettings } from './integration/gateway';
import { AgentQuestions } from './components/runtime/AgentQuestions';
import { RuntimeConsole } from './components/runtime/RuntimeConsole';
import { readPreferences } from './state/preferences';
import { installPressMotion } from './components/ui/pressMotion';
import { installSegmentMotion } from './components/ui/segmentMotion';

import { installCustomDropdowns } from '../ui/workbench/customDropdowns';
import '../ui/workbench/design.css';
import '../ui/workbench/task-views.css';
import '../ui/workbench/dropdown-review.css';
import './components/layout/desktop-glass.css';
import '../ui/workbench/component-surfaces.css';
import '../ui/workbench/header-controls.css';
import './components/ui/surface-motion.css';

async function start() {
  document.documentElement.dataset.workbench = 'desktop';
  const applyMotion = (event?: StorageEvent) => {
    if (event?.key && event.key !== 'quandeck.preferences.v1') return;
    document.documentElement.dataset.motion = readPreferences().reduceMotion ? 'reduced' : 'system';
  };
  applyMotion();
  // The selection strip and the runtime console don't mount ProductNavigation.
  window.addEventListener('storage', applyMotion);
  const disposePress = installPressMotion();
  import.meta.hot?.dispose(() => { disposePress(); window.removeEventListener('storage', applyMotion); });
  if (new URLSearchParams(location.search).has('selection-toolbar')) {
    document.documentElement.dataset.selectionToolbar = '';
    ReactDOM.createRoot(document.getElementById('root')!).render(<ExternalSelectionToolbar/>);
    return;
  }
  installCustomDropdowns();
  const host = desktopHost();
  if (host) {
    const keys = ['quandeck.projects.v1', 'quandeck.configured-agents.v1', 'quandeck.preferences.v1'];
    const values = await host.bootstrap(Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])));
    // A successful desktop bootstrap has imported legacy browser data into the
    // authoritative backend. Never mirror the whole project archive in each window.
    for (const [key, value] of Object.entries(values)) {
      if (key === 'quandeck.projects.v1' || value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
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
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{host && <AgentQuestions/>}{run && host ? <RuntimeConsole runId={run} /> : <App />}</React.StrictMode>);
}
void start().catch(error => {
  const root = document.getElementById('root')!;
  const message = document.createElement('p'); message.setAttribute('role', 'alert');
  message.textContent = `QuanDeck 无法打开本地数据：${error instanceof Error ? error.message : '请重新启动'}`;
  root.replaceChildren(message);
});
