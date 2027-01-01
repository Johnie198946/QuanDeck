import {createRoot} from 'react-dom/client';
import {readPreferences} from './state/preferences';
import {installPressMotion} from './components/ui/pressMotion';
import {LaunchScreen} from './components/ui/LaunchScreen';
import {finishEarlyLaunch, startLaunchField} from './components/ui/launchField';

// Keep the selection panel independent of the project, agent and note UI.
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
    const {ExternalSelectionToolbar} = await import('./components/knowledge/ExternalSelectionToolbar');
    createRoot(document.getElementById('root')!).render(<ExternalSelectionToolbar/>);
    return;
  }
  // The HTML shell is already visible. Don't wait for the workbench or IPC.
  const disposeField = startLaunchField();
  import.meta.hot?.dispose(() => disposeField?.());
  const {startWorkbench} = await import('./startWorkbench');
  return startWorkbench(applyMotion);
}
void start().catch(error => {
  finishEarlyLaunch();
  const root = document.getElementById('root')!;
  const message = error instanceof Error ? error.message : '请重新启动';
  createRoot(root).render(document.documentElement.hasAttribute('data-selection-toolbar')
    ? <span role="alert">{message}</span>
    : <LaunchScreen error={`无法打开 QuanDeck：${message}`} onRetry={() => location.reload()}/>);
});
