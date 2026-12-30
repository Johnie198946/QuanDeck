type Box = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>;

const gap = 12;
const prompt = '[data-slot="prompt-box"]';
const nav = '.qr-library-rail';

// Reserve the end of PromptField's short height animation. The composer
// may grow upwards (conversation) or downwards (capture). Either edge
// can move between a pointer event and the next resize notification.
function editorBox(el: Element): Box {
  const rect = el.getBoundingClientRect();
  const field = el.querySelector('textarea');
  const effect = field?.getAnimations().find(run => run.id === 'prompt-grow')?.effect;
  if (!field || !(effect instanceof KeyframeEffect)) return rect;
  const height = Number.parseFloat(String(effect.getKeyframes().at(-1)?.height));
  const extra = height - field.getBoundingClientRect().height;
  return extra > 0
    ? {left: rect.left, right: rect.right, top: rect.top - extra, bottom: rect.bottom + extra}
    : rect;
}

// Start at the page's own toast position, including the map's horizontal
// alignment. Move only in the vertical bands left free by visible composers.
export function toastPlacement(stack: Box, inputs: Box[], height: number) {
  const bands: {start: number; end: number}[] = [];
  let start = gap;
  const end = height - gap;
  const obstacles = inputs.filter(b => b.left < stack.right && b.right > stack.left &&
    b.top < height && b.bottom > 0 && b.right > b.left && b.bottom > b.top);
  for (const box of obstacles.sort((a,b) => a.top - b.top)) {
    if (box.top - gap > start) bands.push({start, end: box.top - gap});
    start = Math.max(start, box.bottom + gap);
  }
  if (end > start) bands.push({start, end});

  const size = stack.bottom - stack.top;
  let best = {shift: 0, room: 0};
  for (const band of bands) {
    const room = Math.min(size, band.end - band.start);
    const bottom = Math.min(band.end, Math.max(band.start + room, stack.bottom));
    const shift = bottom - stack.bottom;
    if (room > best.room || (room === best.room && Math.abs(shift) < Math.abs(best.shift))) {
      best = {shift, room};
    }
  }
  return best;
}

export function keepPromptsClear(stack: HTMLElement) {
  let inputs: Element[] = [];
  let navigation: Element | null = null;
  let newest: HTMLElement | undefined;
  let shift = 0;
  let frame = 0;
  stack.style.removeProperty('translate');
  stack.style.removeProperty('max-height');
  stack.removeAttribute('data-scrollable');
  function place() {
    const rows = Array.from(stack.children) as HTMLElement[];
    const last = rows[rows.length - 1];
    const rect = stack.getBoundingClientRect();
    if (!last || !rect.width) return;
    // Layout offsets ignore the entrance/exit transforms on individual rows.
    const height = last.offsetTop + last.offsetHeight;
    const bottom = rect.bottom - shift;
    const base = {left: rect.left, right: rect.right, top: bottom - height, bottom};
    const boxes = inputs.filter(el => el.checkVisibility({visibilityProperty: true}));
    const bar = navigation?.checkVisibility({visibilityProperty:true}) ? navigation.getBoundingClientRect() : undefined;
    const floor = bar && bar.width > bar.height && bar.top > innerHeight / 2 ? bar.top : innerHeight;
    let next = toastPlacement(base, boxes.map(editorBox), floor);
    // A very tall draft or attachment tray may itself fill the viewport.
    // Keep its action row usable even when the full editor cannot fit.
    if (next.room < Math.min(48, height)) {
      const buttons = boxes.flatMap(el => Array.from(el.querySelectorAll('button'), b => b.getBoundingClientRect()));
      next = toastPlacement(base, buttons, floor);
    }
    // Align with a whole receipt when possible. Older ones stay scrollable,
    // and a user scrolling back must not be pulled to the end on every frame.
    const clipped = next.room > 0 && next.room < height;
    const first = clipped ? rows.find(row => height - row.offsetTop <= next.room) ?? last : rows[0];
    const limit = clipped ? Math.min(next.room, height - first.offsetTop) + 'px' : '';
    const follow = newest !== last || stack.style.maxHeight !== limit;
    const top = first.offsetTop;
    newest = last;
    shift = next.shift;
    stack.style.translate = shift ? '0 ' + shift + 'px' : '';
    stack.toggleAttribute('data-scrollable', clipped);
    stack.style.maxHeight = limit;
    if (clipped && follow) stack.scrollTop = top;
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); });
  }
  // Native field-sizing changes the box without mutating its inline height.
  // Queue the check before the first frame of a paste, only while notices exist.
  function input(event: Event) {
    const field = event.target;
    if (field instanceof HTMLTextAreaElement && !field.style.height && field.closest(prompt)) queue();
  }
  // ResizeObserver already runs before paint. Scheduling another frame here
  // would briefly leave the notice on top of a growing editor. Observe each
  // row, not the stack whose max-height we change during placement.
  const resize = new ResizeObserver(place);
  function bind() {
    inputs = Array.from(document.querySelectorAll(prompt));
    navigation = document.querySelector(nav);
    resize.disconnect();
    for (const el of [...inputs, ...stack.children, navigation]) {
      if (el) resize.observe(el, {box: 'border-box'});
    }
    mutation.disconnect();
    mutation.observe(document.body, {childList: true, subtree: true});
    // The JS sizing fallback changes inline height synchronously.
    for (const el of inputs) {
      const field = el.querySelector('textarea');
      if (field) mutation.observe(field, {attributeFilter: ['style']});
    }
    place();
  }
  // A task-created receipt can outlive the drawer that opened the chat.
  const mutation = new MutationObserver(records => {
    if (records.some(r => r.target === stack || [...r.addedNodes, ...r.removedNodes].some(n =>
      n instanceof Element && (n.matches(prompt) || n.querySelector(prompt))))) bind();
    else if (records.some(r => r.type === 'attributes')) place();
  });
  bind();
  document.addEventListener('input', input, true);
  window.addEventListener('resize', queue);
  window.addEventListener('scroll', queue, true);
  return () => {
    cancelAnimationFrame(frame);
    mutation.disconnect();
    resize.disconnect();
    document.removeEventListener('input', input, true);
    window.removeEventListener('resize', queue);
    window.removeEventListener('scroll', queue, true);
  };
}
