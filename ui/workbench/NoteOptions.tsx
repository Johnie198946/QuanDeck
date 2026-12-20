import {createContext,useContext,useLayoutEffect,useRef,useState,type ComponentProps,type RefObject} from 'react';
import {createPortal} from 'react-dom';

// Only the triggers move into More. Their dialogs and document observers
// stay mounted in the editor when the menu closes.
type Outlet={host:HTMLElement;close:()=>void};
export function useNoteOptions(revealEditor?:()=>void){
  const [outlet,mount]=useState<Outlet>();
  const anchor=useRef<HTMLButtonElement>(null);
  return {outlet,mount,anchor,revealEditor};
}
export type NoteOptionsTarget=ReturnType<typeof useNoteOptions>;
export const NoteOptions=createContext<NoteOptionsTarget|null>(null);

export function NoteOptionsSlot({options:{mount},close}:{options:NoteOptionsTarget;close:()=>void}){
  const host=useRef<HTMLDivElement>(null);
  const dismiss=useRef(close);
  dismiss.current=close;
  useLayoutEffect(()=>{
    mount({host:host.current!,close:()=>dismiss.current()});
    return ()=>mount(undefined);
  },[mount]);
  return <div className="qr-note-options" ref={host} role="group" aria-label="笔记工具"/>;
}

export function useNoteTrigger(){
  const local=useRef<HTMLButtonElement>(null);
  return useContext(NoteOptions)?.anchor??local;
}

type Props=Omit<ComponentProps<'button'>,'onClick'|'ref'> & {
  trigger?:RefObject<HTMLButtonElement|null>;
  onSelectTool:(source:HTMLButtonElement)=>void;
};
export function NoteOption({trigger,onSelectTool,...props}:Props){
  const menu=useContext(NoteOptions);
  const button=<button type="button" {...props} ref={menu?undefined:trigger} onClick={e=>{
    const source=menu?.anchor.current??e.currentTarget;
    menu?.outlet?.close();
    // A dialog inside the hidden document would make the narrow Chat view inert.
    menu?.revealEditor?.();
    onSelectTool(source);
  }}/>;
  if(!menu)return button;
  return menu.outlet?createPortal(button,menu.outlet.host):null;
}
