import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { noteDueLabel, type NoteTodo } from '../../data/noteTodos';
import { Icon } from '../ui/Icon';
import './note-row-actions.css';
import { writerLines, type WriterLine } from './noteEditorLines';

export interface NoteLineActionProps {
  todos: NoteTodo[];
  targetTodo?: string;
  onEditTodo?: (id:string)=>void;
  onRemoveTodo: (id: string) => void;
  onCompleteTodo: (id: string, completed: boolean) => void;
  onSendLine: (index: number, text: string, expected: string) => Promise<string | undefined>;
}

interface LinePosition {
  index: number; text: string; raw: string;
  x: number; y: number; space: number; fontSize: string; fontFamily: string; startX: number; startY: number;
  todo: NoteTodo;
}

// The two-character indent contains no text or buttons. Sharing, selecting and
// saving the note keep its original Markdown and the editor's native undo stack.
function indentLines(editor: HTMLElement, lines: WriterLine[], todos: Map<number, NoteTodo>) {
  const keep = new Set<Element>();
  let changed = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i], todo = todos.get(line.lineIndex);
    if (!todo) continue;
    const { startContainer: node, startOffset: at } = line.range;
    const previous = node instanceof Text
      ? (at === 0 ? node.previousSibling : null)
      : node.childNodes[at - 1];
    if (previous instanceof HTMLElement && previous.dataset.todoIndent === todo.id) {
      keep.add(previous);
      continue;
    }
    const marker = document.createElement('span');
    marker.dataset.todoIndent = todo.id;
    marker.setAttribute('aria-hidden', 'true');
    marker.contentEditable = 'false';
    if (node instanceof Text && !at) node.parentNode!.insertBefore(marker, node);
    else {
      const start = line.range.cloneRange();
      start.collapse(true);
      start.insertNode(marker);
    }
    keep.add(marker);
    changed = true;
  }
  for (const marker of editor.querySelectorAll('[data-todo-indent]')) {
    if (!keep.has(marker)) { marker.remove(); changed = true; }
  }
  return changed;
}

type Options = NoteLineActionProps & {
  content: RefObject<HTMLElement | null>; seed: RefObject<HTMLElement | null>;
  body: string; disabled: boolean;
};

