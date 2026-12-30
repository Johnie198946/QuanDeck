import {desktopHost} from '../integration/desktop';
import {beginPreview,readDiscovery,replacePreview,saveDiscovery,visitDiscovery} from './discoveryStore';
import {readKnowledge} from './knowledgeStore';
import {linkStudioProject} from './studioStore';
import {admitTemporary,temporaryOwner,temporaryReply,temporarySourceText,type TemporaryOptions} from './temporaryConversation';
import {scopeKey,type WorkScope} from './workNote';
import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioRequest} from './travelStudio';
import {requireWorkScope} from './projections/workWriting';
import {temporaryReportText} from './projections/temporaryReport';
import {clean} from './chat/privacy';
import type {Snapshot} from './types';

// No normal draft, task command, sent-prompt cache or knowledge write until
// keep(). The same preview compare and membership command handle promotion.
export function temporarySession(changed:(note:KnowledgeNote)=>void){
  const id=crypto.randomUUID();
  let release:(()=>void)|undefined;
  let pending:{id:string;stopping?:boolean}|undefined;
  let source:TemporaryOptions['source'];
  let ended=false,saving=false;
  let committed:{owner?:WorkScope}|undefined;
  function end(){
    if(ended)return;
    ended=true;
    if(pending)void desktopHost()?.stopAssistant?.(pending.id).catch(()=>{});
    if(release)void desktopHost()?.endTemporary?.(id).catch(()=>{});
    release?.();
    release=undefined;
  }
  function stop(){
    if(!pending||pending.stopping)return;
    pending.stopping=true;
    void desktopHost()?.stopAssistant?.(pending.id).catch(()=>{});
  }
  function send(text:string,options:TemporaryOptions,agentConnectionId?:string){
    if(ended||saving||committed||pending)throw Error('请等待当前操作结束。');
    const input:StudioRequest={mode:'note',revision:1,question:text.trim(),noteId:id,requestId:crypto.randomUUID(),
      temporary:options,agentConnectionId};
    const prior=readDiscovery(id);
    if(prior&&JSON.stringify(options.source)!==JSON.stringify(source))throw Error('参考范围已变化，请重新打开。');
    const {note,turn}=admitTemporary(input,prior);
    if(!prior){
      source=options.source;
      // Recheck the reference inside every optimistic retry. A second
      // window may revoke the source after the picker has been opened.
      beginPreview(note,library=>{
        if(!saving||ended)throw Error('请在临时问答中确认保存。');
        if(source?.kind==='note'){
          const ref=source;
          temporarySourceText(ref,library.notes.find(n=>n.id===ref.id&&!library.deletedNoteIds?.includes(n.id)));
        }
      });
      release=visitDiscovery(id,()=>{});
    }else if(!replacePreview(note))throw Error('临时问答已结束。');
    pending={id:turn.id};
    changed(note);
    return answer(input,note);
  }
  async function answer(input:StudioRequest,note:KnowledgeNote){
    const host=desktopHost();
    const studio=note.studio!;
    const turn={...studio.turns.at(-1)!};
    try{
      if(!host?.composeStudio||!host.endTemporary)throw Error('请在更新后的桌面端连接 Agent。');
      const reply=await host.composeStudio(input);
      if(!('shape' in reply))throw Error('本次只接收答复，请重新提问。');
      if(!ended&&!pending?.stopping)turn.result=temporaryReply(input,reply);
    }catch(error){
      if(!ended&&!pending?.stopping)turn.error=(error instanceof Error&&clean(error.message).slice(0,240))||'没有收到答复，请重试。';
    }finally{
      if(pending?.stopping){turn.stopped=true;turn.memoryOmitted=true}
      pending=undefined;
      if(!ended){
        const next={...note,updatedAt:new Date().toISOString(),studio:{...studio,turns:[...studio.turns.slice(0,-1),turn]}};
        if(studio.turns.slice(0,-1).every(t=>t.stopped)){
          // A stopped first turn remains visible as stopped, never as
          // the brief of a subsequent project or the saved note title.
          next.body=next.studio.seed=turn.stopped?'':turn.question;
          next.title=next.body.split('\n')[0].slice(0,36)||'临时问答';
        }
        if(replacePreview(next))changed(next);
      }
    }
  }
  async function keep(owner:WorkScope|undefined,projects:()=>Promise<Snapshot[]>){
    const note=readDiscovery(id);
    if(ended||!note?.studio?.turns.length||pending||saving)throw Error('请等待本轮问答结束。');
    const required=temporaryOwner(source);
    if(committed&&scopeKey(committed.owner)!==scopeKey(owner))throw Error('已提交保存，只能核对原目标。');
    if(required&&scopeKey(required)!==scopeKey(owner))throw Error('参考了项目资料，只能保存到原项目。');
    if(source?.kind==='report'&&!required&&owner)throw Error('跨项目汇报仅可保存为个人笔记。');
    saving=true;
    try{
      if(!committed){
        if(owner||source?.kind==='report'){
          const list=await projects();
          if(owner)requireWorkScope(list,owner);
          if(source?.kind==='report')temporaryReportText(source,list);
          if(source?.kind==='project'&&list.find(s=>s.project.id===source?.id)?.version!==source.version)
            throw Error('参考项目已更新，请重新核对。');
        }
        if(ended||readDiscovery(id)!==note)throw Error('临时问答已变化，请重新核对。');
        if(owner)await linkStudioProject(note,{owner,refs:[]});
        else await saveDiscovery(id);
        committed={owner};
      }
      // A failed read after a successful compare is retryable without another write.
      const stored=(await readKnowledge()).notes.find(n=>n.id===id&&!n.archivedAt);
      const saved=stored?.studio;
      if(!stored||!saved||scopeKey(saved.work?.owner)!==scopeKey(owner)||
        !note.studio.turns.every((t,i)=>{
          const row=saved.turns[i];
          return row?.id===t.id&&row.question===t.question&&row.result?.shape.answer===t.result?.shape.answer&&
            row.stopped===t.stopped&&row.error===t.error&&row.memoryScope===scopeKey(owner);
        }))throw Error('尚未核对到完整记录，请重试核对。');
      end();
      return stored;
    }finally{saving=false}
  }
  return {id,send,stop,end,keep,get committed(){return committed}};
}
