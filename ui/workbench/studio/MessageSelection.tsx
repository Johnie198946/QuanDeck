import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../../src/components/ui/Icon';
import {hashText} from '../../../src/data/contentHash';
import {messageSource,type MessageQuote} from '../../../src/data/noteDiscussion';
import {useSidebar} from './StudioInspector';

export function MessageText({id,role,children}:{id:string;role:MessageQuote['role'];children:ReactNode}){
  const side=useSidebar();
  const props={'data-message':side?.id,'data-turn':id,'data-role':role};
  return role==='answer'?<div className="qds-message-content" {...props}>{children}</div>:
    <span className="qds-message-content" {...props}>{children}</span>;
}

// One selection listener for an entire sidebar, including work and travel.
// Never infer a quote from an adjacent reply, a card, or the composer.
export function MessageSelection(){
  const side=useSidebar()!;
  const [item,show]=useState<{left:number;top:number;quote:MessageQuote}>();
  const current=useRef(side);current.current=side;
  const menu=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const clear=()=>show(undefined);
    function capture(){
      const selection=window.getSelection();
      if(!selection||selection.isCollapsed||selection.rangeCount!==1)return clear();
      const range=selection.getRangeAt(0);
      const start=range.startContainer;
      const root=(start instanceof Element?start:start.parentElement)?.closest<HTMLElement>('[data-message]');
      if(!root||root.dataset.message!==current.current.id||!root.contains(range.endContainer))return clear();
      const turnId=root.dataset.turn!,role=root.dataset.role as MessageQuote['role'];
      const text=messageSource(current.current.note,turnId,role);
      const quote=selection.toString().trim();
      if(!text||!quote||quote.length>4000)return clear();
      const rect=range.getBoundingClientRect();
      if(!rect.height)return clear();
      const prefix=range.cloneRange();
      prefix.selectNodeContents(root);prefix.setEnd(range.startContainer,range.startOffset);
      const offset=prefix.toString().length;
      show({left:Math.max(8,Math.min(innerWidth-184,rect.left+rect.width/2-84)),
        top:rect.top>54?rect.top-49:rect.bottom+7,
        quote:{turnId,role,offset,quote,version:hashText(text)}});
    }
    function key(e:KeyboardEvent){
      if(e.key==='Escape')clear();
      if(e.key==='Tab'&&menu.current&&!menu.current.contains(document.activeElement)){
        e.preventDefault();menu.current.querySelector('button')?.focus({preventScroll:true});
      }
    }
    document.addEventListener('selectionchange',capture);
    document.addEventListener('keydown',key);
    window.addEventListener('scroll',clear,true);
    window.addEventListener('resize',clear);
    return ()=>{
      document.removeEventListener('selectionchange',capture);
      document.removeEventListener('keydown',key);
      window.removeEventListener('scroll',clear,true);
      window.removeEventListener('resize',clear);
    };
  },[]);
  if(!item)return null;
  const act=(ask:boolean)=>{
    const message=item.quote;
    window.getSelection()?.removeAllRanges();show(undefined);
    if(ask)return side.cite({kind:'message',message});
    const prior=side.note.annotations?.find(a=>JSON.stringify(a.message)===JSON.stringify(message));
    side.work(prior?{id:'manual:'+prior.id}:{id:'annotation',turnId:message.turnId,message});
  };
  return createPortal(<div ref={menu} role="group" aria-label="对话选段" className="qds-message-selection"
    style={{left:item.left,top:item.top}} onMouseDown={e=>e.preventDefault()}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))show(undefined)}}>
    <button type="button" onClick={()=>act(true)}><Icon name="message" size={15}/>追问</button>
    <button type="button" onClick={()=>act(false)}><Icon name="pencil" size={15}/>批注</button>
  </div>,document.body);
}
