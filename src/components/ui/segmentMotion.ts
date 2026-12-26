import {rubberStops, type SegmentBox as Rect} from './rubberSegment';
import {connectSegmentInput} from './segmentInput';
import {revealSurface} from './surfaceMotion';
import './segment-motion.css';

// Active-record lists, calendars and independent switches also use aria-pressed.
// Only view selectors and exclusive control groups own a moving selection surface.
const tracks = ':is(' + [
  '[data-segment-control]', '[role="tablist"]', '.qd-seg[role="radiogroup"]',
  '.qh-schedule-views', '.qhp-view-mode', '.qht-scales', '.qh-shelf-bar>[role="group"]',
  '.qp-segments', '.qm-project-filters', '.qm-inspector-nav', '.qm-views', '.qp-tabs', '.qi-filters',
  '.qd-idea-detail-tabs', '.qd-method-tabs', '.qd-memory-views', '.qd-dashboard-dimensions', '.qd-map-view-switch',
  '.qd-project-toolbar>nav', '.qd-overview-scope nav', '.qd-results-sections', '.qr-tabs', '.qd-filters[role="toolbar"]',
  '.qd-os-toggle', '.qd-dsh-mode', '.qd-rail-tabs', '.qd-chips[role="group"]', '.qd-health-switcher',
  '.qh-quick-state', '.qh-home-view-switch', '.qh-task-status-filters', '.qr-book-filter', '.ql-files-filter',
  '.qds-mobile', '.qds-segment', '.qds-map-tabs', '.qds-pills', '.qds-date-strip', '.qr-itinerary-views',
  '.qcr-areas', '.qdx-facets', '.qfp-bounds', '.qgrowth-nav', '.qpg-segments', '.qpa-view-strip',
  '.qd-directory-segments', '.qpm-log-kinds', '.qpm-filters', '.qpm-groups', '.qtrip-day-strip',
  '.qspace-nav', '.qsc-preview-modes', '.qd-library-mode',
  '.q-shift-selector>.qd-header-controls', '.qmr-content-tabs', '.qn-cal-tabs', '.qs-stay-tabs',
  '.q-progress-tabs[role=group]', '.qpa-collection-tabs[role=group]',
  '.qr-pd-tabs', '.qr-floating-tabs', '.qmr-mode', '.qm-overview-filters', '.qh-time-choices', '.qd-lesson-effects-actions',
].join(',') + '):not([data-segment-motion="off"])';
const activeOption = [
  '[aria-selected="true"]', '[aria-checked="true"]', '[aria-pressed="true"]',
  '[aria-current]:not([aria-current="false"])', '.is-on', '.is-active', '.is-selected',
].join(',');

const properties = {
  x: '--qd-segment-x',
  y: '--qd-segment-y',
  width: '--qd-segment-w',
  height: '--qd-segment-h',
} as const;
type Axis = keyof typeof properties;
const axes = Object.keys(properties) as Axis[];
type Skin = { kind: 'line' | 'fill'; height: number };
interface TrackState {
  buttons: HTMLElement[];
  selected?: HTMLElement;
  rect?: Rect;
  skin?: Skin;
  animation?: Animation;
  panelAnimation?: Animation;
  disconnect?: () => void;
  released?: boolean;
}
const installs = new WeakMap<Document, () => void>();

function hasColor(color: string) {
  return Boolean(color) && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)' && !/\/\s*0(?:\.0+)?\s*\)$/.test(color);
}

