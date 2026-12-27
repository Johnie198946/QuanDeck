import {projectGoal} from '../../src/data/projectGoal';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Snapshot } from '../../src/data/types';
import { Icon } from '../../src/components/ui/Icon';
import './outcome-modal.css';
import { menuSpace, menuSide, menuOffset } from './menuPosition';

type Props = {
  projects: Snapshot[]; value: string; disabled: boolean; onChange: (projectId: string) => void;
};

export function OutcomeProjectPicker({ projects, value, disabled, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const items = useMemo(() => {
    const names = new Set<string>(), repeated = new Set<string>();
    for (const {project} of projects) {
      if (names.has(project.name)) repeated.add(project.name);
      names.add(project.name);
    }
    const choices: {id:string; name:string; detail?:string}[] = projects.map(({project}) => ({
      id: project.id, name: project.name,
      detail: repeated.has(project.name) ? projectGoal(project).goal?.trim() || project.id : undefined,
    }));
    if (value && !choices.some(project => project.id === value)) choices.unshift({id:value, name:'原关联项目'});
    choices.unshift({id:'', name:'暂不归入项目'});
    return choices;
  }, [projects,value]);
  const selected = items.find(project => project.id === value) ?? items[0];
  const needle = query.trim().toLocaleLowerCase();
  const matches = items.filter(project => project.name.toLocaleLowerCase().includes(needle));
  const index = Math.min(active, matches.length - 1);

  function begin() {
    if (open || disabled) return;
    setActive(Math.max(0,items.findIndex(project => project.id === value)));
    setQuery(''); setOpen(true);
  }
  function close() { setOpen(false); setQuery(''); }
  function select(projectId: string) {
    onChange(projectId);
    close();
    input.current?.focus({preventScroll:true});
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { begin(); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(Math.max(0, Math.min(matches.length - 1, index + step)));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!open) begin();
      else if (matches[index]) select(matches[index].id);
    }
  }
  useEffect(() => {
    if (disabled) { setOpen(false); setQuery(''); }
  }, [disabled]);
  useLayoutEffect(() => {
    const panel = popup.current, field = input.current;
    if (!open || !panel || !field) return;
    panel.showPopover?.();
    const viewport = window.visualViewport;
    function position() {
      if (!panel || !field) return;
      const space=menuSpace(field);
      panel.style.width=Math.min(space.rect.width,space.right-space.left)+'px';
      const list=options.current;
      const frame=list?.clientHeight ? panel.offsetHeight-list.clientHeight : 12;
      const demand=list?.scrollHeight ? list.scrollHeight+frame : panel.scrollHeight+2;
      const side=menuSide(space,Math.min(200+frame,demand));
      const height=Math.max(1,space[side]);
      panel.style.maxHeight=height+'px';
      panel.style.setProperty('--qr-project-max',Math.max(1,Math.min(200,height-frame))+'px');
      const offset=menuOffset(space,panel.offsetWidth,panel.offsetHeight,side);
      panel.style.left=offset.left+'px';panel.style.top=offset.top+'px';
    }
    position();
    // position() changes the observed panel's size. Defer those writes until
    // the next frame so filtering during the opening motion cannot loop.
    let pending: number | undefined;
    const resize = new ResizeObserver(() => {
      if (pending !== undefined) return;
      pending = requestAnimationFrame(() => {
        pending = undefined;
        position();
      });
    });
    resize.observe(field); resize.observe(panel);
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('scroll',position,true); window.addEventListener('resize',position);
    viewport?.addEventListener('resize',position); viewport?.addEventListener('scroll',position);
    return () => {
      resize.disconnect();
      if (pending !== undefined) cancelAnimationFrame(pending);
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('scroll',position,true); window.removeEventListener('resize',position);
      viewport?.removeEventListener('resize',position); viewport?.removeEventListener('scroll',position);
      if (panel.matches(':popover-open')) panel.hidePopover?.();
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const box = options.current, item = box?.children[index] as HTMLElement | undefined;
    if (!box || !item) return;
    const y = item.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    if (y < box.scrollTop) box.scrollTop = y;
    else if (y + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = y + item.offsetHeight - box.clientHeight;
  }, [open,index,query]);

  return <div className="qr-outcome-project" ref={wrapper} onKeyDown={event => {
    if (event.key === 'Escape' && open && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
      event.preventDefault(); event.stopPropagation(); input.current?.focus({preventScroll:true}); close();
    }
  }} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <label htmlFor={id}>用在哪个项目（可选）</label>
    <div className="qr-project-input">
      <input id={id} ref={input} role="combobox" aria-expanded={open} aria-controls={open ? id+'-projects' : undefined}
        aria-autocomplete="list" aria-activedescendant={open && index >= 0 ? id+'-option-'+index : undefined}
        autoComplete="off" disabled={disabled} value={open ? query : selected.name}
        placeholder={open ? '搜索项目' : '暂不归入项目'} onFocus={begin} onClick={begin}
        onKeyDown={navigate} onChange={event => {setOpen(true);setQuery(event.target.value);setActive(0);}}/>
      {open && query ? <button type="button" className="qr-project-clear" aria-label="清除项目搜索"
        onMouseDown={event=>event.preventDefault()} onClick={()=>{setQuery('');setActive(0);input.current?.focus();}}><Icon name="close" size={12}/></button>
        : <Icon name={open ? 'search' : 'chevron-down'} size={14}/>}
    </div>
    {open && <div className="qr-project-options" ref={popup} popover="manual">
      <ul ref={options} id={id+'-projects'} role="listbox" aria-label="可选项目">
        {matches.map((project,i) => <li id={id+'-option-'+i} key={project.id} role="option"
          className={i === index ? 'is-active' : undefined} aria-selected={project.id===value}
          onMouseDown={event=>event.preventDefault()} onClick={()=>select(project.id)}>
          <span>{project.name}{project.detail && <small>{project.detail}</small>}</span>{project.id===value && <Icon name="check" size={13}/>}
        </li>)}
      </ul>
      {!matches.length && <p role="status">没有匹配的项目</p>}
    </div>}
  </div>;
}
