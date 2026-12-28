import type {KnowledgeNote} from './knowledgeNotes';
import type {WorkdeckDataSource} from './repository';
import {readKnowledge} from './knowledgeStore';
import {readDiscovery} from './discoveryStore';
import {editStudio,linkStudioProject,studioJob,type Membership,type StudioSubmission} from './studioStore';
import {checkTripDates,keepPersonal,projectTopic,proposeProject,travelSubject,tripPaths,type ProjectMatch,type ProjectProposal} from './projections/studioProjects';
import {writingDirectory} from './projections/workWriting';
import type {Snapshot} from './types';
import {noteConnections,type ConnectionEdit} from './projections/noteConnections';
import {hasSecret} from './chat/privacy';
import {scopeKey} from './workNote';
import {tripBrief} from './tripBrief';
import {titleRoot} from './tripProject';
import {analysisNoteId} from './projectAnalysisIdentity';

type Source=Pick<WorkdeckDataSource,'listProjects'|'createProject'>;
const stale='候选或笔记已变化，请重新查找后选择。';

export function pendingProject(note:KnowledgeNote){
  const s=note.studio,turn=s?.turns.at(-1);
  if(!s||s.work||s.fromExisting||note.specProjectId||!turn?.result||turn.stopped||turn.error||
    turn.dismissed||turn.projectDecision||!turn.projectProposal)return;
  return turn.projectProposal;
}

async function directory(api:Source,travel=false){
  const [projects,library]=await Promise.all([api.listProjects(),readKnowledge()]);
  const deleted=new Set(library.deletedNoteIds);
  const visible=travel&&deleted.size?projects.filter(p=>!deleted.has(analysisNoteId(p.project.id))):projects;
  return {projects:visible,all:projects,notes:library.notes.filter(n=>!deleted.has(n.id))};
}

// A request to resume an existing conversation is navigation, not a new turn.
// Never attach a new conversation to a project with a plan owned elsewhere.
export async function previousTrips(api:Source,question:string){
  const trip=travelSubject(question);
  if(!trip||keepPersonal(question))return [];
  const {projects,notes}=await directory(api,true);
  const matched=tripPaths(trip,projects,notes).filter(m=>m.resume);
  for(const note of notes){
    const s=note.studio;
    if(note.archivedAt||s?.kind!=='travel'||s.work?.owner||note.specProjectId||s.fromExisting||
      s.turns.at(-1)?.projectDecision==='resumed'||hasSecret(note.title))continue;
    const summary=tripBrief(s,note.projectTripPlan);
    if(titleRoot(summary.destination)!==titleRoot(trip.destination))continue;
    matched.push({scope:{project:''},path:note.title||summary.destination,resume:note.id,checkDates:checkTripDates(trip,summary),
      stamp:JSON.stringify([note.id,note.revision,note.updatedAt]),date:summary.when||note.updatedAt.slice(0,10)});
  }
  return matched;
}

export function suggestProject(api:Source):NonNullable<StudioSubmission['suggestProject']>{
  return async(note,turn,result,lookup)=>{
    const s=note.studio;
    const q=turn.question.trim();
    if(!s||s.work||s.fromExisting||note.archivedAt||note.specProjectId||turn.workspace||turn.direct||turn.media||turn.work||
       turn.reference||turn.operation||keepPersonal(q))return;
    const explicit=/关联|归入|绑定|建项目|立项/.test(q);
    const prior=turn.interpret?.clarification?.question;
    if(!explicit&&(s.turns.some(t=>t.projectDecision==='dismissed')||
       !prior&&s.turns.some(t=>t.projectProposal&&t.id!==turn.id)&&!lookup))return;
    if(lookup&&(typeof lookup!=='string'||lookup.length<2||lookup.length>80||!q.includes(lookup)))return;
    const travel=s.kind==='travel'||result.mode==='ideas'&&result.shape.places.length>0;
    const trip=travel?travelSubject(q):undefined;
    const discussed=s.turns.some(t=>t.id!==turn.id&&t.result&&!t.stopped&&!t.error);
    if(travel&&(!trip||!explicit&&(keepPersonal(s.seed)||discussed&&!prior)))return;
    // Do not search ordinary questions or infer commands from an Agent answer.
    const query=prior&&!explicit&&!keepPersonal(prior)?prior+' '+q:q;
    if(!trip&&!lookup&&(!projectTopic(query)||/^(?:请问|什么是|解释|怎么写|如何写)|(?:怎么写|什么意思|是什么)[?？。]*$/u.test(query)))return;
    try{
      const {projects,notes}=await directory(api,travel);
      return proposeProject(query,projects,notes,note.id,trip,lookup);
    }catch{
      return {query,matches:[],total:0,trip,lookup,unavailable:true};
    }
  };
}