function readSelectionStyle(track: HTMLElement, selected: HTMLElement, buttons: HTMLElement[]): Skin {
  // Restore the route's own active styling for this measurement, before the browser paints.
  delete track.dataset.qdSegmentPaint;
  delete track.dataset.qdSegmentPosition;
  if (getComputedStyle(track).position === 'static') track.dataset.qdSegmentPosition = '';

  const style = getComputedStyle(selected);
  const after = getComputedStyle(selected, '::after');
  const afterHeight = parseFloat(after.height);
  const afterLine = after.content !== 'none' && after.content !== 'normal' &&
    hasColor(after.backgroundColor) && afterHeight <= 5;
  const bottom = parseFloat(style.borderBottomWidth) || 0;
  const top = parseFloat(style.borderTopWidth) || 0;
  const borderLine = bottom > 0 && hasColor(style.borderBottomColor) && (!top || !hasColor(style.borderTopColor));
  const textOnly = !hasColor(style.backgroundColor) && style.boxShadow === 'none' && !top;
  const kind = afterLine || borderLine || textOnly ? 'line' : 'fill';

  let color = style.backgroundColor;
  if (kind === 'line') {
    color = afterLine ? after.backgroundColor : borderLine ? style.borderBottomColor : style.color;
  }
  // On dark pills keep the ink legible as an edge crosses a label.
  const rgb=color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  track.toggleAttribute('data-qd-segment-dark', kind==='fill' && !!rgb && rgb.slice(1).every(n=>Number(n)<105));
  const inactive = buttons.find(button => button !== selected);
  track.style.setProperty('--qd-segment-weight', inactive ? getComputedStyle(inactive).fontWeight : style.fontWeight);
  track.style.setProperty('--qd-segment-color', color);
  track.style.setProperty('--qd-segment-radius', kind === 'line' ? '1px' : style.borderRadius);
  track.style.setProperty('--qd-segment-border', kind === 'fill' && top > 0 ? style.borderTop : '0 solid transparent');
  track.style.setProperty('--qd-segment-shadow', kind === 'fill' ? style.boxShadow : 'none');
  track.dataset.qdSegmentPaint = kind;
  return {kind, height: afterLine ? afterHeight : bottom || 2};
}

function targetRect(track: HTMLElement, button: HTMLElement, skin: Skin): Rect {
  const outer = track.getBoundingClientRect();
  const inner = button.getBoundingClientRect();
  // Offsets are in the track's scrolling coordinate system, even under a scaled ancestor or in RTL.
  const scaleX = outer.width / track.offsetWidth;
  const scaleY = outer.height / track.offsetHeight;
  const x = (inner.left - outer.left) / scaleX - track.clientLeft + track.scrollLeft;
  const y = (inner.top - outer.top) / scaleY - track.clientTop + track.scrollTop;
  const width = inner.width / scaleX;
  const height = inner.height / scaleY;
  return skin.kind === 'line' ? {x, y: y + height - skin.height, width, height: skin.height} : {x, y, width, height};
}

function pose(rect: Rect, offset: number, easing?: string): Keyframe {
  return {
    [properties.x]: rect.x + 'px', [properties.y]: rect.y + 'px',
    [properties.width]: rect.width + 'px', [properties.height]: rect.height + 'px',
    offset, easing,
  };
}

function moveIndicator(track: HTMLElement, state: TrackState, to: Rect, animate: boolean, jump=0, flick=false) {
  let from = state.rect;
  if (state.animation) {
    // A rapid reversal starts from the pixel currently on screen, not the previous destination.
    const live = getComputedStyle(track);
    const current = (axis: Axis) => parseFloat(live.getPropertyValue(properties[axis]));
    from = {x: current('x'), y: current('y'), width: current('width'), height: current('height')};
    state.animation.cancel();
    state.animation = undefined;
  }
  delete track.dataset.qdSegmentMoving;
  state.rect = to;
  for (const axis of axes) track.style.setProperty(properties[axis], to[axis] + 'px');
  if (!animate || !from || !Object.values(from).every(Number.isFinite) || !track.animate || !('registerProperty' in CSS)) return;

  if (axes.every(axis=>Math.abs(to[axis]-from![axis])<.25)) return;
  const stops = rubberStops(from,to,jump,flick);
  const duration = stops[stops.length-1].ms;
  const animation = track.animate(stops.map(({box,ms,ease})=>pose(box,ms/duration,ease)), {duration});
  track.dataset.qdSegmentMoving='';
  animation.id = 'qd-segment-selection';
  state.animation = animation;
  animation.onfinish = () => {
    if (state.animation === animation) {
      state.animation = undefined;
      delete track.dataset.qdSegmentMoving;
      animation.cancel(); // The underlying style already holds the destination.
    }
  };
}

