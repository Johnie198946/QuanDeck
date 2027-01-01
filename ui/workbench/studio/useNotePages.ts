
import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {readKnowledge} from '../../../src/data/knowledgeStore';
import {inStudio,submitStudio,type StudioSubmission} from '../../../src/data/studioStore';
import {changeNotePages} from '../../../src/data/notePageStore';
import {notePages,pageTarget,type PageOrigin,type PageTarget,type PageGraphic} from '../../../src/data/notePages';
import {scopeKey} from '../../../src/data/workNote';

export type PageDialog=
  |{kind:'add'|'manage'}
  |{kind:'outline';text:string;from?:PageOrigin;deck?:{file:import('../../../src/data/projections/noteWork').WorkDocument;slides:string[][];version?:string}}
  |{kind:'graphics';initial?:PageGraphic}
  |{kind:'use';text:string;from:PageOrigin;target?:PageTarget;base:KnowledgeNote};
type Command=Parameters<typeof changeNotePages>[1];
type Options={flushMain:()=>Promise<KnowledgeNote|undefined>;showBody:(page?:string)=>void;enabled:boolean};

export function useNotePages(note:KnowledgeNote,options:Options){
  const {toast}=useWorkdeck();
  const [activeId,activate]=useState<string>();
  const [popup,open]=useState<PageDialog>();
  const [undo,remember]=useState<{id:string;version:number;body:string;title?:string}>();
  const [removed,restoreId]=useState<string>();
  const nameNext=useRef<string>(undefined);
  useEffect(()=>{
    if(!removed)return;
    const timer=window.setTimeout(()=>restoreId(undefined),8000);
    return ()=>window.clearTimeout(timer);
  },[removed]);
  const [cached,cache]=useState<KnowledgeNote>();
  const [busy,lock]=useState(false);
  const serial=useRef(Promise.resolve()),switching=useRef(false);
  const compose=useRef<((text:string)=>void)>(undefined);
  const writer=useRef<{flush:()=>Promise<KnowledgeNote>;id:string}>(undefined);
  const enabled=options.enabled&&!note.specProjectId&&note.studio?.kind==='note';
  const current=enabled&&cached&&(note.pageBook?.version??0)<(cached.pageBook?.version??0)?cached:note;
  const pages=notePages(current);
  const page=enabled?pages.find(p=>p.id===activeId):undefined;
  const index=page?pages.indexOf(page):-1;
  const fail=(e:unknown)=>toast(e instanceof Error?e.message:'未能保存这一页。','error');
  function commit(base:KnowledgeNote,op:Command,verify?:(note:KnowledgeNote)=>void){
    const update=serial.current.then(async()=>{
      const result=await changeNotePages(base,op,verify);
      cache(result);
      return result;
    });
    serial.current=update.then(()=>{},()=>{});
    return update;
  }
  async function flush(){
    const saved=page&&writer.current?.id===page.id?await writer.current.flush():await options.flushMain();
    if(!saved)throw Error('请先写下标题或一句正文。');
    await serial.current;
    const latest=(await readKnowledge()).notes.find(n=>n.id===note.id&&!n.archivedAt);
    if(!latest||latest.revision!==saved.revision||scopeKey(note.studio?.work?.owner)!==scopeKey(latest.studio?.work?.owner)||
      (note.studio?.membershipRevision??0)!==(latest.studio?.membershipRevision??0))
      throw Error('笔记或所属项目已有变化，请核对后继续。');
    if(page){
      const target=pageTarget(latest,page.id);
      if(target.version!==pageTarget(saved,page.id).version||target.number!==index+1)
        throw Error('其他地方修改了这页，请核对后再试。');
    }
    cache(latest);
    return inStudio(latest);
  }
  async function apply(op:Command,expected?:PageTarget,verify?:(note:KnowledgeNote)=>void){
    const base=await flush();
    // Structural edits can follow a flush of this writer, but not an
    // unnoticed reorder or a change to another page in a second window.
    if(op.kind!=='edit'&&base.pageBook?.version!==current.pageBook?.version){
      const authored=page&&pageTarget(base,page.id).version-page.version;
      if(!authored||authored<1||base.pageBook?.version!==(current.pageBook?.version??0)+authored)
        throw Error('其他地方更新了笔记页面，请核对后再操作。');
    }
    if(expected){
      const now=pageTarget(base,expected.id);
      if(now.version!==expected.version||now.number!==expected.number||expected.id!==page?.id)
        throw Error('目标页已有修改，请重新选择。');
    }
    return commit(base,op,verify);
  }
  function display(id?:string){
    activate(id);
    options.showBody(id);
    open(undefined);
  }
  async function jump(id?:string,keyboard=false){
    if(switching.current)return;
    switching.current=true;
    lock(true);
    try{
      const latest=await flush();
      if(id)pageTarget(latest,id);
      display(id);
      if(keyboard)requestAnimationFrame(()=>document.querySelector<HTMLElement>('.qnp-tabs [aria-selected=true],.qnp-back,.qnp-single')?.focus());
    }catch(e){fail(e)}
    finally{switching.current=false;lock(false)}
  }
  async function changePage(action:'insert'|'delete'|'undo',id?:string){
    if(switching.current)return;
    switching.current=true;lock(true);
    try{
      if(action==='insert'){
        const entry={id:crypto.randomUUID(),title:'新页面',body:''};
        await apply({kind:'create',entries:[entry],after:page?.id});
        nameNext.current=entry.id;
        display(entry.id);
      }else if(id){
        const at=pages.findIndex(p=>p.id===id);
        await apply({kind:action==='delete'?'hide':'restore',id});
        if(action==='delete'){
          restoreId(id);
          if(page?.id===id)display((pages[at+1]??pages[at-1])?.id);
        }else{restoreId(undefined);display(id)}
        requestAnimationFrame(()=>document.querySelector<HTMLElement>('.qnp-tabs [aria-selected=true],.qnp-back,.qnp-single,.qnp-tools [aria-label="新建子页"]')?.focus());
      }
    }catch(e){fail(e)}
    finally{switching.current=false;lock(false)}
  }
  async function ask(question:string,submission:Pick<StudioSubmission,'agentConnectionId'|'agentAutomatic'|'onSaved'|'media'|'paste'|'channel'|'continuation'>){
    if(!page||switching.current)throw Error('请在要修改的页面继续。');
    const saved=await flush();
    const target=pageTarget(saved,page.id);
    if(submission.continuation){
      const prior=saved.studio?.turns.find(t=>t.id===submission.continuation?.turnId);
      if(prior?.page?.id!==target.id||prior.page.version!==target.version||prior.page.number!==target.number)
        throw Error('原提问的页面已有变化。请在当前页写下新要求。');
    }
    await submitStudio(saved,'note',question,undefined,undefined,{
      ...submission,page:target,channel:submission.channel==='travel'?undefined:submission.channel,
    });
  }
  const deleted=removed&&current.pageBook?.items.find(p=>p.hidden&&p.id===removed);
  return {enabled,note:current,page,index,pages,undo,remember,compose,writer,busy,commit,apply,flush,ask,popup,open,display,jump,fail,
    deleted,changePage,nameNext};
}
export type PageControls=ReturnType<typeof useNotePages>;
export const PageBookContext=createContext<PageControls|undefined>(undefined);
export const usePageBook=()=>useContext(PageBookContext);
