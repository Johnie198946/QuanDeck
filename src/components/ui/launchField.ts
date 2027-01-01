import {motionColors} from './motionColors';
import {effectsReduced} from './useReducedEffects';

// Release the early keyboard listener even if loading failed. An earlier Esc
// cancels only the extra intro time, never the workbench's data loading.
export function finishEarlyLaunch() {
  return window.dispatchEvent(new Event('quandeck:before-intro', {cancelable: true}));
}

// The canvas belongs to the prerendered screen, not the data source. The core
// and starlight still animate without a worker or a transferable canvas.
export function startLaunchField() {
  const screen = document.querySelector<HTMLElement>('.qd-launch');
  const canvas = screen?.querySelector<HTMLCanvasElement>('.qd-signal-field');
  const core = screen?.querySelector<HTMLElement>('.qd-signal-core');
  if (screen && canvas && core) return watchField(screen, canvas, core, false);
}

// A new canvas for each mounted view. React Activity can suspend a page
// and restore its DOM, but a transferred canvas cannot be transferred twice.
export function startPageField(core: HTMLElement) {
  const canvas = document.createElement('canvas');
  canvas.className = 'qd-load-field';
  core.prepend(canvas);
  const stop = watchField(core, canvas, core, true);
  return () => { stop?.(); canvas.remove(); };
}

function watchField(screen: HTMLElement, canvas: HTMLCanvasElement, core: HTMLElement, paper: boolean) {
  if (!screen.parentElement || !canvas.transferControlToOffscreen || !window.Worker) return;
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  let worker: Worker | undefined;
  const observer = new MutationObserver(sync);
  const size = new ResizeObserver(() => {
    worker?.postMessage({width: canvas.clientWidth, height: canvas.clientHeight,
      core: core.clientWidth, ratio: devicePixelRatio});
  });

  function dispose() {
    size.disconnect();
    observer.disconnect();
    media.removeEventListener('change', sync);
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('pagehide', dispose);
    worker?.terminate();
    worker = undefined;
  }

  function sync() {
    if (!screen.isConnected || screen.inert) return dispose();
    const paused = document.hidden || screen.hasAttribute('data-failed') || effectsReduced();
    if (worker) {
      worker.postMessage({paused});
    } else if (!paused) {
      try {
        worker = new Worker(new URL('./launchField.worker.ts', import.meta.url), {type:'module'});
        worker.onerror = event => { event.preventDefault(); dispose(); };
        worker.onmessage = dispose;
        const surface = canvas.transferControlToOffscreen();
        worker.postMessage({surface, paper, palette: paper ? motionColors(screen) : undefined}, [surface]);
        size.observe(canvas);
        size.observe(core);
      } catch { dispose(); }
    }
  }

  if (!paper) {
    observer.observe(screen.parentElement, {childList:true});
    observer.observe(screen, {attributes:true, attributeFilter:['inert', 'data-failed']});
  }
  observer.observe(document.documentElement, {attributes:true, attributeFilter:['data-motion']});
  media.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', dispose);
  sync();
  return dispose;
}
