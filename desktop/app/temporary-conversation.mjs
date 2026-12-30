import {isDeepStrictEqual} from 'node:util';
import {workspaceSourceGuard} from './assistant-protocol.mjs';
import {studioWritingMemory} from './note-project-research.mjs';

// One open conversation per window. The transcript is never taken from IPC,
// a provider session, a persisted note, or a process-wide "last conversation".
export function temporaryConversations({readKnowledge,project,projects,discussion,connection,assist,available,
  load=()=>Promise.all([import('./workdeck-core.mjs'),import('./travel-studio.mjs')])}){
  const windows=new Map();
  function end(sender,id){
    const state=windows.get(sender);
    if(!state||state.id!==id)return false;
    windows.delete(sender);
    sender.off('destroyed',state.close);
    sender.off('render-process-gone',state.close);
    sender.off('did-start-navigation',state.navigate);
    state.note=undefined;
    state.controller.abort(Error('临时问答已结束。'));
    return true;
  }
  function open(sender,id){
    const close=()=>end(sender,id);
    const navigate=(event,_url,inPlace,main)=>{
      if((event.isMainFrame??main)&&!(event.isSameDocument??event.isInPlace??inPlace))close();
    };
    const state={id,close,navigate,controller:new AbortController()};
    windows.set(sender,state);
    sender.once('destroyed',close);
    sender.once('render-process-gone',close);
    sender.on('did-start-navigation',navigate);
    return state;
  }
  async function ask(sender,input,stop,askAgentPermission){
    stop.throwIfAborted();
    if(sender.isDestroyed()||typeof input.noteId!=='string')throw Error('临时问答已结束。');
    const state=windows.get(sender)??open(sender,input.noteId);
    if(state.id!==input.noteId||state.active)throw Error('请先结束上一次临时问答。');
    state.active=true;
    const signal=AbortSignal.any([stop,state.controller.signal]);
    let turn;
    try{
      const [domain,{composeStudio}]=await load();
      signal.throwIfAborted();
      const admitted=domain.admitTemporary(input,state.note);
      const {source}=input.temporary;
      if(state.note&&!isDeepStrictEqual(source,state.source))throw Error('请重新打开临时问答后切换参考范围。');
      const check=source&&workspaceSourceGuard({summary:'',records:[],
        notes:source.kind==='note'?[source]:[],projects:source.kind==='project'?[source]:[]},{signal,readKnowledge,project});
      const current=()=>{
        signal.throwIfAborted();
        const library=readKnowledge();
        if(!available()||sender.isDestroyed()||windows.get(sender)!==state||library.deletedNoteIds?.includes(state.id)||
          library.notes.some(n=>n.id===state.id))throw Error('临时问答已结束或已保存。');
        check?.();
        const owner=source?.kind==='project'?{project:source.id,sub:source.sub}:source?.kind==='note'?source.owner:undefined;
        if(owner){
          const parent=project(owner.project);
          if(!parent||!domain.projectEntry(parent,undefined,owner.sub).source)throw Error('参考项目或子项目已移除或不可用于问答。');
        }
        return true;
      };
      current();
      state.source=source;
      state.note=admitted.note;
      turn=admitted.turn;
      const agent=connection(domain.reusableAgentProfiles,input.agentConnectionId);
      const report=()=>source?.kind==='report'?domain.temporaryReportText(source,projects()):undefined;
      const projectMemory=source?.kind==='project'
        ? studioWritingMemory(await discussion(source.id,{query:input.question,sub:source.sub}),{project:source.id,sub:source.sub},state.id).text
        : source?.kind==='note'?domain.temporarySourceText(source,readKnowledge().notes.find(n=>n.id===source.id)):report();
      current();
      const result=await composeStudio(admitted.request,{connection:agent,signal,current,askAgentPermission,
        projectMemory,methodGuide:admitted.methodGuide,handoff:admitted.handoff,
        assist:(...args)=>{current();report();return assist(...args)}});
      current();
      report();
      turn.result=domain.temporaryReply(input,result);
      return turn.result;
    }catch(error){
      if(turn){
        if(signal.aborted)turn.stopped=true;
        else turn.error='未收到答复';
      }
      if(!state.note)end(sender,state.id);
      throw error;
    }finally{
      state.active=false;
    }
  }
  // The stop click can cross a completed IPC reply. Never include an
  // answer that the requesting window discarded in a later handoff.
  function stop(sender,requestId){
    const turn=windows.get(sender)?.note?.studio?.turns.at(-1);
    if(!turn||turn.id!==requestId)return;
    turn.stopped=true;
    delete turn.result;
  }
  return {ask,end,stop};
}
