import {useLayoutEffect, useState, type RefObject} from 'react';
import {createPortal} from 'react-dom';

export interface CommentPin { id:string; ids:string[]; x:number; y:number }
interface Link {
  id:string; kind?:string; active:boolean;
  path:string; x:number; y:number; startX:number; startY:number;
}

// A single marker can represent several turns. The thread, including its
// collapsed summary, has one endpoint even when all of its turns are open.
export function NoteCommentLinks({panel,sheet,pins,activeId}:{
  panel:HTMLElement; sheet:RefObject<HTMLElement|null>; pins:CommentPin[]; activeId?:string;
}) {
  const [links,setLinks]=useState<Link[]>([]);
  useLayoutEffect(()=>{
    const root=sheet.current,editor=root?.closest('.qr-reading-main');
    if(!root || !editor)return;
    const markers=new Map<string,HTMLElement>();
    const buttons=new Map(Array.from(root.querySelectorAll<HTMLElement>('.qn-comment-pin'),el=>[el.dataset.commentId,el]));
    for(const pin of pins){
      const button=buttons.get(pin.id);
      if(button)for(const id of pin.ids)markers.set(id,button);
    }
    let frame=0;
    function measure(){
      frame=0;
      const left=editor!.getBoundingClientRect(),right=panel.getBoundingClientRect(),next:Link[]=[];
      // Stacked or hidden panels have no shared gutter.
      if(right.left>=left.right-1 && right.width && left.width){
        for(const node of panel.querySelectorAll<HTMLElement>(':scope > [data-comment-link]')){
          const id=node.dataset.commentLink!;
          const pin=markers.get(id)?.getBoundingClientRect();
          if(!pin || !pin.width)continue;
          const startY=pin.top+pin.height/2;
          if(startY<left.top || startY>left.bottom)continue;
          const card=node.getBoundingClientRect();
          if(card.bottom<=right.top || card.top>=right.bottom)continue;
          const startX=Math.min(pin.right,left.right),x=card.left,middle=(x+startX)/2;
          const y=Math.max(right.top+4,Math.min(card.top+Math.min(card.height/2,58),right.bottom-4));
          const path='M '+startX+' '+startY+' C '+middle+' '+startY+', '+middle+' '+y+', '+x+' '+y;
          next.push({id,kind:node.dataset.commentKind,active:id===activeId,path,x,y,startX,startY});
        }
      }
      setLinks(previous=>previous.length===next.length && previous.every((link,i)=>
        link.id===next[i].id && link.kind===next[i].kind && link.active===next[i].active && link.path===next[i].path
      ) ? previous : next);
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure);};
    const resize=new ResizeObserver(schedule);
    function observeCards(){
      resize.disconnect();
      resize.observe(panel);
      resize.observe(editor!);
      for(const child of panel.children)resize.observe(child);
      schedule();
    }
    const mutation=new MutationObserver(observeCards);
    mutation.observe(panel,{childList:true});
    observeCards();
    document.addEventListener('scroll',schedule,true);
    window.addEventListener('resize',schedule);
    return ()=>{
      resize.disconnect();mutation.disconnect();cancelAnimationFrame(frame);
      document.removeEventListener('scroll',schedule,true);
      window.removeEventListener('resize',schedule);
    };
  },[panel,sheet,pins,activeId]);
  const host=panel.closest('.qr-editor-workspace') ?? sheet.current;
  return !!links.length && host && createPortal(<svg className="qn-comment-connections" aria-hidden="true">
    {links.map(link=><g key={link.id} className="qn-comment-connector" data-connector-id={link.id} data-active={link.active}
      data-comment-kind={link.kind} data-result-kind={link.kind==='task'?'task':link.kind?'answer':undefined}>
      <path d={link.path}/><circle cx={link.startX} cy={link.startY} r={3}/><circle cx={link.x} cy={link.y} r={3.5}/>
    </g>)}
  </svg>,host);
}
