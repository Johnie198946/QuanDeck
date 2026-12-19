import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { headingName, headingTags, type TextStyle } from '../../data/documentText';
import { Icon } from '../ui/Icon';
import './heading-menu.css';

type StyleProps = { style: string; change: (tag: TextStyle) => void; disabled?: boolean; insert?: boolean };
const choices: TextStyle[] = ['p', ...headingTags, 'blockquote'];

export function HeadingMenu({ style, change, disabled, insert }: StyleProps) {
  const button = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLDivElement>(null);
  const [opened, mark] = useState(false);
  const id = useId();
  function close() {
    list.current?.hidePopover();
    mark(false);
  }
  function move(step: number) {
    const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const at = index < 0 ? items.findIndex((entry) => entry.ariaChecked === 'true') : index;
    const next =
      step === Infinity
        ? items.length - 1
        : step === -Infinity
          ? 0
          : (Math.max(0, at) + step + items.length) % items.length;
    items[next]?.focus({ preventScroll: true });
    items[next]?.scrollIntoView({ block: 'nearest' });
  }
  function open() {
    const node = list.current,
      target = button.current;
    if (!node || !target || disabled) return;
    if (node.matches(':popover-open')) {
      close();
      return;
    }
    const rect = target.getBoundingClientRect();
    node.showPopover();
    mark(true);
    const above = rect.top - 14,
      below = innerHeight - rect.bottom - 14;
    node.style.maxHeight = Math.max(110, Math.max(above, below)) + 'px';
    node.style.left = Math.max(8, Math.min(rect.left, innerWidth - node.offsetWidth - 8)) + 'px';
    node.style.top =
      (below >= node.offsetHeight || below >= above ? rect.bottom + 6 : rect.top - node.offsetHeight - 6) + 'px';
    move(0);
  }
  function pick(tag: TextStyle) {
    close();
    button.current?.focus({ preventScroll: true });
    change(tag);
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Tab') {
      close();
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      close();
      button.current?.focus({ preventScroll: true });
      return;
    }
    const step = ({ ArrowUp: -1, ArrowDown: 1, Home: -Infinity, End: Infinity } as Record<string, number>)[e.key];
    if (step !== undefined) {
      e.preventDefault();
      move(step);
    }
    if (/^[1-6]$/.test(e.key)) {
      e.preventDefault();
      pick(headingTags[Number(e.key) - 1]);
    }
  }
  const label = insert
    ? 'H1 – H6'
    : style === 'p'
      ? '正文'
      : style === 'blockquote'
        ? '引用'
        : style.toUpperCase() || '混合';
  return (
    <>
      <button
        type="button"
        ref={button}
        className="qdh-level"
        aria-label="段落样式"
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={opened}
        title={insert ? '插入标题 · H1 至 H6' : '段落样式 · 正文、H1 至 H6、引用'}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            open();
          }
        }}
      >
        {label}
        {!insert && style === 'p' && (
          <span aria-hidden="true" className="qdh-range">
            H1–H6
          </span>
        )}
        <Icon name="chevron-down" size={13} />
      </button>
      <div
        id={id}
        ref={list}
        role="menu"
        aria-label="标题与段落"
        className="qdh-menu"
        popover="auto"
        onToggle={(e) => mark(e.newState === 'open')}
        onKeyDown={key}
      >
        {(insert ? headingTags : choices).map((tag) => {
          const paragraph = tag === 'p' || tag === 'blockquote';
          const name = tag === 'p' ? '正文' : tag === 'blockquote' ? '引用' : headingName(tag);
          return (
            <button
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              key={tag}
              data-style={tag}
              aria-checked={!insert && style === tag}
              onClick={() => pick(tag)}
              onMouseDown={(e) => e.preventDefault()}
            >
              <span>{paragraph ? (tag === 'p' ? '¶' : '“') : tag.toUpperCase()}</span>
              <b>{name}</b>
              {!insert && style === tag && <Icon name="check" size={14} />}
            </button>
          );
        })}
      </div>
    </>
  );
}