export function installSegmentMotion(doc: Document = document): () => void {
  const existing = installs.get(doc);
  if (existing) return existing;
  const win = doc.defaultView;
  if (!win) return () => {};
  const states = new Map<HTMLElement, TrackState>();
  const owners = new WeakMap<Element, HTMLElement>();
  const dirty = new Set<HTMLElement>();
  const restyle = new Set<HTMLElement>();
  const reducedMotion = win.matchMedia('(prefers-reduced-motion: reduce)');
  const forcedColors = win.matchMedia('(forced-colors: active)');
  let frame = 0;

  const resize = new ResizeObserver(entries => {
    for (const {target} of entries) {
      const track = owners.get(target);
      if (track) queue(track);
    }
  });

  function queue(track: HTMLElement, themeChanged = false) {
    dirty.add(track);
    if (themeChanged) restyle.add(track);
    requestFrame();
  }

  function requestFrame() {
    if (!frame) frame = win!.requestAnimationFrame(flush);
  }

  function scan(root: Element) {
    if (root instanceof HTMLElement && root.matches(tracks)) queue(root);
    for (const track of root.querySelectorAll<HTMLElement>(tracks)) queue(track);
  }

  function refresh() {
    for (const track of states.keys()) queue(track, true);
    scan(doc.documentElement);
  }

  function unobserveOption(button: HTMLElement) {
    delete button.dataset.qdSegmentOption;
    delete button.dataset.qdSegmentSelected;
    resize.unobserve(button);
    owners.delete(button);
  }

  function release(track: HTMLElement, state: TrackState) {
    state.animation?.cancel();
    state.panelAnimation?.cancel();
    state.disconnect?.();
    resize.unobserve(track);
    owners.delete(track);
    for (const button of state.buttons) unobserveOption(button);
    delete track.dataset.qdSegmentTrack;
    delete track.dataset.qdSegmentDark;
    delete track.dataset.qdSegmentMoving;
    delete track.dataset.qdSegmentPaint;
    delete track.dataset.qdSegmentPosition;
    const appearance = ['weight', 'color', 'radius', 'border', 'shadow'].map(name => '--qd-segment-' + name);
    for (const name of [...Object.values(properties), ...appearance]) track.style.removeProperty(name);
    states.delete(track);
  }

  function observeOptions(track: HTMLElement, state: TrackState, buttons: HTMLElement[]) {
    if (buttons.length === state.buttons.length && buttons.every((button, i) => button === state.buttons[i])) return;
    for (const button of state.buttons) {
      if (!buttons.includes(button)) unobserveOption(button);
    }
    for (const button of buttons) {
      button.dataset.qdSegmentOption = '';
      owners.set(button, track);
      resize.observe(button);
    }
    state.buttons = buttons;
  }

  const reduced = () => doc.documentElement.dataset.motion === 'reduced' || reducedMotion.matches;

  function register(track:HTMLElement): TrackState {
    const state:TrackState={buttons:[]};
    state.disconnect=connectSegmentInput(track, {
      buttons:()=>state.buttons, selected:()=>state.selected, reduced,
      box:button=>targetRect(track,button,state.skin!),
      move:box=>moveIndicator(track,state,box,false),
      settle:flick=>{state.released=flick;queue(track)},
    });
    states.set(track,state);
    owners.set(track,track);
    resize.observe(track);
    track.dataset.qdSegmentTrack='';
    return state;
  }

  function update(track: HTMLElement) {
    let state = states.get(track);
    const buttons = Array.from(track.children).filter((node): node is HTMLElement =>
      node instanceof HTMLElement && node.matches('button,a[role=tab],[role=tab],[role=radio]'));
    if (!track.isConnected || !track.matches(tracks) || forcedColors.matches || buttons.length < 2) {
      if (state) release(track, state);
      return;
    }
    if (!state) state=register(track);
    observeOptions(track, state, buttons);
    const selections = buttons.filter(button => button.matches(activeOption));
    const selected = selections.length===1 ? selections[0] : undefined;
    if (state.panelAnimation && (reduced() || selected !== state.selected || !track.offsetWidth)) {
      state.panelAnimation.cancel();
      state.panelAnimation = undefined;
    }
    if (!selected || !track.offsetWidth || !track.offsetHeight || !selected.offsetWidth) {
      if (state.selected) delete state.selected.dataset.qdSegmentSelected;
      state.animation?.cancel();
      state.animation = undefined;
      state.rect = undefined;
      state.selected = undefined;
      state.released = undefined;
      delete track.dataset.qdSegmentDrag;
      delete track.dataset.qdSegmentMoving;
      delete track.dataset.qdSegmentDark;
      delete track.dataset.qdSegmentPaint;
      return;
    }

    const changed = Boolean(state.selected && state.selected !== selected);
    const jump = state.selected ? buttons.indexOf(selected)-buttons.indexOf(state.selected) : 0;
    // Follow the real tab selection, including arrow keys. A drag preview or
    // a new render of the same option must not replay the content entrance.
    if (changed && jump && !reduced() && selected.matches('[role=tab][aria-controls]')) {
      const panel = doc.getElementById(selected.getAttribute('aria-controls')!);
      if (panel?.matches('[role=tabpanel]:not([hidden])')) {
        const animation = revealSurface(panel, 'panel', jump);
        if (animation) {
          state.panelAnimation = animation;
          animation.onfinish = () => {
            if (state.panelAnimation === animation) state.panelAnimation = undefined;
          };
        }
      }
    }
    if (!changed && track.dataset.qdSegmentHeld!==undefined) return;
    if (!state.skin || state.selected !== selected || restyle.has(track)) {
      if (state.selected) delete state.selected.dataset.qdSegmentSelected;
      state.skin = readSelectionStyle(track, selected, buttons);
      selected.dataset.qdSegmentSelected = '';
    }
    state.selected = selected;
    const target = targetRect(track, selected, state.skin);
    const previous = state.rect;
    const stable = previous && axes.every(axis => Math.abs(target[axis] - previous[axis]) < .25);
    // Do not steal touch panning from long itineraries, vertical settings or wrapped chips.
    const draggable = state.skin.kind==='fill' && track.scrollWidth<=track.clientWidth+1
      && track.clientHeight<target.height*1.8 && buttons.every(button=>button.tagName==='BUTTON');
    track.toggleAttribute('data-qd-segment-drag',draggable);
    const held = state.released !== undefined;
    if (changed || !stable || held || (reduced() && state.animation)) {
      const moving = changed || held || Boolean(!stable && state.animation);
      moveIndicator(track,state,target,moving && !reduced(),held?0:jump,!!state.released);
    }
    state.released=undefined;
  }

  function flush() {
    frame = 0;
    for (const track of dirty) update(track);
    dirty.clear();
    restyle.clear();
    for (const [track, state] of states) {
      if (!track.isConnected) release(track, state);
    }
  }

  const mutations = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      if ((target === doc.documentElement && record.type === 'attributes') || target.closest('style') ||
          [...record.addedNodes, ...record.removedNodes].some(node => node instanceof HTMLStyleElement)) {
        refresh();
        continue;
      }
      if (record.attributeName === 'dir') scan(target);
      if (target instanceof HTMLElement && states.has(target)) queue(target);
      const parent = target.closest<HTMLElement>(tracks);
      if (parent) queue(parent);
      for (const node of record.addedNodes) {
        if (node instanceof Element) scan(node);
      }
      if (record.removedNodes.length && states.size) requestFrame();
    }
  });

  const sheetLoaded = (event: Event) => {
    if (event.target instanceof HTMLLinkElement && event.target.relList.contains('stylesheet')) refresh();
  };
  mutations.observe(doc.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current', 'aria-checked', 'class', 'dir', 'data-motion', 'data-theme', 'data-segment-motion'],
  });
  doc.addEventListener('load', sheetLoaded, true);
  reducedMotion.addEventListener('change', refresh);
  forcedColors.addEventListener('change', refresh);
  win.addEventListener('resize', refresh);
  scan(doc.documentElement);

  const cleanup = () => {
    mutations.disconnect();
    resize.disconnect();
    doc.removeEventListener('load', sheetLoaded, true);
    reducedMotion.removeEventListener('change', refresh);
    forcedColors.removeEventListener('change', refresh);
    win.removeEventListener('resize', refresh);
    win.cancelAnimationFrame(frame);
    for (const [track, state] of states) release(track, state);
    installs.delete(doc);
  };
  installs.set(doc, cleanup);
  return cleanup;
}
