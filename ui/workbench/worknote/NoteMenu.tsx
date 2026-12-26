import {useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode,type RefObject} from 'react';
import {Popover} from '../../../src/components/ui/Popover';
import {I} from './common';

type Props={
  name:string;label:ReactNode;hint?:string;className?:string;
  anchor?:RefObject<HTMLButtonElement|null>;
  shortcut?:(digit:number)=>void;
  children:(choose:(action:()=>void)=>void)=>ReactNode;
};

// Keep the dialog owners mounted. Only their launchers live in a menu.
export function NoteMenu({name,label,hint,className='',anchor,shortcut,children}:Props){
  const [open,setOpen]=useState(false);
  const local=useRef<HTMLButtonElement>(null);
  const button=anchor??local;
  const host=useRef<HTMLDivElement>(null);
  function choose(action:()=>void){
    setOpen(false);
    button.current?.focus({preventScroll:true});
    action();
  }
  useLayoutEffect(()=>{
    if(!open)return;
    const root=host.current!,menu=root.querySelector<HTMLElement>('.qd-popover')!;
    const fit=()=>{
      const {right,bottom}=root.getBoundingClientRect();
      const bounds=root.closest('.qd-writing')!.getBoundingClientRect();
      const left=Math.max(bounds.left+8,Math.min(right-menu.offsetWidth,bounds.right-8-menu.offsetWidth));
      menu.style.right=Math.round(right-left-menu.offsetWidth)+'px';
      menu.style.maxHeight=Math.max(80,bounds.bottom-bottom-18)+'px';
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(root.closest('.qd-writing')!);
    observer.observe(root);
    window.addEventListener('resize',fit);
    return ()=>{observer.disconnect();window.removeEventListener('resize',fit)};
  },[open]);
  function navigate(e:KeyboardEvent<HTMLDivElement>){
    if(e.altKey||e.metaKey||e.ctrlKey||e.nativeEvent.isComposing)return;
    if(!open){
      if(e.key==='ArrowDown'){e.preventDefault();setOpen(true)}
      return;
    }
    if(shortcut&&/^[0-6]$/.test(e.key)){
      e.preventDefault();choose(()=>shortcut(Number(e.key)));return;
    }
    const rows=[...host.current!.querySelectorAll<HTMLButtonElement>('.qd-popover button:enabled')];
    if(!rows.length)return;
    const at=rows.indexOf(e.target as HTMLButtonElement);
    const index=e.key==='Home'?0:e.key==='End'?rows.length-1:
      e.key==='ArrowDown'?(at+1)%rows.length:e.key==='ArrowUp'?(at+rows.length-1)%rows.length:-1;
    if(index>=0){e.preventDefault();rows[index].focus()}
  }
  return <div className={'noteMenu '+className} ref={host} onKeyDown={navigate}
    onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <button ref={button} type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={name}
      title={hint||name} onClick={()=>setOpen(!open)}>{label}<I n="chevron-down" size={12}/></button>
    <Popover open={open} label={name} onClose={()=>setOpen(false)} className="noteMenuPanel">
      {open&&children(choose)}
    </Popover>
  </div>;
}
