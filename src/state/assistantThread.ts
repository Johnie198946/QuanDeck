import {answerWorkspace,type ChatContext,type TurnInput} from './workspaceChat';
import {clean,hasSecret} from '../data/chat/privacy';
import type {ChatTurn,Citation,Origin,Proposal} from '../data/chat/catalog';
import {commitSettings,proposalGroup} from './chatSettings';

type Follow={turn:ChatTurn;rows:Citation[]};
type Request={through:number;selected?:string;rows?:Citation[];page?:TurnInput['page'];localOnly?:boolean;context?:string;channel?:TurnInput['channel']};
export type InlineTurn=ChatTurn&{after?:string};
type State={turns:InlineTurn[];follow?:Follow;stage:string;busy:boolean};
export const issue=(e:unknown)=>e instanceof Error?clean(e.message):'未能完成，请重试。';

// One transient conversation per native thread. Cross-project evidence must never be
// written into an unrelated note, a task execution prompt, or another project's history.
export function assistantThread(){
  const listeners=new Set<()=>void>();
  const requests=new Map<string,Request>(),applying=new Set<string>();
  let value:State={turns:[],stage:'',busy:false};
  let pending:AbortController|undefined;
  function set(patch:Partial<State>){
    value={...value,...patch};
    listeners.forEach(fn=>fn());
  }
  function update(id:string,patch:(t:ChatTurn)=>Partial<ChatTurn>){
    set({turns:value.turns.map(t=>t.id===id?{...t,...patch(t)}:t)});
  }
  function push(turn:InlineTurn){set({turns:[...value.turns,turn]})}
  function clear(){
    if(pending||applying.size)return;
    requests.clear();
    set({turns:[],follow:undefined,stage:''});
  }
  async function send(ctx:ChatContext,text:string,opts:{after?:string;origin?:Origin;retry?:InlineTurn;page?:Request['page'];localOnly?:boolean;context?:string;channel?:TurnInput['channel']}){
    const raw=text.trim();
    if(!raw||pending)return;
    const id=crypto.randomUUID(),controller=new AbortController();
    const follow=!opts.retry&&!opts.page?value.follow:undefined;
    const scope=opts.retry&&requests.get(opts.retry.id)||{
      through:value.turns.length,selected:follow?.turn.id,rows:follow?.rows,page:opts.page,context:opts.context,channel:opts.channel,
      localOnly:opts.localOnly||!!(follow&&requests.get(follow.turn.id)?.localOnly),
    };
    const earlier=value.turns.slice(0,scope.through).filter(t=>t.after===(opts.retry?opts.retry.after:opts.after)||t.id===scope.selected);
    const previous=earlier.find(t=>t.id===scope.selected);
    const prior=previous?[...earlier.filter(t=>t.id!==previous.id),previous]:earlier;
    requests.set(id,scope);
    const question=hasSecret(raw)?'已隐藏可能包含凭据的消息':raw;
    pending=controller;
    set({busy:true,stage:'读取本机记录',follow:undefined});
    push({id,question,origin:opts.origin,after:opts.after});
    try{
      const reply=await answerWorkspace(ctx,{text:raw,prior,origin:opts.origin,signal:controller.signal,
        stage:stage=>{if(!controller.signal.aborted)set({stage})},localOnly:scope.localOnly,focus:scope.rows,page:scope.page,
        context:scope.context,channel:scope.channel});
      controller.signal.throwIfAborted();
      update(id,()=>({reply}));
    }catch(e){
      update(id,()=>controller.signal.aborted?{stopped:true}:{error:issue(e)});
    }finally{
      if(pending===controller){pending=undefined;set({busy:false,stage:''})}
    }
  }
  async function review(ctx:ChatContext,turn:ChatTurn,changes:Proposal[],apply:boolean,refresh:()=>Promise<unknown>){
    const key=proposalGroup(changes[0]),token=turn.id+key;
    if(applying.has(token))return;
    applying.add(token);
    function state(message:string){update(turn.id,t=>({review:{...t.review,[key]:message}}))}
    try{
      if(!apply)return state('已取消');
      await commitSettings(ctx,changes);
      state('已保存');
      if(key==='defaultAgent')await refresh().catch(()=>{});
    }catch(e){state(issue(e))}finally{applying.delete(token)}
  }
  return {get:()=>value,subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}},
    local:(id?:string)=>!!(id&&requests.get(id)?.localOnly),select:(follow?:Follow)=>set({follow}),
    stop:()=>pending?.abort(),send,clear,push,update,review};
}
export type AssistantThread=ReturnType<typeof assistantThread>;
