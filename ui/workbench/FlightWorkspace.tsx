import {useLayoutEffect, useRef, type ReactNode} from 'react';

export function FlightWorkspace({busy, onClose, children}:{
  busy:boolean; onClose:()=>void; children:ReactNode;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const close=useRef(onClose);
  const saving=useRef(busy);
  useLayoutEffect(()=>{close.current=onClose; saving.current=busy;},[onClose,busy]);
  useLayoutEffect(()=>{
    const dialog=ref.current!;
    const opener=document.activeElement;
    const rail=document.querySelector<HTMLElement>('.qd-product-shell > .qr-library-rail, .qd-product-shell > .qd-product-navigation');
    const canUseRail=rail && !document.querySelector('dialog:modal');
    const covered=canUseRail ? Array.from(rail.parentElement!.children).filter(
      (el):el is HTMLElement=>el instanceof HTMLElement && el!==rail && !el.inert,
    ) : [];
    const measure=()=>dialog.style.setProperty('--flight-rail',rail?.getBoundingClientRect().right+'px');
    const observer=new ResizeObserver(measure);
    const leave=(event:MouseEvent)=>{
      if(saving.current){event.preventDefault();event.stopImmediatePropagation();return;}
      close.current();
    };
    if (canUseRail) {
      measure(); observer.observe(rail);
      covered.forEach(el=>{el.inert=true;});
      rail.addEventListener('click',leave,true);
      dialog.show();
    } else {
      dialog.showModal();
    }
    dialog.querySelector<HTMLButtonElement>('[data-qd-dismiss]')?.focus({preventScroll:true});
    return ()=>{
      observer.disconnect();
      rail?.removeEventListener('click',leave,true);
      dialog.close();
      covered.forEach(el=>{el.inert=false;});
      if(opener instanceof HTMLElement && opener.isConnected && opener.getClientRects().length) opener.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} className="qfc-dialog qfc-workspace" aria-label="查航班"
    onCancel={event=>{if(event.target===event.currentTarget){event.preventDefault();if(!busy)onClose();}}}
    onKeyDown={event=>{
      if(event.key==='Escape'&&event.currentTarget.contains(event.target as Node)&&!event.defaultPrevented && !event.currentTarget.matches(':modal') &&
        !event.currentTarget.querySelector('dialog[open], [popover]:popover-open, [aria-expanded="true"][role="combobox"]')) {
        event.preventDefault();event.stopPropagation();if(!busy)onClose();
      }
    }}>{children}</dialog>;
}
