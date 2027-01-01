import {createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {Proposal,Target,Tool,ToolCall} from '../../data/chat/catalog';
import {describeChange,settingsFor,settingsReply} from '../../data/chat/settings';
import {isSection} from '../../data/chat/catalog';
import type {WorkspaceTarget} from '../../data/workspaceQuestion';
import type {Snapshot} from '../../data/types';
import {desktopHost} from '../../integration/desktop';
import {workspaceConversation,type PrepareWorkspace,type RequestedAction} from '../../state/assistantThread';
import {commitSettings,proposalGroup,readSettings} from '../../state/chatSettings';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import type {ActionRequest} from './ChatAction';
import {deferredDialog} from '../layout/PageRenderBoundary';

const ChatAction = deferredDialog('操作窗口', () => import('./ChatAction').then(m => m.ChatAction));
const destinations:Tool[]=['home','notes','experiences','projects','inbox','ideas','monitor','search','schedule','tasks','board','gantt','outcomes','reports','recap'];

type Props={projects:Snapshot[];children:ReactNode;openSource:(target:WorkspaceTarget)=>void;navigate:(call:ToolCall)=>void};
const Workspace=createContext<PrepareWorkspace>(()=>undefined);
export const useWorkspaceRequest=()=>useContext(Workspace);

// Requests share the workbench's business commands. The host keeps its original
// composer, message rendering, persistence, scrolling and cancellation controls.
export function WorkspaceAssistantProvider({projects,children,openSource,navigate}:Props){
  const {api,snap,refreshProjects,toast}=useWorkdeck();
  const ctx={api,snap,host:desktopHost()};
  const [action,setAction]=useState<(ActionRequest&{localOnly:boolean})>();
  const [reviews,review]=useState<Proposal[][]>([]);
  const [issue,report]=useState(''),[busy,saving]=useState(false);
  const lock=useRef(false);
  const close=()=>setAction(undefined);
  function go(target:Target){
    close();
    if(target.page==='settings')return run({tool:target.section});
    if(target.page==='tool')return run(target);
    openSource(target);
  }
  function run(call:ToolCall,localOnly=true,references:ActionRequest['references']=[]){
    if(destinations.includes(call.tool))return navigate(call);
    if(call.tool==='taskDetail'&&call.projectId&&call.taskId&&projects.some(s=>s.project.id===call.projectId&&s.tasks[call.taskId!])){
      openSource({page:'projects',id:call.projectId,taskId:call.taskId,itemId:call.itemId});return;
    }
    if(call.tool==='viewNote'&&call.noteId)return openSource({page:'notes',id:call.noteId});
    if(['materials','outcome','planning','discussion'].includes(call.tool)&&call.projectId&&projects.some(s=>s.project.id===call.projectId)){
      navigate(call);return;
    }
    setAction({call,id:crypto.randomUUID(),references,localOnly:localOnly||!ctx.host?.askWorkspaceChat});
  }
  function dispatch(request:RequestedAction){
    if('target' in request)return go(request.target);
    if('call' in request)return run(request.call,request.localOnly,request.references);
    const groups=new Map<string,Proposal[]>();
    for(const change of request.changes){
      const key=proposalGroup(change);
      groups.set(key,[...groups.get(key)||[],change]);
    }
    review(queue=>queue.concat([...groups.values()]));
  }
  const current=useRef({ctx,dispatch});
  current.current={ctx,dispatch};
  const prepare=useMemo(()=>workspaceConversation(()=>({...current.current.ctx,host:desktopHost()}),request=>current.current.dispatch(request)),[]);
  // A separate run window may request an existing destination. Re-read the
  // settings here before confirmation, never accept a pre-approved mutation.
  useEffect(()=>ctx.host?.onWorkspaceDestination?.(target=>{
    if(!('tool' in target))return current.current.dispatch({target});
    const {tool,text}=target;
    const sections=isSection(tool)&&text?settingsFor(text):[];
    if(!text||!sections.length)return current.current.dispatch({call:target,references:[],localOnly:true});
    void readSettings(current.current.ctx,sections).then(view=>{
      const changes=settingsReply(text,sections,view).changes;
      if(changes.length)current.current.dispatch({changes,text});
      else current.current.dispatch({call:{tool},references:[],localOnly:true});
    }).catch(()=>toast('无法核对设置，请稍后再试。','error'));
  }),[ctx.host,toast]);
  const changes=reviews[0];
  function dismiss(){
    if(lock.current)return;
    review(queue=>queue.slice(1));report('');
  }
  async function confirm(){
    if(lock.current||!changes)return;
    lock.current=true;saving(true);
    try{
      await commitSettings(ctx,changes);
      if(changes.some(c=>c.key==='defaultAgent'))await refreshProjects().catch(()=>{});
      toast('设置已保存');
      review(queue=>queue.slice(1));report('');
    }catch(e){report(e instanceof Error?e.message:'设置未能保存。')}
    finally{lock.current=false;saving(false)}
  }
  return <Workspace.Provider value={prepare}>
    {children}
    {changes&&<ConfirmDialog title="确认修改设置？" text={changes.map(c=>describeChange(c)).join('，')}
      confirmLabel="确认修改" busy={busy} error={issue} onClose={dismiss} onConfirm={()=>void confirm()}/>}
    {action&&<ChatAction key={action.id} request={action} projects={projects} close={close} localOnly={action.localOnly}
      navigate={call=>{close();navigate(call)}} go={go} saved={result=>{close();toast(result.label)}}
      change={call=>setAction({...action,call,id:crypto.randomUUID()})}/>}
  </Workspace.Provider>;
}
