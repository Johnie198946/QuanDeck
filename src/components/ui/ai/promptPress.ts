// Keep pointer releases observable outside the button, even if stopped by a
// child. The textarea losing focus to the button is not a window blur.
export function observePromptPress(
  host: Window,
  pointerId: number,
  finish: (cancelled: boolean) => void,
) {
  const controller = new AbortController();
  const {signal} = controller;
  function end(cancelled: boolean) {
    if (signal.aborted) return;
    controller.abort();
    finish(cancelled);
  }
  const capture = {signal, capture: true};
  host.addEventListener('pointerup', e => {
    if (e.pointerId === pointerId) end(false);
  }, capture);
  host.addEventListener('pointercancel', e => {
    if (e.pointerId === pointerId) end(true);
  }, capture);
  host.addEventListener('keydown', e => {
    if (e.key === 'Escape') end(true);
  }, capture);
  host.addEventListener('blur', e => {
    if (e.target === host) end(true);
  }, {signal});
  return () => end(false);
}
