import {useId,useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {projectGoal} from '../../src/data/projectGoal';
import type {Snapshot} from '../../src/data/types';
import {menuSpace,menuSide,menuOffset} from './menuPosition';
import './work-link-picker.css';

export type LinkOption={
  id:string;title:string;detail?:string;group?:string;icon?:IconName;meta?:string;keywords?:string;
};
export function projectOptions(projects:Snapshot[]):LinkOption[]{
  const names=new Set<string>(),duplicates=new Set<string>();
  for(const {project:p} of projects){
    if(names.has(p.name))duplicates.add(p.name);
    names.add(p.name);
  }
  return projects.map(({project:p})=>({id:p.id,title:p.name,icon:'folder',
    detail:duplicates.has(p.name)?projectGoal(p).goal?.trim()||p.id:undefined}));
}

type Props={
  label:string;value:string;items:LinkOption[];onChange:(value:string)=>void;
  placeholder:string;selectedText?:string;search:string;icon:IconName;disabled?:boolean;description?:string;
  heading?:ReactNode;
  quickFilter?:{label:string;matches:(option:LinkOption)=>boolean};
};

/** Keep the picker in the dialog's focus order. The top layer frees the
 * results from its scrolling container without a portal to an inert body. */
export function WorkLinkPicker({label,value,items,onChange,placeholder,selectedText,search,icon,disabled,description,heading,quickFilter}:Props){
  const id=useId(),button=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false),[query,filter]=useState(''),[active,focus]=useState(0);
  const selected=items.find(o=>o.id===value);
  const [limited,limit]=useState(false);
  const visible=open&&limited&&quickFilter?items.filter(quickFilter.matches):items;
  const terms=query.trim().toLocaleLowerCase().split(/\s+/);
  const options=!open||!query.trim()?visible:visible.filter(o=>{
    const text=[o.title,o.detail,o.group,o.meta,o.keywords].filter(Boolean).join(' ').toLocaleLowerCase();
    return terms.every(term=>text.includes(term));
  });
  const index=Math.min(active,options.length-1);
  function begin(){
    limit(false);filter('');focus(Math.max(0,items.findIndex(o=>o.id===value)));setOpen(true);
  }
  function close(){
    setOpen(false);button.current?.focus({preventScroll:true});
  }
  function select(item:LinkOption){
    close();onChange(item.id);
  }
  function navigate(e:KeyboardEvent){
    if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
    switch(e.key){
      case 'Escape':close();break;
      case 'ArrowDown':focus(Math.max(0,Math.min(index+1,options.length-1)));break;
      case 'ArrowUp':focus(Math.max(0,index-1));break;
      case 'Enter':if(options[index])select(options[index]);break;
      default:return;
    }
    e.preventDefault();e.stopPropagation();
  }
  useLayoutEffect(()=>{
    if(!open)return;
    if(disabled){setOpen(false);return}
    const anchor=button.current!,popup=panel.current!,viewport=window.visualViewport;
    popup.showPopover?.();
    const dialog=anchor.closest('dialog');
    let preferred=0;
    function position(){
      const space=menuSpace(anchor);
      popup.style.width=Math.min(space.right-space.left,Math.max(304,space.rect.width))+'px';
      // Keep the search box still as the result count changes. Constrain
      // horizontal alignment to the form when the menu fits inside it.
      if(!preferred)preferred=Math.min(328,popup.scrollHeight+2);
      const side=menuSide(space,preferred);
      const height=Math.min(328,space[side]);
      popup.style.maxHeight=height+'px';
      popup.style.minHeight=(side==='above'?Math.min(preferred,height):0)+'px';
      const bounds=dialog?.getBoundingClientRect();
      if(bounds&&Math.min(space.right,bounds.right)-Math.max(space.left,bounds.left)>=popup.offsetWidth){
        space.left=Math.max(space.left,bounds.left);space.right=Math.min(space.right,bounds.right);
      }
      const {left,top}=menuOffset(space,popup.offsetWidth,popup.offsetHeight,side);
      popup.style.left=left+'px';popup.style.top=top+'px';
    }
    position();input.current?.focus({preventScroll:true});
    const resize=new ResizeObserver(position);
    resize.observe(anchor);resize.observe(popup);
    const visible=new IntersectionObserver(([entry])=>{if(!entry.isIntersecting)setOpen(false)});
    visible.observe(anchor);
    const outside=(e:PointerEvent)=>{
      if(e.target instanceof Node&&!anchor.parentElement?.contains(e.target))setOpen(false);
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('scroll',position,true);window.addEventListener('resize',position);
    viewport?.addEventListener('resize',position);viewport?.addEventListener('scroll',position);
    return ()=>{
      resize.disconnect();visible.disconnect();
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('scroll',position,true);window.removeEventListener('resize',position);
      viewport?.removeEventListener('resize',position);viewport?.removeEventListener('scroll',position);
      if(popup.matches(':popover-open'))popup.hidePopover();
    };
  },[open,disabled]);
  useLayoutEffect(()=>{
    const box=list.current,item=box?.querySelector<HTMLElement>('[data-active=true]');
    if(!open||!box||!item)return;
    const bounds=box.getBoundingClientRect(),rect=item.getBoundingClientRect();
    if(rect.top<bounds.top)box.scrollTop-=bounds.top-rect.top;
    else if(rect.bottom>bounds.bottom)box.scrollTop+=rect.bottom-bounds.bottom;
  },[open,index,query,limited]);
  return <div className="qd-link-picker" onBlur={e=>{
    if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);
  }}>
    <button ref={button} type="button" className="qd-link-trigger" aria-expanded={open} aria-haspopup="listbox"
      disabled={disabled} aria-controls={open?id:undefined} aria-label={label}
      aria-describedby={[id+'-value',selected?.meta?id+'-meta':'',description].filter(Boolean).join(' ')} data-empty={!selected||undefined}
      onClick={()=>open?close():begin()} onKeyDown={e=>{
        if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();e.stopPropagation();begin()}
      }}>
      {heading??<Icon name={selected?.icon??icon} size={16}/>}
      <span id={id+'-value'} className="qd-link-name">{selectedText||selected?.title||placeholder}
        {!selectedText&&selected?.detail&&<small>{selected.detail}</small>}
      </span>
      {selected?.meta&&<span id={id+'-meta'} className="qd-link-meta">{selected.meta}</span>}
      <Icon name="chevron-down" size={15}/>
    </button>
    {open&&<div ref={panel} className="qd-link-menu" popover="manual" onKeyDown={navigate}>
      <div className="qd-link-search"><Icon name="search" size={16}/>
        <input ref={input} aria-label={search} placeholder={search} autoComplete="off" role="combobox"
          aria-haspopup="listbox" aria-expanded="true" aria-controls={id} aria-autocomplete="list"
          aria-activedescendant={index<0?undefined:id+'-'+index} value={query}
          onChange={e=>{filter(e.target.value);focus(0)}}/>
        {query&&<button type="button" aria-label="清除搜索" onMouseDown={e=>e.preventDefault()}
          onClick={()=>{filter('');focus(0);input.current?.focus()}}><Icon name="close" size={14}/></button>}
        {quickFilter&&<button type="button" className="qd-link-filter" aria-pressed={limited}
          onKeyDown={e=>{if(e.key==='Enter')e.stopPropagation()}}
          onClick={()=>{limit(!limited);focus(0);input.current?.focus({preventScroll:true})}}>{quickFilter.label}</button>}
      </div>
      <div role="listbox" ref={list} id={id} aria-label={label}>
        {options.map((o,i)=><div key={o.id}>
          {o.group&&options[i-1]?.group!==o.group&&<div className="qd-link-group" aria-hidden>{o.group}</div>}
          <div id={id+'-'+i} role="option" aria-selected={o.id===value} data-active={i===index}
            onPointerMove={e=>{if(e.pointerType==='mouse'&&(e.movementX||e.movementY)&&i!==index)focus(i)}}
            onMouseDown={e=>e.preventDefault()} onClick={()=>select(o)}>
            <Icon name={o.icon??icon} size={16}/>
            <span className="qd-link-name">{o.title}{o.detail&&<small>{o.detail}</small>}</span>
            {o.meta&&<span className="qd-link-meta">{o.meta}</span>}
            {o.id===value&&<Icon name="check" size={16}/>}
          </div>
        </div>)}
      </div>
      {!options.length&&<div className="qd-link-empty" role="status">没有匹配结果，试试其他关键词</div>}
    </div>}
  </div>;
}
