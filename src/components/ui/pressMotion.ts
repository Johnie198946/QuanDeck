import "./press-motion.css";

/** Transient feedback only. Native controls keep their own activation, focus and pointer capture. */
const overlayLabels =
  ".qd-profile-photo-actions label,label.qd-color-custom,label.qd-dataset-import";
const actions = [
  "button",
  "input:is([type=button],[type=submit],[type=reset],[type=image],[type=file])",
  "summary",
  "[role=button]",
  "[role=menuitem]",
  "[role=menuitemcheckbox]",
  "[role=menuitemradio]",
  "[role=option]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=tab]",
  ".qm-task-table tbody tr,.qmat-table tbody tr,.qbr-summary tbody tr",
  "a[href]:is(.qd-btn,.qd-link,.qp-btn,.qd-skip-nav,.qn-link-card,.qd-remote-file,[download])",
  overlayLabels,
  "label:is(.qd-btn,.qp-btn,[role=button])",
  '[data-qd-press="on"]',
].join(",");
const unavailable = ':disabled,[aria-disabled=true],[inert],[hidden],[data-qd-press="off"]';
const fixedOptions =
  "[data-qd-segment-option],[role=tablist] [role=tab],.qd-seg[role=radiogroup] [role=radio]";
const dragHandles = ".qd-step-grip,.qd-grip,.qp-bar-edge,.qd-table-resize,.qd-table-resize-handle";
const geometry =
  ".qp-bar-body,.qs-space,.qs-bar,[draggable=true],[data-drag-note],.qd-logic-port,.qd-planet-node,.qd-idea-wire";
type Point = { offset: number; value: number };
type Effect = { animation: Animation; points: Point[]; depth: number; held: boolean; svg: boolean };
type Press = {
  element: Element;
  rect: DOMRect;
  x: number;
  y: number;
  defer: boolean;
  cancelled: boolean;
};
type Installation = { retain: () => () => void };
const installs = new WeakMap<Document, Installation>();

function valueAt(effect: Effect | undefined) {
  if (!effect) return 1;
  const progress = Number(effect.animation.effect?.getComputedTiming().progress ?? 0);
  let previous = effect.points[0];
  for (const point of effect.points.slice(1)) {
    if (progress <= point.offset)
      return (
        previous.value +
        ((point.value - previous.value) * (progress - previous.offset)) /
          (point.offset - previous.offset)
      );
    previous = point;
  }
  return previous.value;
}

