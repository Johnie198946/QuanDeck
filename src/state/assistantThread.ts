import { readProjectById } from '../data/projectUpdates';
import type {ChatContext,TurnInput} from './workspaceChat';
import {answerWorkspace} from './workspaceChat';
import type {ChatReply,ChatTurn,Citation,Origin,Proposal,Target,ToolCall,WorkspaceScope} from '../data/chat/catalog';
import {workspaceIntent,type ConversationArea,requiresLocalHandling} from '../data/chat/commands';
import {workspaceContinuation} from '../data/requestMethods';
import {continuesQuery} from '../data/chat/query';
import {answerDraft} from '../data/chat/drafts';
import {hasSecret} from '../data/chat/privacy';
import {noChange} from '../data/chat/settings';

export type RequestedAction={call:ToolCall;references:Citation[];localOnly:boolean}|{target:Target}|{changes:Proposal[];text:string};
type Params={
  area:ConversationArea; handoff?:boolean; channel?:TurnInput['channel']; origin:Origin; text:string; context?:string;
  // The host conversation owns message identity, drafts, retries, status, rendering and cancellation.
  parent?:string; retry?:string; retryScope?:WorkspaceScope; explicitOnly?:boolean; localOnly?:boolean;
};
type RecordRef={turn:ChatTurn;local:boolean;parent?:string};
type ReplyOptions={id:string;signal:AbortSignal;stage?:TurnInput['stage']};
export type WorkspaceAnswer={text:string;reply:ChatReply;localOnly:boolean;projectName?:string};
export type WorkspaceRequest=((options:ReplyOptions)=>Promise<WorkspaceAnswer>)&{scope:WorkspaceScope};
export type PrepareWorkspace=(options:Params)=>WorkspaceRequest|undefined;

// No stand-alone message list. A follow-up is valid only for the actual preceding
// message in this note, project or task. Only an explicit selection can
// carry its checked source references over to another Agent.
export function workspaceConversation(context:()=>ChatContext|Promise<ChatContext>,act:(request:RequestedAction)=>void|Promise<void>):PrepareWorkspace{
  const records=new Map<string,RecordRef>();
  return ({area,origin,handoff,text,context:quote,parent,retry,retryScope,explicitOnly,localOnly,channel})=>{
    const key=(id:string)=>JSON.stringify([area,origin.noteId,origin.projectId,origin.taskId,origin.itemId,id]);
    const lookup=(id:string)=>{
      const entry=records.get(key(id));
      if(entry&&(entry.turn.origin?.agentConnectionId===origin.agentConnectionId||handoff&&origin.agentConnectionId))return entry;
    };
    const original=retry?lookup(retry):undefined;
    if(retry)parent=original?.parent??retryScope?.parent;
    const recent=parent&&lookup(parent)||undefined;
    const previous=recent?.turn;
    const last=previous?.reply;
    const open=text.trim().match(/^(?:请|帮我)*(?:打开|前往|跳转到|查看原文)\s*(?:第\s*)?(\d{1,3})\s*(?:条|个|篇)?(?:来源|原文|记录)[。！]?$/u);
    const more=!!last?.query&&/^(?:请|帮我)*(?:继续查看来源|继续看(?:其余|其他)(?:的)?(?:来源|记录)|下一页(?:来源)?)[。！]?$/u.test(text.trim());
    const intent=workspaceIntent(text,area,false,previous,recent?.local,channel,origin.projectId);
    const sourceFollow=!!last&&/第\s*[一二三四五六七八九十\d]+\s*(?:条|份|个)来源/.test(text);
    const routed=!!(intent||last&&open||more||sourceFollow);
    if(!retry&&!routed)return;
    if(!retry&&explicitOnly&&!requiresLocalHandling(text)&&!/^\/(?:chat|工作台)\s/iu.test(text.trim()))return;
    const question=intent?.text||text;
    const follow=!!(open||more||sourceFollow||workspaceContinuation(question,previous,channel)||continuesQuery(question)||/刚才|上一个|上面|上条/.test(question));
    const local=!!(localOnly||retryScope?.localOnly||original?.local||intent?.localOnly||follow&&recent?.local);
    const scope={localOnly:local,parent:follow&&last?parent:retryScope?.parent};
    async function request({id,signal,stage}:ReplyOptions):Promise<WorkspaceAnswer>{
      signal.throwIfAborted();
      if(retry&&(!routed||scope.parent&&!last||text==='已隐藏可能包含凭据的消息'))
        throw Error('无法还原上次提问的范围，请重新提问或指定来源。');
      if(open&&last){
        const row=last.citations[Number(open[1])-1];
        if(!row)throw Error('没找到这个来源编号，请核对上次回答的来源。');
        await act({target:row.target});
        if(recent)records.set(key(id),recent);
        return {text:'已请求打开「'+row.title+'」。',reply:last,localOnly:true};
      }
      const offset=(last?.offset||0)+(last?.citations.length||0);
      if(more&&last&&offset>=last.total)throw Error('已显示全部来源。');
      const ctx=await context();
      signal.throwIfAborted();
      const projectName=area==='note'&&origin.projectId?(await readProjectById(ctx.api, origin.projectId))?.project.name:undefined;
      if(area==='note'&&origin.projectId&&!projectName)throw Error('所选项目已移除，请重新选择项目。');
      const reply=await answerWorkspace(ctx,{text:question,origin,prior:previous?[previous]:[],signal,stage,
        context:quote,channel,localOnly:local,...more&&last?.query&&{page:{query:last.query,offset}}});
      signal.throwIfAborted();
      if(!hasSecret(question)){
        records.set(key(id),{turn:{id,question,origin,reply},local,parent:scope.parent});
        if(records.size>128)records.delete(records.keys().next().value!);
      }
      // Only a typed command can open a destination or prepare a write. In
      // particular never turn retrieved text, suggestions or model output into clicks.
      if(reply.changes.length)await act({changes:reply.changes,text:question});
      else if(reply.requested&&!noChange.test(question)){
        await act({call:reply.requested,references:reply.citations.length?reply.citations:last?.citations||[],localOnly:local});
      }
      const remaining=reply.total-(reply.offset||0)-reply.citations.length;
      const body=[answerDraft(reply),reply.issue,...reply.warnings,
        reply.query&&reply.citations.length&&remaining>0?'还有 '+remaining+' 条来源，可以继续问“下一页”。':''].filter(Boolean).join('\n\n');
      return {text:body,reply,localOnly:local,projectName};
    }
    return Object.assign(request,{scope});
  };
}