function sameTurn(note:KnowledgeNote,preview:KnowledgeNote){
  const last=preview.studio?.turns.at(-1);
  if(!last||studioJob(note.id)||note.id!==preview.id||note.revision!==preview.revision||
    note.studio?.turns.at(-1)?.id!==last.id||!pendingProject(note)||
    JSON.stringify(pendingProject(note))!==JSON.stringify(pendingProject(preview)))throw Error(stale);
}
export async function closeProposal(note:KnowledgeNote,decision:'dismissed'|'resumed'){
  return editStudio(note.id,(current,s)=>{
    sameTurn(current,note);
    const turn=s.turns.at(-1)!;
    turn.projectDecision=decision;
    delete turn.projectProposal;
  },true);
}
export async function refreshProposal(api:Source,note:KnowledgeNote){
  const prompt=pendingProject(note);
  if(!prompt)throw Error(stale);
  const {projects,notes}=await directory(api,!!prompt.trip);
  const updated=proposeProject(prompt.query,projects,notes,note.id,prompt.trip,prompt.lookup)||
    {query:prompt.query,matches:[],total:0,trip:prompt.trip,lookup:prompt.lookup};
  return editStudio(note.id,(current,s)=>{
    sameTurn(current,note);
    s.turns.at(-1)!.projectProposal=updated;
  },true);
}

export function sameMatch(a:ProjectMatch,b:ProjectMatch){
  return a.stamp===b.stamp&&a.task===b.task&&a.resume===b.resume&&a.date===b.date&&a.checkDates===b.checkDates&&
    a.path===b.path&&scopeKey(a.scope)===scopeKey(b.scope);
}
async function live(api:Source,note:KnowledgeNote,prompt:ProjectProposal){
  const {projects,notes,all}=await directory(api,!!prompt.trip);
  const current=notes.find(n=>n.id===note.id)??readDiscovery(note.id);
  if(!current||current.archivedAt||!pendingProject(current))throw Error(stale);
  sameTurn(current,note);
  const found=proposeProject(prompt.query,projects,notes,note.id,prompt.trip,prompt.lookup);
  return {projects:all,notes,found};
}

export function projectTaskLink(selected:ProjectMatch,note:KnowledgeNote,projects:Snapshot[],notes:KnowledgeNote[]):ConnectionEdit|undefined{
  if(!selected.task)return;
  const choices=noteConnections(note,projects,notes);
  const target=choices.find(c=>c.link.kind==='task'&&c.link.project===selected.scope.project&&c.link.task===selected.task);
  if(!target||target.intrinsic)throw Error(stale);
  const before=note.relatedWork??[];
  return {before,after:[...before,target.link],choices,projects};
}

export function checkReferences(membership:Membership,projects:Snapshot[],notes:KnowledgeNote[],skip?:string){
  const materials=writingDirectory(projects,notes,skip).projects.flatMap(p=>p.materials);
  if(!membership.refs.length||membership.refs.length>6||membership.refs.some(ref=>!materials.some(
    m=>ref.key===m.key&&ref.project===m.project&&ref.title===m.title&&ref.label===m.label&&ref.stamp===m.stamp&&ref.text===m.text)))
    throw Error('参考资料已有变化，请重新选择摘录。');
}

export class ProjectAwaitingLink extends Error {
  constructor(readonly projectName:string){
    super('项目已经创建，笔记尚未关联。请核对最新内容后继续关联。');
  }
}

// A model response never supplies an id. Re-resolve the actual selection against
// current storage. A creation retry always uses the original turn's identity.
export async function confirmProposal(api:Source,note:KnowledgeNote,choice:
  {kind:'create';name:string}|{kind:'reference';membership:Membership;index:number}|{kind:'select';index:number}){
  const prompt=pendingProject(note),turn=note.studio?.turns.at(-1);
  if(!prompt||prompt.unavailable||!turn)throw Error(stale);
  const {projects,notes,found}=await live(api,note,prompt);
  let membership:Membership,links:ConnectionEdit|undefined,created:string|undefined;
  if(choice.kind==='create'){
    const name=choice.name.trim();
    if(!name||name.length>80||hasSecret(name))throw Error('请核对新项目名称。');
    const template=note.studio?.kind==='travel'?'travel':turn.channel??'notebook';
    const id='project-'+turn.id;
    const earlier=projects.find(p=>p.project.id===id)?.project;
    if(earlier&&(earlier.deletedAt||earlier.name!==name))throw Error('新项目已改名或归档，请重新核对归属。');
    if(projects.some(p=>p.project.id!==id&&!p.project.deletedAt&&p.project.name.trim()===name))throw Error('已有同名项目，请重新查找或修改名称。');
    const saved=await api.createProject({name,requestId:turn.id,outcomeNoteTemplate:template});
    if(!saved.ok||!saved.projectId)throw Error(saved.message||'项目未创建。');
    created=name;
    membership={owner:{project:saved.projectId},refs:[]};
  }else{
    const selected=prompt.matches[choice.index];
    if(!selected||!found?.matches.some(x=>sameMatch(x,selected)))throw Error(stale);
    if(choice.kind==='reference'){
      if(choice.membership.owner||!choice.membership.refs.length)throw Error('请选择要引用的摘录，归属仍为个人笔记。');
      checkReferences(choice.membership,projects,notes,note.id);
      membership=choice.membership;
    }else if(selected.resume){
      await closeProposal(note,'resumed');
      return {open:selected.resume,guide:selected.legacy?selected.scope.project:undefined};
    }else{
      membership={owner:selected.scope,refs:[]};
      links=projectTaskLink(selected,note,projects,notes);
    }
  }
  try{
    const saved=await linkStudioProject(note,membership,note.studio,links,turn);
    return {saved};
  }catch(error){
    if(created)throw new ProjectAwaitingLink(created);
    throw error;
  }
}
