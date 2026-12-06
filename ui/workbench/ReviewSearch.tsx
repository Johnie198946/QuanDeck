import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../src/components/ui/Icon';
import './review-search.css';

type SearchRow = {id: string; title: string; meta: string; excerpt?: string};
type Props = {
  title: string; inputLabel: string; placeholder: string; noMatches: string; empty: string;
  query: string; onQuery: (value: string) => void; open: boolean; onOpen: (value: boolean) => void;
  entries: SearchRow[]; selectedId?: string; onSelect: (id: string) => void;
};

function highlighted(value: string, query: string) {
  const term = query.trim();
  const at = term && value.toLocaleLowerCase().indexOf(term.toLocaleLowerCase());
  if (typeof at !== 'number' || at < 0) return value;
  return <>{value.slice(0, at)}<mark>{value.slice(at, at + term.length)}</mark>{value.slice(at + term.length)}</>;
}

export function ReviewSearch({title,inputLabel,placeholder,noMatches,empty,query,onQuery,open,onOpen,entries,selectedId,onSelect}: Props) {
  const dialogId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const pickedId = useRef<string | undefined>(undefined);
  const [closing, setClosing] = useState(false);

  useLayoutEffect(() => {
    const dialog = panel.current;
    if (!open || !dialog) return;

    function placePanel() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!dialog || !bounds) return;
      const gutter = 12;
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const viewportX = viewport?.offsetLeft ?? 0;
      const viewportY = viewport?.offsetTop ?? 0;
      const size = Math.min(480, width - 2 * gutter);
      const left = Math.max(gutter, Math.min(bounds.left - viewportX, width - size - gutter)) + viewportX;
      const top = Math.max(gutter, Math.min(bounds.bottom - viewportY + 6, height - Math.min(230, height - 2 * gutter) - gutter)) + viewportY;
      dialog.style.left = left + 'px';
      dialog.style.top = top + 'px';
      dialog.style.width = size + 'px';
      dialog.style.maxHeight = Math.max(0, viewportY + height - top - gutter) + 'px';
      dialog.style.setProperty('--anchor-y', (bounds.top + bounds.height / 2 - top) + 'px');
      dialog.style.setProperty('--anchor-x', (bounds.left + bounds.width / 2 - left) + 'px');
    }

    placePanel();
    dialog.showModal();
    field.current?.focus({ preventScroll: true });
    window.addEventListener('resize', placePanel);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', placePanel);
    viewport?.addEventListener('scroll', placePanel);
    return () => {
      window.removeEventListener('resize', placePanel);
      viewport?.removeEventListener('resize', placePanel);
      viewport?.removeEventListener('scroll', placePanel);
      if (dialog.open) dialog.close();
    };
  }, [open]);

  function finishClose() {
    panel.current?.close();
    onOpen(false);
    onQuery('');
    setClosing(false);
    const id = pickedId.current;
    pickedId.current = undefined;
    if (id) onSelect(id);
    else trigger.current?.focus({ preventScroll: true });
  }

  function close() {
    if (closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced') finishClose();
    else setClosing(true);
  }

  function choose(id: string) {
    if (closing) return;
    pickedId.current = id;
    close();
  }

  function handleKeys(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-search-result]'));
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.stopPropagation();
      event.preventDefault();
      field.current?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowUp' && index === 0) field.current?.focus();
      else if (buttons.length) {
        const next = event.key === 'ArrowDown' ? (index + 1) % buttons.length : (index < 0 ? buttons.length - 1 : index - 1);
        buttons[next]?.focus();
      }
    } else if (event.key === 'Enter' && event.target === field.current && entries[0]) {
      event.preventDefault();
      choose(entries[0].id);
    } else if (event.key === 'Tab') {
      const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input'));
      const boundary = event.shiftKey ? stops[0] : stops.at(-1);
      if (boundary && document.activeElement === boundary) {
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
      }
    }
  }

  return <>
      <button type="button" className="qr-open-search" ref={trigger} aria-label={title} title={title}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined} onClick={() => onOpen(true)}>
        <Icon name="search" size={18}/>
      </button>
    {open && createPortal(<dialog ref={panel} id={dialogId} aria-labelledby={dialogId + '-title'}
      className="qr-search-panel" data-closing={closing || undefined} onKeyDown={handleKeys}
      onCancel={event => { event.preventDefault(); close(); }}
      onAnimationEnd={event => { if (closing && event.animationName === 'qr-search-close' && event.target === panel.current) finishClose(); }}
      onClick={event => {
        if (event.target !== panel.current) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
      }}>
      <header className="qr-search-heading">
        <button data-qd-dismiss type="button" aria-label="关闭搜索" onClick={close}><Icon name="close" size={18}/></button>
        <h2 id={dialogId + '-title'}>{title}</h2>
      </header>
      <div className="qr-search-input">
        <Icon name="search" size={17}/>
        <input type="search" ref={field} aria-label={inputLabel} placeholder={placeholder} value={query} onChange={event => onQuery(event.target.value)}/>
        {query && <button type="button" aria-label="清空搜索" onClick={() => { onQuery(''); field.current?.focus(); }}><Icon name="close" size={13}/></button>}
      </div>
      <div className="qr-search-results">
        {entries.map(entry => <button key={entry.id} type="button" data-search-result={entry.id} aria-current={entry.id === selectedId || undefined} onClick={() => choose(entry.id)}>
          <span className="qr-result-top"><span>{highlighted(entry.title, query)}</span><time>{entry.meta}</time></span>
          {entry.excerpt && <span className="qr-result-excerpt">{highlighted(entry.excerpt, query)}</span>}
        </button>)}
        {!entries.length && <p role="status">{query.trim() ? noMatches : empty}</p>}
      </div>
    </dialog>, document.body)}
  </>;
}
