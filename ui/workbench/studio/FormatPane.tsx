import {useLayoutEffect,useRef} from 'react';
import {useState,type ReactNode} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import type {OpenNoteReceipt} from '../../../src/components/knowledge/NoteReceiptMarks';
import type {noteChatActivity} from '../../../src/data/projections/chatTasks';
import type {taskAppointments} from '../../../src/data/projections/progressTargets';
import {PageTools} from './NotePages';
import {EditingControls} from './StudioInspector';
import {Icon} from '../../../src/components/ui/Icon';

export interface FormatSource{
  openDestination?:(target:import('../../../src/data/workspaceQuestion').WorkspaceTarget)=>void;
  pane:ReactNode;
  flush:()=>Promise<KnowledgeNote|undefined>;
  preferred:boolean;
  hasWork:boolean;
  focusTodo?:string;
  workId?:string;
  activity?:ReturnType<typeof noteChatActivity>&{appointments?:ReturnType<typeof taskAppointments>};
  openReceipt:OpenNoteReceipt;
}
export function FormatPane({source,done,at}:{source:FormatSource;done:()=>void;at?:{line:number}}){
  const pane=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(at===undefined)return;
    const id=requestAnimationFrame(()=>{
      const body=pane.current?.querySelector<HTMLElement>('.qd-writer-content');
      const target=body?.querySelector<HTMLElement>('[data-note-line="'+at.line+'"]')??
        Array.from(body?.querySelectorAll<HTMLElement>('[data-note-line]')??[]).reverse().find(el=>Number(el.dataset.noteLine)<at.line);
      if(!target||!body)return;
      body.focus({preventScroll:true});
      const anchor=target.querySelector('th,td,li')||target;
      const r=document.createRange();r.selectNodeContents(anchor);r.collapse(true);
      const selection=getSelection();selection?.removeAllRanges();selection?.addRange(r);
      target.scrollIntoView({block:'center',inline:'nearest'});
    });
    return ()=>cancelAnimationFrame(id);
  },[at]);
  const {toast}=useWorkdeck();
  const [saving,pending]=useState(false);
  async function finish(){
    pending(true);
    try{
      if(!await source.flush())throw Error('写下一句话后再保存。');
      done();
    }catch(e){toast(e instanceof Error?e.message:'保存失败，请稍后重试','error')}
    finally{pending(false)}
  }
  return <section ref={pane} className="qds-format-pane" aria-label="正文排版">
    <EditingControls.Provider value={<><PageTools/><button className="qds-action" type="button" disabled={saving}
      onClick={()=>void finish()}><Icon name="check" size={15}/>{saving?'保存中':'完成'}</button></>}>
      {source.pane}
    </EditingControls.Provider>
  </section>;
}
