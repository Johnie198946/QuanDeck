import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject} from 'react';
import {visibleLines, writerLines} from '../../../src/components/knowledge/noteEditorLines';
import {storyChapters, storyTheme, type StoryStop} from '../../../src/data/storyMap';

type Station = StoryStop & {range: Range};
const none: Station[] = [];
const highlightName = 'qd-story-section';
const skipped = 'pre,[data-note-result-tray],[data-qd-block],[data-note-figure],[contenteditable="false"]';

function readStations(editor: HTMLElement, title: string, identities: WeakMap<Node, string>): Station[] {
  const rows = visibleLines(editor).flatMap(({text, range}) => {
    const start = range.startContainer;
    const element = start instanceof Element ? start : start.parentElement;
    if (!element) return [];
    const excluded = element.closest(skipped);
    if (excluded && excluded !== editor && editor.contains(excluded)) return [];
    const block = element.closest('h1,h2,h3,h4,h5,h6,p,div');
    const heading = block && /^H[1-6]$/.test(block.tagName) ? Number(block.tagName[1]) : undefined;
    // A single text node can contain several soft-broken lines. Only assign
    // a durable DOM identity to a block that represents exactly this line.
    const anchor = block && block !== editor && block.textContent?.trim() === text ? block : undefined;
    return [{
      text, range, heading, anchor,
      proseOnly: !!element.closest('blockquote,ul,ol,table,code'),
      previousId: anchor ? identities.get(anchor) : undefined,
    }];
  });

  return storyChapters(rows, title).map(({rowIndex, ...stop}) => {
    const {range, anchor} = rows[rowIndex];
    if (anchor) identities.set(anchor, stop.id);
    return {...stop, range};
  });
}

function selectedStation(editor: HTMLElement, stations: Station[]) {
  const selection = editor.ownerDocument.getSelection();
  const node = selection?.focusNode;
  if (!selection || !node || !editor.contains(node)) return;
  // The caret in a paragraph belongs to the last heading before the caret.
  for (let index = stations.length - 1; index >= 0; index--) {
    if (stations[index].range.comparePoint(node, selection.focusOffset) >= 0)
      return stations[index].id;
  }
  return stations[0]?.id;
}

export function useStoryMap(main: RefObject<HTMLDivElement | null>, noteId: string, title: string, body: string, enabled: boolean) {
  const [stations, setStations] = useState(none);
  const [current, setCurrent] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const identities = useMemo(() => new WeakMap<Node, string>(), [noteId]);
  const latest = useRef(none);
  const pendingCaret = useRef<Range | null>(null);

  useLayoutEffect(() => {
    const editor = main.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!enabled || !editor) return;
    const next = readStations(editor, title, identities);
    latest.current = next;
    setStations(next);
    const selection = pendingCaret.current ? undefined : selectedStation(editor, next);
    setCurrent(previous => selection ?? next.find(stop => stop.id === previous)?.id ?? next[0]?.id ?? null);
    return () => { latest.current = none; };
  }, [main, enabled, noteId, body, title, identities]);

  useEffect(() => {
    const editor = main.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!enabled || !editor) return;
    const byBlock = new Map<Element, Station[]>();
    for (const station of stations) {
      const start = station.range.startContainer;
      const block = (start instanceof Element ? start : start.parentElement)?.closest('h1,h2,h3,h4,h5,h6,p,div');
      if (block) {
        const lines = byBlock.get(block) ?? [];
        lines.push(station);
        byBlock.set(block, lines);
      }
    }
    const hover = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = event.target;
      const block = target instanceof Element ? target.closest('h1,h2,h3,h4,h5,h6,p,div') : null;
      const lines = block && byBlock.get(block);
      // A plain-text block can contain several manually numbered headings.
      const match = lines && (lines.length === 1 && block?.textContent?.trim() === lines[0].range.toString().trim()
        ? lines[0] : lines.find(line => Array.from(line.range.getClientRects()).some(rect =>
          event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)));
      setHoveredId(match?.id ?? null);
    };
    const leave = () => setHoveredId(null);
    editor.addEventListener('pointermove', hover);
    editor.addEventListener('pointerleave', leave);
    editor.addEventListener('keydown', leave);
    return () => {
      editor.removeEventListener('pointermove', hover);
      editor.removeEventListener('pointerleave', leave);
      editor.removeEventListener('keydown', leave);
    };
  }, [main, stations, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const editor = main.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!editor) return;
    const followCaret = () => {
      if (pendingCaret.current || !editor.contains(document.activeElement)) return;
      const station = selectedStation(editor, latest.current);
      if (station) setCurrent(station);
    };
    document.addEventListener('selectionchange', followCaret);
    editor.addEventListener('pointerup', followCaret);
    editor.addEventListener('keyup', followCaret);
    return () => {
      document.removeEventListener('selectionchange', followCaret);
      editor.removeEventListener('pointerup', followCaret);
      editor.removeEventListener('keyup', followCaret);
    };
  }, [main, noteId, enabled]);

  const onNavigate = useCallback((id: string, line?:number) => {
    const column = main.current;
    if (!column) return;
    let range = latest.current.find(stop => stop.id === id)?.range;
    if (line !== undefined) {
      const editor = column.querySelector<HTMLElement>('.qd-writer-content');
      const source = column.querySelector<HTMLElement>('[data-note-source]');
      if (editor && source) {
        const lines = writerLines(editor,source,body);
        range = lines.find(item=>item.lineIndex===line)?.range;
        if (!range) {
          const block = editor.querySelector(`[data-note-line="${line}"]`);
          if (block) {
            range = document.createRange();
            range.selectNode(block);
          } else {
            range = lines.find(item=>item.lineIndex>=line)?.range ?? lines.at(-1)?.range;
          }
        }
      }
    }
    setCurrent(id);
    if (!range || !column.contains(range.startContainer)) return;
    pendingCaret.current = range;
    // Only the editor column scrolls. The presenter can keep using the same controls.
    const top = range.getBoundingClientRect().top - column.getBoundingClientRect().top;
    column.scrollBy({top: top - Math.min(80, column.clientHeight / 4), behavior: 'instant'});
    if (typeof Highlight === 'function') CSS.highlights.set(highlightName, new Highlight(range));
  }, [main,body]);

  useEffect(() => {
    const editor = main.current?.querySelector<HTMLElement>('.qd-writer-content');
    if (!enabled || !editor) return;
    const clear = () => {
      pendingCaret.current = null;
      CSS.highlights?.delete(highlightName);
    };
    const resume = () => {
      const range = pendingCaret.current;
      clear();
      if (!range || !editor.contains(range.endContainer)) return;
      const caret = range.cloneRange();
      caret.collapse(false);
      const selection = editor.ownerDocument.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(caret);
    };
    // A pointer click chooses its own insertion point. Returning via the keyboard
    // resumes at the last destination, without moving focus during presentation.
    editor.addEventListener('pointerdown', clear);
    editor.addEventListener('focus', resume);
    return () => {
      clear();
      editor.removeEventListener('pointerdown', clear);
      editor.removeEventListener('focus', resume);
    };
  }, [enabled, main, noteId]);

  const theme = useMemo(() => storyTheme(title, stations), [title, stations]);
  const stops: StoryStop[] = useMemo(() => stations.map(({range: _range, ...stop}) => stop), [stations]);
  return {theme, stops, activeId: current, hoveredId, onNavigate};
}
