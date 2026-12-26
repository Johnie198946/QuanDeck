import {createRoot} from 'react-dom/client';
import {readPreferences} from './state/preferences';
import {installPressMotion} from './components/ui/pressMotion';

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
  const {startWorkbench} = await import('./startWorkbench');
  return startWorkbench(applyMotion);
}
void start().catch(error => {
  const root = document.getElementById('root')!;
  const message = document.createElement('p'); message.setAttribute('role', 'alert');
  message.textContent = `QuanDeck 无法打开本地数据：${error instanceof Error ? error.message : '请重新启动'}`;
  root.replaceChildren(message);
});