export function installPressMotion(doc: Document = document): () => void {
  const shared = installs.get(doc);
  if (shared) return shared.retain();
  const documentWindow = doc.defaultView;
  if (!documentWindow || typeof documentWindow.Element.prototype.animate !== "function")
    return () => {};
  const win = documentWindow;
  const media = win.matchMedia("(prefers-reduced-motion: reduce)");
  const effects = new Map<Element, Effect>();
  const pointers = new Map<number, Press>();
  const actualClicks = new WeakMap<Element, number>();
  const keyboard = new Map<string, Element>();
  const lastPhysical = new WeakMap<Element, number>();
  let subscribers = 0;
  doc.documentElement.setAttribute("data-qd-button-motion", "");
  const listeners = new AbortController();
  const capture = { capture: true, signal: listeners.signal };
  const observer = new MutationObserver(() => {
    for (const element of effects.keys()) if (!allowed(element)) cancel(element);
  });
  const reduced = () => media.matches || doc.documentElement.dataset.motion === "reduced";
  function allowed(el: Element) {
    if (
      !el.isConnected ||
      reduced() ||
      el.closest(unavailable + "," + fixedOptions) ||
      el.matches("[data-qd-segment-track]")
    )
      return false;
    return (
      !el.matches("label") ||
      !(el as HTMLLabelElement).control?.matches(":disabled,[aria-disabled=true]")
    );
  }
  function control(event: Event) {
    const target = event
      .composedPath()
      .find((node): node is Element => node instanceof win.Element);
    if (!target) return;
    const el = target.closest(overlayLabels) ?? target.closest(actions);
    if (!el || !allowed(el) || el.matches(dragHandles) || el.getClientRects().length === 0) return;
    const field = target.closest("textarea,select,input,[contenteditable=true],a[href]");
    if (field && field !== el && el.contains(field) && !el.matches("label")) return;
    if (
      el instanceof win.SVGElement &&
      (el.matches("svg") || win.getComputedStyle(el).transform !== "none")
    )
      return;
    return el;
  }
  function clear(el: Element) {
    const old = effects.get(el);
    if (!old) return;
    effects.delete(el);
    old.animation.cancel();
    if (old.svg) el.removeAttribute("data-qd-press-svg");
    if (!effects.size) observer.disconnect();
  }
  function cancel(el: Element) {
    clear(el);
    for (const [key, press] of pointers) if (press.element === el) pointers.delete(key);
    for (const [key, element] of keyboard) if (element === el) keyboard.delete(key);
  }
  function reset() {
    for (const el of effects.keys()) clear(el);
    pointers.clear();
    keyboard.clear();
  }
  function play(el: Element, points: Point[], duration: number, depth: number, held: boolean) {
    clear(el);
    const svg = el instanceof win.SVGElement;
    if (svg) el.setAttribute("data-qd-press-svg", "");
    const animation = el.animate(
      points.map((p) => ({ offset: p.offset, scale: String(p.value) })),
      {
        duration,
        fill: "forwards",
        composite: "add",
      },
    );
    animation.id = held ? "qd-button-hold" : "qd-button-release";
    effects.set(el, { animation, points, depth, held, svg });
    if (effects.size === 1)
      observer.observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          "data-motion",
          "disabled",
          "aria-disabled",
          "inert",
          "hidden",
          "data-qd-segment-option",
          "data-qd-segment-track",
        ],
      });
    if (!held)
      animation.onfinish = () => {
        if (effects.get(el)?.animation === animation) clear(el);
      };
  }
  function depthFor(rect: DOMRect, point?: { clientX: number; clientY: number }) {
    const max = Math.max(rect.width, rect.height, 1);
    let depth = Math.min(0.055, 3.6 / max);
    // Leave a hit area around the original contact even when pressing its outermost pixel.
    if (point && rect.width > 0 && rect.height > 0) {
      const dx = Math.min(point.clientX - rect.left, rect.right - point.clientX) - 1;
      const dy = Math.min(point.clientY - rect.top, rect.bottom - point.clientY) - 1;
      depth = Math.max(0, Math.min(depth, (2 * dx) / rect.width, (2 * dy) / rect.height));
    }
    return depth;
  }
  function hold(el: Element, depth: number) {
    if (depth <= 0) return;
    const from = valueAt(effects.get(el));
    const to = 1 - depth;
    play(
      el,
      [
        { offset: 0, value: from },
        { offset: 0.32, value: from + (to - from) * 0.61 },
        { offset: 0.66, value: from + (to - from) * 0.92 },
        { offset: 1, value: to },
      ],
      95,
      depth,
      true,
    );
  }
  function release(el: Element) {
    const effect = effects.get(el);
    if (!effect?.held) return;
    if (!allowed(el)) {
      cancel(el);
      return;
    }
    const from = valueAt(effect);
    const depth = effect.depth;
    const points: Point[] = [{ offset: 0, value: from }];
    // A fast tap can finish between display frames. Preserve its contact before the rebound.
    if (from > 1 - depth * 0.55) points.push({ offset: 0.12, value: 1 - depth * 0.72 });
    points.push(
      { offset: 0.33, value: 1 + depth * 0.2 },
      { offset: 0.43, value: 1 + depth * 0.37 },
      { offset: 0.54, value: 1 + depth * 0.22 },
      { offset: 0.69, value: 1 - depth * 0.075 },
      { offset: 0.79, value: 1 - depth * 0.055 },
      { offset: 0.92, value: 1 + depth * 0.013 },
      { offset: 1, value: 1 },
    );
    play(el, points, 265, depth, false);
  }
  doc.addEventListener(
    "pointerdown",
    (event) => {
      if (reduced() || !event.isPrimary || event.button !== 0 || event.ctrlKey) return;
      const el = control(event);
      if (!el) return;
      const previous = pointers.get(event.pointerId);
      if (previous) cancel(previous.element);
      const rect = el.getBoundingClientRect();
      const depth = depthFor(rect, event);
      const defer = el.matches(geometry) || depth < 0.002;
      pointers.set(event.pointerId, {
        element: el,
        rect,
        x: event.clientX,
        y: event.clientY,
        defer,
        cancelled: false,
      });
      if (!defer) hold(el, depth);
    },
    capture,
  );
  doc.addEventListener(
    "pointermove",
    (event) => {
      const press = pointers.get(event.pointerId);
      if (!press) return;
      const { rect } = press;
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      const outside =
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom;
      if (
        outside ||
        (press.defer && dx * dx + dy * dy > 16) ||
        (event.pointerType === "touch" && dx * dx + dy * dy > 100)
      ) {
        press.cancelled = true;
        clear(press.element);
      }
    },
    capture,
  );
  doc.addEventListener(
    "scroll",
    (event) => {
      for (const press of pointers.values()) {
        if (press.cancelled) continue;
        if (event.target instanceof win.Element && !event.target.contains(press.element)) continue;
        const now = press.element.getBoundingClientRect();
        const dx = (now.left + now.right - press.rect.left - press.rect.right) / 2;
        const dy = (now.top + now.bottom - press.rect.top - press.rect.bottom) / 2;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          press.cancelled = true;
          clear(press.element);
        }
      }
    },
    capture,
  );
  doc.addEventListener(
    "pointerup",
    (event) => {
      const press = pointers.get(event.pointerId);
      if (!press) return;
      pointers.delete(event.pointerId);
      if (press.defer && !press.cancelled) actualClicks.set(press.element, performance.now());
      else lastPhysical.set(press.element, performance.now());
      if (!press.cancelled && !press.defer) release(press.element);
    },
    capture,
  );
  const cancelPointer = (event: PointerEvent) => {
    const press = pointers.get(event.pointerId);
    if (press) cancel(press.element);
  };
  doc.addEventListener("pointercancel", cancelPointer, capture);
  doc.addEventListener("lostpointercapture", cancelPointer, capture);
  doc.addEventListener(
    "pointerout",
    (event) => {
      if (!event.relatedTarget) cancelPointer(event);
    },
    capture,
  );
  doc.addEventListener("dragstart", reset, capture);
  doc.addEventListener("contextmenu", reset, capture);
  doc.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        reset();
        return;
      }
      if (
        reduced() ||
        event.repeat ||
        event.isComposing ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        !["Enter", " "].includes(event.key)
      )
        return;
      const el = control(event);
      if (!el || (event.key === " " && el.matches("a[href]:not([role=button])"))) return;
      keyboard.set(event.key, el);
      hold(el, depthFor(el.getBoundingClientRect()));
    },
    capture,
  );
  doc.addEventListener(
    "keyup",
    (event) => {
      const el = keyboard.get(event.key);
      if (!el) return;
      keyboard.delete(event.key);
      lastPhysical.set(el, performance.now());
      release(el);
    },
    capture,
  );
  doc.addEventListener(
    "focusout",
    (event) => {
      for (const el of keyboard.values())
        if (el === event.target || el.contains(event.target as Node)) cancel(el);
    },
    capture,
  );
  doc.addEventListener(
    "click",
    (event) => {
      if (reduced()) return;
      const el = control(event);
      if (!el || effects.get(el)?.held) return;
      // Virtual activation has no physical press. Dual-purpose drag targets wait for a real click.
      const at = performance.now();
      const deferred = at - (actualClicks.get(el) ?? -Infinity) < 250;
      actualClicks.delete(el);
      if ((event.detail !== 0 && !deferred) || at - (lastPhysical.get(el) ?? -Infinity) < 60)
        return;
      hold(el, depthFor(el.getBoundingClientRect()));
      release(el);
    },
    capture,
  );
  win.addEventListener("blur", reset, { signal: listeners.signal });
  win.addEventListener("pagehide", reset, { signal: listeners.signal });
  doc.addEventListener(
    "visibilitychange",
    () => {
      if (doc.hidden) reset();
    },
    { signal: listeners.signal },
  );
  media.addEventListener(
    "change",
    () => {
      if (media.matches) reset();
    },
    { signal: listeners.signal },
  );
  const installation = {
    retain() {
      subscribers++;
      let retained = true;
      return () => {
        if (!retained) return;
        retained = false;
        if (--subscribers === 0) {
          listeners.abort();
          observer.disconnect();
          reset();
          doc.documentElement.removeAttribute("data-qd-button-motion");
          installs.delete(doc);
        }
      };
    },
  };
  installs.set(doc, installation);
  return installation.retain();
}
