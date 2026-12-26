import {useEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {useReducedEffects} from '../../src/components/ui/useReducedEffects';

/** Snapshot just the selected folder. Reading the project must finish before we
 * ask Chromium to freeze a frame. Navigation works without a snapshot too. */
export function useProjectTransition(){
  const reduced=useReducedEffects();
  const active=useRef<ViewTransition|undefined>(undefined);
  useEffect(()=>()=>active.current?.skipTransition(),[reduced]);
  return (projectId:string,change:()=>void)=>{
    const root=document.documentElement;
    const row=document.querySelector<HTMLElement>('.qdesk-name[data-project-id="'+CSS.escape(projectId)+'"]');
    const summary=document.querySelector<HTMLElement>('.qdesk-overview[data-project-id="'+CSS.escape(projectId)+'"]');
    const source=summary?.getClientRects().length?summary.querySelector('.qdesk-heading'):row;
    const rect=source?.getBoundingClientRect();
    if(reduced||!document.startViewTransition||!row||!rect?.width||rect.bottom<0||rect.top>window.innerHeight||active.current){
      active.current?.skipTransition();change();return;
    }
    row.dataset.moving='';
    root.dataset.projectMotion='';
    const transition=document.startViewTransition(()=>flushSync(change));
    active.current=transition;
    const finish=()=>{
      delete row.dataset.moving;
      delete root.dataset.projectMotion;
      active.current=undefined;
    };
    void transition.ready.catch(()=>{});
    void transition.finished.then(finish,finish);
  };
}