export function NoteLineActions({ content, seed, body, disabled, todos, targetTodo, onEditTodo, onRemoveTodo, onCompleteTodo, onSendLine }: Options) {
  const menuPrefix = useId();
  const overlay = useRef<HTMLDivElement>(null);
  const ime = useRef(false);
  const navigated = useRef<string | undefined>(undefined);
  const [positions, setPositions] = useState<LinePosition[]>([]);
  const [failure, setFailure] = useState<{index: number; raw: string; reason: string}>();

  // Keep composition state even if the edited line temporarily stops matching
  // its todo and the position observer is not mounted.
  useLayoutEffect(() => {
    const editor = content.current;
    if (!editor) return;
    const begin = () => { ime.current = true; };
    const end = () => { ime.current = false; };
    editor.addEventListener('compositionstart', begin);
    editor.addEventListener('compositionend', end);
    return () => {
      editor.removeEventListener('compositionstart', begin);
      editor.removeEventListener('compositionend', end);
    };
  }, [content]);

  useLayoutEffect(() => {
    const editor = content.current, source = seed.current, layer = overlay.current;
    const sheet = editor?.parentElement;
    if (!editor || !source || !layer || !sheet) return;
    const byLine = new Map(todos.map(todo => [todo.lineIndex, todo]));
    // Ordinary lines use the selection toolbar. Only an existing todo has
    // controls in this layer, so plain notes need no caret or hover polling.
    if (!byLine.size) {
      indentLines(editor, [], byLine);
      setPositions(old => old.length ? [] : old);
      return;
    }
    const rawLines = body.split('\n');
    let frame = 0;
    function measure() {
      frame = 0;
      if (ime.current) return;
      let lines = writerLines(editor!, source!, body);
      if (indentLines(editor!, lines, byLine)) lines = writerLines(editor!, source!, body);
      const bounds = layer!.getBoundingClientRect();
      // Range rectangles are viewport pixels. Absolute offsets are local CSS
      // pixels, which can differ when a window or its content is zoomed.
      const scale = bounds.width / parseFloat(getComputedStyle(layer!).width) || 1;
      const next: LinePosition[] = [];
      for (const { range, text, lineIndex } of lines) {
        const todo = byLine.get(lineIndex);
        if (!todo) continue;
        const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0 && rect.height > 0);
        const first = rects[0], last = rects.at(-1);
        if (!first || !last) continue;
        const endpoint = range.endContainer;
        const font = getComputedStyle(endpoint instanceof Element ? endpoint : endpoint.parentElement ?? editor!);
        next.push({ index: lineIndex, text, raw: rawLines[lineIndex], todo,
          fontSize: font.fontSize, fontFamily: font.fontFamily,
          startX: (first.left - bounds.left) / scale, startY: ((first.top + first.bottom) / 2 - bounds.top) / scale,
          space: (bounds.right - last.right) / scale, x: (last.right - bounds.left) / scale,
          y: ((last.top + last.bottom) / 2 - bounds.top) / scale });
      }
      setPositions(next);
    }

    function schedule() {
      if (!frame && !ime.current) frame = requestAnimationFrame(measure);
    }
    // The writer hydrates after this child mounts. Its first DOM change and
    // size observation share the same measurement.
    const mutation = new MutationObserver(schedule);
    mutation.observe(editor, { childList: true, characterData: true, subtree: true, attributeFilter: ['style', 'data-has-answer'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(editor);
    sheet.addEventListener('load', schedule, true);
    editor.addEventListener('compositionend', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      mutation.disconnect();
      resize.disconnect();
      sheet.removeEventListener('load', schedule, true);
      editor.removeEventListener('compositionend', schedule);
    };
  }, [content, seed, body, todos]);

  useLayoutEffect(() => {
    if (!targetTodo || navigated.current === targetTodo) return;
    const target = overlay.current?.querySelector<HTMLButtonElement>(`button[data-todo-id="${CSS.escape(targetTodo)}"]`);
    if (!target) return;
    navigated.current = targetTodo;
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    target.focus({ preventScroll: true });
  }, [targetTodo, positions]);

  return <div ref={overlay} className="qd-note-line-layer" aria-label="笔记行操作">
    {positions.map(({ index, text, raw, x, y, space, fontSize, fontFamily, startX, startY, todo }) => {
      const due = noteDueLabel(todo);
      const dateText = due?.date.slice(5), timeText = due?.time;
      const menuId = menuPrefix + '-' + index;
      const anchor = '--qd-todo-' + CSS.escape(menuId);
      const sendButton = <button type="button" disabled={disabled} aria-label="发送此行到项目" title="发送到项目"
        onMouseDown={event => event.preventDefault()} onClick={async event => {
          event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
          setFailure(undefined);
          const reason = await onSendLine(index, text, raw);
          if (reason) setFailure({ index, raw, reason });
        }}><Icon name="plane" size={14}/></button>;
      return <div key={index} className="qd-note-line-row" data-note-row={index}>
        {failure?.index === index && failure.raw === raw && <small role="alert" className="qd-line-send-error" style={{left:startX, top:y + 12}}>{failure.reason}</small>}
        <button className="qd-note-line-check" type="button" role="checkbox" aria-checked={!!todo.completedAt}
          aria-label={(todo.completedAt ? '重新打开待办' : '完成待办') + ' · ' + (todo.scheduleTitle||text)} title={todo.scheduleTitle||text} data-todo-id={todo.id}
          style={{ left: startX, top: startY }} disabled={disabled}
          onMouseDown={event => event.preventDefault()} onClick={() => onCompleteTodo(todo.id, !todo.completedAt)}>
          {todo.completedAt && <Icon name="check" size={12}/>}
        </button>
        <div className="qd-note-line-tools" style={{ left: `calc(${x}px + 2ic)`, top: y, maxWidth: `calc(${space}px - 2ic)`, fontSize, fontFamily }}>
          <button type="button" className="qd-note-time" style={{ anchorName: anchor }} popoverTarget={menuId} data-completed={!!todo.completedAt} disabled={disabled}
            aria-label={'截止 ' + dateText + ' ' + timeText + '，查看待办操作'} title={'截止 ' + due?.date + ' ' + timeText + '，查看待办操作'}>
            <span className="qd-note-time-date" aria-hidden="true"><span>{dateText}</span></span><time dateTime={todo.dueAt}>{timeText}</time>
          </button>
          <div popover="auto" style={{ positionAnchor: anchor }} className="qd-todo-options" id={menuId} role="group" aria-label="待办操作">
            {todo.scheduleTitle&&todo.scheduleTitle!==text&&<strong className="qd-todo-title">{todo.scheduleTitle}</strong>}
            {onEditTodo&&<button type="button" className="qd-note-line-edit" disabled={disabled}
              onClick={event=>{
                const row=event.currentTarget.closest('.qd-note-line-row');
                event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
                row?.querySelector<HTMLElement>('.qd-note-time')?.focus({preventScroll:true});
                onEditTodo(todo.id);
              }}><Icon name="pencil" size={13}/>编辑日程</button>}
            <button type="button" className="qd-note-line-remove" disabled={disabled}
              title="还原为普通文字，并从首页日程移除" onClick={() => onRemoveTodo(todo.id)}>取消待办</button>
            {sendButton}
          </div>
        </div>
      </div>;
    })}
  </div>;
}
