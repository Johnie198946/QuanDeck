import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { matchExperienceHint } from "../../src/data/experienceIntent";
import {
  listExperiences,
  subscribeExperiences,
  type ExperienceEntry,
} from "../../src/data/experienceStore";
import "./experience-feedback.css";

type Surface = {
  host: RefObject<HTMLElement | null>;
  selector?: string;
  text: string;
  title?: string;
  titleSelector?: string;
  projectId?: string;
  sourceId?: string;
  disabled?: boolean;
};
type Box = { left: number; right: number; top: number; bottom: number };

function fieldRectangles(
  el: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  anchor: string,
): Box[] {
  const rect = el.getBoundingClientRect(),
    styles = getComputedStyle(el);
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, {
    position: "fixed",
    pointerEvents: "none",
    visibility: "hidden",
    boxSizing: "border-box",
    top: rect.top + "px",
    left: rect.left + "px",
    width: rect.width + "px",
    height: rect.height + "px",
    overflow: "hidden",
    font: styles.font,
    lineHeight: styles.lineHeight,
    letterSpacing: styles.letterSpacing,
    padding: styles.padding,
    border: styles.border,
    textAlign: styles.textAlign,
    textIndent: styles.textIndent,
    direction: styles.direction,
    overflowWrap: styles.overflowWrap,
    wordBreak: styles.wordBreak,
    whiteSpace: el instanceof HTMLInputElement ? "pre" : "pre-wrap",
  });
  const word = document.createElement("span");
  word.textContent = anchor;
  mirror.append(el.value.slice(0, start), word, el.value.slice(start + anchor.length));
  document.body.append(mirror);
  try {
    mirror.scrollLeft = el.scrollLeft;
    mirror.scrollTop = el.scrollTop;
    return Array.from(word.getClientRects()).filter(
      (r) =>
        r.right >= rect.left && r.left <= rect.right && r.top < rect.bottom && r.bottom > rect.top,
    );
  } finally {
    mirror.remove();
  }
}

function anchorRects(
  host: HTMLElement,
  selector: string | undefined,
  anchor: string,
  occurrence: number,
): Box[] {
  const targets = selector ? Array.from(host.querySelectorAll<HTMLElement>(selector)) : [host];
  for (const el of targets) {
    if (!el.getClientRects().length || el.closest("[inert],[hidden]")) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
      nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const content = field ? el.value : nodes.map((node) => node.data).join("");
    const total = content.split(anchor).length - 1;
    if (total <= occurrence) {
      occurrence -= total;
      continue;
    }
    let start = -anchor.length;
    for (let n = 0; n <= occurrence; n++) start = content.indexOf(anchor, start + anchor.length);
    if (field) return fieldRectangles(el, start, anchor);
    const end = start + anchor.length,
      range = document.createRange();
    let cursor = 0;
    for (const node of nodes) {
      const next = cursor + node.length;
      if (cursor <= start && start < next) range.setStart(node, start - cursor);
      if (cursor < end && end <= next) {
        range.setEnd(node, end - cursor);
        break;
      }
      cursor = next;
    }
    const rects = Array.from(range.getClientRects()).filter((r) => r.height && r.width);
    if (rects.length) return rects;
  }
  return [];
}

