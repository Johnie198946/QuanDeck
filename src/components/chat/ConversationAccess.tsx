import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,type ReactNode,type RefObject} from 'react';

type Destination='start'|'project'|'note'|'discussion'|'task';
const rank:Record<Destination,number>={start:0,project:1,note:2,discussion:3,task:4};
type Entry={kind:Destination;root:RefObject<HTMLElement|null>;open:()=>void};
type Access={enter:()=>boolean;register:(entry:Entry)=>()=>void};
const Context=createContext<Access|null>(null);

// A shortcut only reveals an existing composer. The owner still controls
// scope, draft, chosen Agent, permissions and whether anything gets sent.
export function ConversationAccess({children,start}:{children:ReactNode;start:()=>'discussion'|'start'}){
  const fallback=useRef(start);
  useLayoutEffect(()=>{fallback.current=start},[start]);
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
    return {
      register(entry){
        entries.add(entry);
        if(entry.kind===pending?.kind)requestAnimationFrame(focusPending);
        return ()=>{entries.delete(entry)};
      },
      enter(){
        const active=document.activeElement;
        const modal=active?.closest('dialog:modal')??document.querySelector('dialog:modal');
        const choices=[...entries].filter(entry=>visible(entry,modal));
        const score=(entry:Entry)=>rank[entry.kind]+(active&&entry.root.current?.contains(active)?8:0);
        const target=choices.sort((a,b)=>score(b)-score(a))[0];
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
      if(event.defaultPrevented||event.isComposing||event.repeat||event.shiftKey||event.altKey||
        !(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='j')return;
      if(access.enter())event.preventDefault();
    };
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[access]);
  return <Context.Provider value={access}>{children}</Context.Provider>;
}

export function useOpenConversation(){return useContext(Context)?.enter}

export function useConversationEntry(kind:Destination,root:Entry['root'],reveal?:()=>void,field:Entry['root']=root){
  const access=useContext(Context);
  const show=useRef(reveal);
  useLayoutEffect(()=>{show.current=reveal},[reveal]);
  // React Activity removes the layout effect when the page goes off screen.
  useLayoutEffect(()=>{
    if(!access)return;
    let frame=0;
    const unregister=access.register({kind,root,open(){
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
