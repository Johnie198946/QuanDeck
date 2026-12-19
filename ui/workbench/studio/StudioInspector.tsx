import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../../src/components/ui/Icon';
import './inspector.css';

export const EditingControls=createContext<ReactNode>(null);
const InspectorContext=createContext<{visible:boolean; toggle:()=>void}|null>(null);

export function InspectorActions(){
  const tools=useContext(InspectorContext);
  const done=useContext(EditingControls);
  if(!tools)return null;
  return <>
    <button type="button" className="qd-note-share" aria-expanded={tools.visible} aria-label="笔记批注与地图"
      title="笔记批注与地图" onMouseDown={e=>e.preventDefault()} onClick={tools.toggle}><Icon name="message" size={16}/></button>
    {done}
  </>;
}

// A selection may open a thread or a place without replacing the current
// document. Overlay only the chat column. Keep its draft and scroll position.
export function useInspector(root:RefObject<HTMLElement|null>,embedded:boolean){
  const [visible,show]=useState<boolean>();
  const [host,mount]=useState<HTMLElement|null>(null);
  const pane=useRef<HTMLDivElement>(null);
  function close(){
    show(false);
    root.current?.querySelector<HTMLElement>('[aria-label="笔记批注与地图"]')?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(!embedded)return;
    mount(root.current?.closest<HTMLElement>('.qds-desk,.qd-writing .workspace')??null);
  },[embedded,root]);
  useLayoutEffect(()=>{
    if(!visible||!host||!pane.current)return;
    const node=pane.current;
    const chat=host.querySelector<HTMLElement>(':scope > .qds-chat,:scope > .assistant');
    const layout=()=>{
      const width=chat?.offsetWidth||0;
      node.style.width=Math.min(host.clientWidth,width||404)+'px';
    };
    layout();
    const watch=new ResizeObserver(layout);
    watch.observe(host);
    const previous=chat?.inert;
    if(chat){chat.inert=true;watch.observe(chat)}
    return ()=>{
      watch.disconnect();
      if(chat)chat.inert=!!previous;
    };
  },[host,visible]);
  const toggle=()=>visible?close():show(true);
  const header=(children:ReactNode)=>embedded?<InspectorContext.Provider value={{visible:!!visible,toggle}}>{children}</InspectorContext.Provider>:children;
  const layer=(children:ReactNode)=>!embedded?children:host&&visible!==undefined?createPortal(
    <div ref={pane} hidden={!visible} className="qds-inspector" onKeyDown={event=>{
      if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing&&
        !(event.target as Element).closest('dialog,[role=menu],:popover-open,.qn-work-annotation,.qn-work-ask')){
        event.stopPropagation();event.preventDefault();close();
      }
    }}>
      <div className="qds-inspector-head"><button type="button" aria-label="返回对话" onClick={close}>
        <Icon name="chevron-left" size={15}/>返回对话</button>
        <button type="button" aria-label="关闭笔记工具" onClick={close}><Icon name="close" size={15}/></button></div>
      {children}
    </div>,host):null;
  return {visible:!embedded||!!visible,header,layer,open:()=>{if(embedded)show(true)}};
}