export function ExperienceHint({
  host,
  selector,
  text,
  title = "",
  titleSelector,
  projectId,
  sourceId,
  disabled = false,
}: Surface) {
  const [entries, setEntries] = useState<ExperienceEntry[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]),
    [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    tip = useId();
  useEffect(() => {
    if (disabled || !(text.trim() || title.trim())) return;
    let active = true,
      sequence = 0;
    const refresh = () => {
      const version = ++sequence;
      void listExperiences({ projectId }).then(
        (value) => {
          if (active && version === sequence) setEntries(value);
        },
        () => {
          if (active && version === sequence) setEntries([]);
        },
      );
    };
    refresh();
    const off = subscribeExperiences(refresh);
    return () => {
      active = false;
      off();
    };
  }, [projectId, disabled, !!(text.trim() || title.trim())]);
  const hit = useMemo(() => {
    if (disabled) return;
    const available = entries.filter(
      (entry) =>
        entry.status === "active" &&
        !entry.quiet &&
        !entry.sourceOnly &&
        (entry.scope !== "project" || entry.projectId === projectId) &&
        !(sourceId && entry.sources.some((s) => s.id === sourceId || s.noteId === sourceId)),
    );
    for (const entry of available) {
      const anchor = matchExperienceHint(text, entry, { title });
      if (anchor) return { entry, anchor, selector, passage: text };
    }
    if (!titleSelector) return;
    for (const entry of available) {
      const anchor = matchExperienceHint(title, entry, { body: text });
      if (anchor) return { entry, anchor, selector: titleSelector, passage: title };
    }
  }, [entries, disabled, projectId, text, title, titleSelector, selector, sourceId]);
  useLayoutEffect(() => {
    setOpen(false);
    const el = host.current;
    if (!el || !hit) {
      setBoxes([]);
      return;
    }
    let frame = 0;
    const update = () => {
      const occurrence = hit.passage.slice(0, hit.anchor.start).split(hit.anchor.anchor).length - 1;
      const points = anchorRects(el, hit.selector, hit.anchor.anchor, occurrence);
      const clip = el.getBoundingClientRect();
      setBoxes(
        points.filter(
          (r) =>
            r.bottom > Math.max(0, clip.top) &&
            r.top < Math.min(innerHeight, clip.bottom) &&
            r.right > Math.max(0, clip.left) &&
            r.left < Math.min(innerWidth, clip.right),
        ),
      );
    };
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    const resize = new ResizeObserver(queue);
    resize.observe(el);
    const mutation = new MutationObserver(queue);
    mutation.observe(el, { subtree: true, childList: true, characterData: true });
    window.addEventListener("scroll", queue, true);
    window.addEventListener("resize", queue);
    document.addEventListener("transitionend",queue,true);
    document.addEventListener("animationend",queue,true);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      window.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
      document.removeEventListener("transitionend",queue,true);
      document.removeEventListener("animationend",queue,true);
    };
  }, [hit, host]);
  function show() {
    clearTimeout(timer.current);
    setOpen(true);
  }
  function hide() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 180);
  }
  useEffect(() => {
    if (!boxes.length) return;
    let over = false;
    const move = (event: PointerEvent) => {
      const within =
        event.target instanceof Node &&
        !!host.current?.contains(event.target) &&
        boxes.some(
          (r) =>
            event.clientX >= r.left &&
            event.clientX <= r.right &&
            event.clientY >= r.top &&
            event.clientY <= r.bottom,
        );
      if (within && !over) show();
      if (
        !within &&
        over &&
        !(event.target instanceof Element && event.target.closest("[data-experience-paper]"))
      )
        hide();
      over = within;
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, [boxes, host]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-experience-paper]"))
        setOpen(false);
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);
  if (!hit || !boxes.length) return null;
  const last = boxes[boxes.length - 1],
    source = hit.entry.sources[0];
  const rule = hit.entry.text;
  const tone = /预订|予約|预约|指定席/u.test(rule)
    ? "reservation"
    : /日期|时间|换站|接驳|换乘/u.test(rule)
      ? "time"
      : "general";
  const early =
    /^(?:行程|旅行|出行|旅游|路线)$/u.test(hit.anchor.anchor) && /换站|跨站|接驳/u.test(rule);
  const transfer = rule.match(
    /^(?:以后|每次|如果|遇到|安排|在|需要|行程中)*(?:跨站换乘|换站|换车站)(?:之前|前|时)?[，,]\s*(.+)$/u,
  );
  const advice = early && transfer ? "如果这次也要换车站，" + transfer[1] : rule;
  const x = Math.max(8, Math.min(innerWidth - Math.min(300, innerWidth - 16) - 8, last.left));
  return createPortal(
    <div className="qr-experience-paper" data-experience-paper="" data-tone={tone}>
      {boxes.map((b, i) => (
        <span
          key={i}
          className="qr-experience-ink"
          style={{ top: b.top, left: b.left, height: b.bottom - b.top, width: b.right - b.left }}
        />
      ))}
      <button
        type="button"
        className="qr-experience-sup"
        style={{ top: last.top - 5, left: Math.min(innerWidth - 20, last.right) }}
        aria-label="查看相关经验"
        aria-expanded={open}
        aria-describedby={open ? tip : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={show}
      >
        1
      </button>
      {open && (
        <span
          id={tip}
          role="tooltip"
          className="qr-experience-tooltip"
          style={{
            left: x,
            ...(last.bottom < innerHeight / 2
              ? { top: last.bottom + 6 }
              : { bottom: innerHeight - last.top + 6 }),
          }}
          onMouseEnter={show}
          onMouseLeave={hide}
        >
          {advice}
          {source && (
            <small>
              {{ ai: "AI 回答", task: "任务记录", todo: "待办进展", note: "笔记" }[source.kind]} ·{" "}
              {source.title}
            </small>
          )}
        </span>
      )}
    </div>,
    host.current?.closest("dialog[open]") ?? document.body,
  );
}
