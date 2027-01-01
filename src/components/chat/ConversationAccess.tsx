import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,type ReactNode,type RefObject} from 'react';
import type {TemporaryEntry} from '../../data/temporaryConversation';
import type {ChatChannel} from '../../data/chat/channels';
import {Icon} from '../ui/Icon';

type Destination='start'|'report'|'project'|'note'|'discussion'|'task';
const rank:Record<Destination,number>={start:0,report:0,project:1,note:2,discussion:3,task:4};
type Field=RefObject<HTMLElement|null>;
type Entry={kind:Destination;root:Field;field:Field;reveal:()=>void;scope:()=>TemporaryEntry|undefined};
type FocusRequest={kind:Destination;route:number;modal:Element|null;root?:Field;owner?:HTMLElement};
type Access={cancel:()=>void;enter:()=>boolean;temporary:(selected?:ChatChannel)=>boolean;register:(entry:Entry)=>()=>void};
const Context=createContext<Access|null>(null);

// A shortcut only reveals an existing composer. The owner still controls
// scope, draft, chosen Agent, permissions and whether anything gets sent.
export function ConversationAccess({children,navigation,start,temporary}:{children:ReactNode;navigation:RefObject<number>;start:()=>'discussion'|'start';temporary:(entry:TemporaryEntry)=>void}){
  const fallback=useRef(start),ask=useRef(temporary);
  useLayoutEffect(()=>{fallback.current=start;ask.current=temporary},[start,temporary]);
  const access=useMemo<Access>(()=>{
    const entries=new Set<Entry>();
    let pending:FocusRequest|undefined;
    let frame=0;
    const cancel=()=>{
      pending=undefined;
      if(frame)cancelAnimationFrame(frame);
      frame=0;
    };
    const activeModal=()=>document.activeElement?.closest('dialog:modal')??document.querySelector('dialog:modal');
    const visible=(node:HTMLElement|null,owner?:Element|null)=>node?.isConnected&&
      (!owner||owner.contains(node))&&node.getClientRects().length&&
      !node.closest('[hidden],[inert],dialog:not([open])')&&node.checkVisibility({visibilityProperty:true});

    // Keep the request at the navigation level. A cold page may register late,
    // and Activity can replace a registration between reveal and focus.
    const focusPending=()=>{
      frame=0;
      if(!pending)return;
      const {kind,route,modal,root,owner}=pending;
      if(route!==navigation.current||activeModal()!==modal||(owner&&!owner.isConnected))return cancel();
      const entry=[...entries].find(e=>e.kind===kind&&(!root||root===e.root)&&visible(e.field.current,owner??modal));
      if(!entry)return;
      pending=undefined;
      if(!root)entry.reveal();
      const node=entry.field.current;
      if(!node?.isConnected||node.matches(':disabled'))return;
      node.focus({preventScroll:true});
      node.scrollIntoView({block:'nearest',inline:'nearest'});
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(focusPending)};
    const nearest=(includeReport=false)=>{
      const active=document.activeElement,modal=activeModal();
      const choices=[...entries].filter(entry=>(includeReport||entry.kind!=='report')&&visible(entry.root.current,modal));
      const score=(entry:Entry)=>rank[entry.kind]+(active&&entry.root.current?.contains(active)?8:0);
      return {modal,target:choices.sort((a,b)=>score(b)-score(a))[0]};
    };
    return {
      cancel,
      register(entry){
        entries.add(entry);
        if(entry.kind===pending?.kind)schedule();
        return ()=>{entries.delete(entry)};
      },
      temporary(selected){
        const {target,modal}=nearest(true);
        if(!target&&modal)return false;
        cancel();
        ask.current({...target?.scope(),...selected&&{selected}});
        return true;
      },
      enter(){
        const {target,modal}=nearest();
        cancel();
        // Do not close an editor or transfer a question to a hidden note.
        if(!target&&modal)return false;
        if(target){
          const owner=target.root.current!;
          target.reveal();
          const route=navigation.current;
          pending=target.kind==='project'
            ? {kind:'discussion',route,modal,owner}
            : {kind:target.kind,route,modal,root:target.root};
        }else{
          const kind=fallback.current();
          pending={kind,route:navigation.current,modal};
        }
        schedule();
        return true;
      },
    };
  },[navigation]);
  useEffect(()=>{
    const shortcut=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.altKey||
        !(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='j')return;
      if(event.shiftKey?access.temporary():access.enter())event.preventDefault();
    };
    const supersede=(event:KeyboardEvent)=>{if(!event.repeat)access.cancel()};
    window.addEventListener('keydown',supersede,true);
    window.addEventListener('pointerdown',access.cancel,true);
    window.addEventListener('blur',access.cancel);
    window.addEventListener('keydown',shortcut);
    return ()=>{
      access.cancel();
      window.removeEventListener('keydown',supersede,true);
      window.removeEventListener('pointerdown',access.cancel,true);
      window.removeEventListener('blur',access.cancel);
      window.removeEventListener('keydown',shortcut);
    };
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
  useLayoutEffect(()=>access?.register({
    kind,root,field,scope:()=>offer.current?.(),reveal:()=>show.current?.(),
  }),[access,kind,root,field]);
}
