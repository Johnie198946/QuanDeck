import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,type ReactNode,type RefObject} from 'react';
import type {TemporaryEntry} from '../../data/temporaryConversation';
import type {ChatChannel} from '../../data/chat/channels';
import {Icon} from '../ui/Icon';

type Destination='start'|'report'|'project'|'note'|'discussion'|'task';
const rank:Record<Destination,number>={start:0,report:0,project:1,note:2,discussion:3,task:4};
type Entry={kind:Destination;root:RefObject<HTMLElement|null>;open:()=>void;scope:()=>TemporaryEntry|undefined};
type Access={enter:()=>boolean;temporary:(selected?:ChatChannel)=>boolean;register:(entry:Entry)=>()=>void};
const Context=createContext<Access|null>(null);

// A shortcut only reveals an existing composer. The owner still controls
// scope, draft, chosen Agent, permissions and whether anything gets sent.
export function ConversationAccess({children,start,temporary}:{children:ReactNode;start:()=>'discussion'|'start';temporary:(entry:TemporaryEntry)=>void}){
  const fallback=useRef(start),ask=useRef(temporary);
  useLayoutEffect(()=>{fallback.current=start;ask.current=temporary},[start,temporary]);
  const access=useMemo<Access>(()=>{
    const entries=new Set<Entry>();
    let pending:{kind:Destination;until:number;owner?:HTMLElement}|undefined;
    const visible=(entry:Entry,modal?:Element|null)=>{
      const node=entry.root.current;
      return node?.isConnected&&(!modal||modal.contains(node))&&node.getClientRects().length&&
        !node.closest('[hidden],[inert],dialog:not([open])')&&node.checkVisibility({visibilityProperty:true});
    };
    const focusPending=()=>{
      if(!pending||performance.now()>pending.until||document.querySelector('dialog:modal'))return;
      const entry=[...entries].find(e=>e.kind===pending?.kind&&visible(e,pending.owner));
      if(entry){pending=undefined;entry.open()}
    };
    const nearest=(includeReport=false)=>{
      const active=document.activeElement;
      const modal=active?.closest('dialog:modal')??document.querySelector('dialog:modal');
      const choices=[...entries].filter(entry=>(includeReport||entry.kind!=='report')&&visible(entry,modal));
      const score=(entry:Entry)=>rank[entry.kind]+(active&&entry.root.current?.contains(active)?8:0);
      return {modal,target:choices.sort((a,b)=>score(b)-score(a))[0]};
    };
    return {
      register(entry){
        entries.add(entry);
        if(entry.kind===pending?.kind)requestAnimationFrame(focusPending);
        return ()=>{entries.delete(entry)};
      },
      temporary(selected){
        const {target,modal}=nearest(true);
        if(!target&&modal)return false;
        pending=undefined;
        ask.current({...target?.scope(),...selected&&{selected}});
        return true;
      },
      enter(){
        const {target,modal}=nearest();
        pending=undefined;
        if(target){
          if(target.kind==='project'){
            pending={kind:'discussion',owner:target.root.current!,until:performance.now()+3000};
            requestAnimationFrame(focusPending);
          }
          target.open();return true
        }
        // Do not close an editor or transfer a question to a hidden note.
        if(modal)return false;
        pending={kind:fallback.current(),until:performance.now()+3000};
        requestAnimationFrame(focusPending);
        return true;
      },
    };
  },[]);
  useEffect(()=>{
    const shortcut=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey||
        !(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='j')return;
      if(event.shiftKey?access.temporary():access.enter())event.preventDefault();
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[access]);
  return <Context.Provider value={access}>{children}</Context.Provider>;
}

export function useOpenConversation(){return useContext(Context)?.enter}
export function useOpenTemporary(){return useContext(Context)?.temporary}
export function TemporaryButton({className='qpc-plus'}:{className?:string}){
  const open=useOpenTemporary();
  return open&&<button className={className} type="button" aria-label="临时问问" title="临时问问 · 关闭后清空"
    onClick={()=>open()}><Icon name="message-question" size={17}/></button>;
}

export function useConversationEntry(kind:Destination,root:Entry['root'],reveal?:()=>void,field:Entry['root']=root,scope?:Entry['scope']){
  const access=useContext(Context);
  const show=useRef(reveal);
  const offer=useRef(scope);
  useLayoutEffect(()=>{show.current=reveal;offer.current=scope},[reveal,scope]);
  // React Activity removes the layout effect when the page goes off screen.
  useLayoutEffect(()=>{
    if(!access)return;
    let frame=0;
    const unregister=access.register({kind,root,scope:()=>offer.current?.(),open(){
      show.current?.();
      if(kind==='project')return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const node=field.current;
        if(!node?.isConnected||node.matches(':disabled')||!node.getClientRects().length)return;
        node.focus({preventScroll:true});
        node.scrollIntoView({block:'nearest',inline:'nearest'});
      });
    }});
    return ()=>{cancelAnimationFrame(frame);unregister()};
  },[access,kind,root,field]);
}
