import {effectsReduced} from './useReducedEffects';

// The canvas belongs to the prerendered screen, not the data source. The CSS
// layers remain animated even when a worker or transferable canvas is unavailable.
export function startLaunchField() {
  const screen = document.querySelector<HTMLElement>('.qd-launch');
  const canvas = screen?.querySelector<HTMLCanvasElement>('.qd-signal-field');
  const core = screen?.querySelector<HTMLElement>('.qd-signal-core');
  if (!screen?.parentElement || !canvas?.transferControlToOffscreen || !core || !window.Worker) return;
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
    if (!screen?.isConnected || screen.inert) return dispose();
    const paused = document.hidden || screen.hasAttribute('data-failed') || effectsReduced();
    if (worker) {
      worker.postMessage({paused});
    } else if (!paused && canvas && core) {
      try {
        worker = new Worker(new URL('./launchField.worker.ts', import.meta.url), {type:'module'});
        worker.onerror = event => { event.preventDefault(); dispose(); };
        worker.onmessage = dispose;
        const surface = canvas.transferControlToOffscreen();
        worker.postMessage({surface}, [surface]);
        size.observe(canvas);
        size.observe(core);
      } catch { dispose(); }
    }
  }

  observer.observe(screen.parentElement, {childList:true});
  observer.observe(screen, {attributes:true, attributeFilter:['inert', 'data-failed']});
  observer.observe(document.documentElement, {attributes:true, attributeFilter:['data-motion']});
  media.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', dispose);
  sync();
  return dispose;
}
