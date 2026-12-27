import {businessTasks,visibleSubprojects} from '../businessTasks';
import {namedRows,projectSubject} from '../chat/query';
import {hasSecret,isLocalOnly} from '../chat/privacy';
import {hashText} from '../contentHash';
import type {KnowledgeNote} from '../knowledgeNotes';
import {analysisNoteId} from '../projectAnalysisIdentity';
import {isDiscarded} from '../taskClosure';
import {suggestBrief,tripBrief,type TripBrief} from '../tripBrief';
import {compatibleTrips,titleRoot,tripProjectName} from '../tripProject';
import type {Snapshot} from '../types';
import {scopeKey,type WorkScope} from '../workNote';
import {visibleWork} from './visibleWork';

// A suggestion has no write authority. Only identities and the displayed path
// are persisted. A reply such as "第二个" must never use a newly sorted list.
export type ProjectMatch={
  scope:WorkScope;path:string;task?:string;stamp:string;
  resume?:string;date?:string;legacy?:boolean;checkDates?:boolean;
};
export type ProjectProposal={
  query:string;matches:ProjectMatch[];total:number;name?:string;
  trip?:TripBrief;unavailable?:boolean;lookup?:string;
};
const optOut=/(?:不(?:要|用|必|想|需要|准)?|别|无需|禁止|暂缓).{0,8}(?:建项|建个?项目|创建|新建|立项|关联|绑定|归入|归属|存入|挂到|挂靠)|(?:只|先|随便|简单).{0,5}(?:聊聊|聊一下|随便聊|讨论一下|问问|问一下)|仅供参考|仅作参考|只(?:做|作|要|需)?参考/u;
const fresh=/(?:重新开始|另开|另建|另一次|新的一?趟|新一趟|新的旅行|新建.{0,8}项目)/u;
const resume=/^(?:请|帮我|我想|我要|想|要|先|再)*(?:继续|打开|回到|接着做|接着聊|接着规划|接着)(?:一下)?(?:之前|原来|原先|前面|上次|上回|去[年过]|上个|那次)?的?/u;
export const continuingTrip=(text:string)=>resume.test(text.trim())&&/(?:旅行计划|行程|旅行攻略|旅游计划|旅行|之旅)[吧。！! ]*$/u.test(text.trim())&&!/[，,；;\n]/.test(text);
export const keepPersonal=(text:string)=>optOut.test(text)||isLocalOnly(text)||hasSecret(text);
export const projectTopic=(text:string)=>/项目|子项目|任务|研究|汇报|安排|旅行|调研|报告|进展|跟进|交付|立项|推进|发布|上次|之前|接着|继续|梳理|下周|有点乱|没头绪|从哪开始|整理一下|分工|截止|工作计划|整理成|归入|关联|绑定|合并/u.test(text);
export const wantsProject=(text:string)=>/(?:我想|我要|打算|我们|帮我|开始|计划|准备|长期|持续|新建|创建|立项|推进|做个|做一|写一|跟进|梳理|整理|安排|负责|继续|接着|归入|关联|绑定|想去|打算去|拆成|拆分)/u.test(text);
const validName=(name:string)=>name.trim().length>=2&&!hasSecret(name);
export const needsGuidance=(text:string)=>!keepPersonal(text)&&projectTopic(text)&&(wantsProject(text)||/有点乱|没头绪|从哪开始|不知从何/.test(text));
function matches<T>(rows:T[],label:(row:T)=>string,text:string){
  return namedRows(rows,row=>{
    const name=label(row).trim();
    if(!name||hasSecret(name))return '';
    // "art" must not match a fragment of "start".
    if(/^[a-z0-9]|[a-z0-9]$/i.test(name)){
      const normalized=text.normalize('NFKC').toLowerCase(),key=name.normalize('NFKC').toLowerCase();
      const index=normalized.indexOf(key);
      if(index<0||/^[a-z0-9]/i.test(key)&&/[a-z0-9]/i.test(normalized[index-1]||'')||
        /[a-z0-9]$/i.test(key)&&/[a-z0-9]/i.test(normalized[index+key.length]||''))return '';
    }
    return name;
  },text);
}
function candidate(s:Snapshot,sub?:{id:string;name:string},task?:{id:string;title:string}):ProjectMatch{
  const scope={project:s.project.id,sub:sub?.id};
  const path=[s.project.name,sub?.name,task?.title].filter(Boolean).join(' / ');
  const state=task&&s.collaboration?.tasks[task.id];
  const stamp=hashText(JSON.stringify([scopeKey(scope),path,task?.id,state?.version,state?.status,task&&s.tasks[task.id]?.completion]));
  return {scope,path,task:task?.id,stamp};
}

// Direction matters. A named parent narrows descendants, but a named task
// or subproject on its own may identify several parents. Keep every match.
export function projectPaths(text:string,projects:Snapshot[],lookup?:string):ProjectMatch[]{
  if(!text.trim()||keepPersonal(text))return [];
  const active=projects.filter(s=>s.project.id&&!s.project.deletedAt&&!hasSecret(s.project.name));
  const query=text.replace(/(?:不要|不用|别|不是|排除|无需|不参考)[^，,。;；!\n]{0,80}/gu,' ');
  const term=lookup?.normalize('NFKC').trim().toLowerCase().replace(/^(.{2,}?)(?:子项目|项目|任务)$/u,'$1');
  // A literal lookup can find a longer title. Never expand a generic label
  // into an unscoped directory or return material from the matched records.
  const targeted=!!term&&term.length>=2&&query.toLowerCase().normalize('NFKC').includes(term)&&
    !/^(?:项目|任务|子项目|进展|工作|报告|研究|整理|汇报|旅行)$/.test(term);
  if(lookup&&!targeted)return [];
  const contains=(value:string)=>!!term&&value.normalize('NFKC').toLowerCase().includes(term);
  // Stop expanding a lookup once an ancestor already explains it. A task
  // titled “北岸的发布 · 执行” must not supersede an exact request for “北岸”.
  const lookupRows=<T>(items:T[],name:(row:T)=>string,matchedParent=false)=>{
    const exact=matches(items,name,query);
    return exact.length||!targeted||matchedParent?exact:items.filter(v=>!hasSecret(name(v))&&contains(name(v)));
  };
  const roots=lookupRows(active,s=>s.project.name);
  const namedRoot=roots.some(s=>contains(s.project.name));
  if(!roots.length&&projectSubject(query)&&!query.includes('子项目'))return [];
  const rows=(roots.length?roots:active).map(visibleWork).map(s=>{
    const tasks=businessTasks(s).filter(t=>{
      const state=s.collaboration?.tasks[t.id];
      return !isDiscarded(t.manualClosure)&&!state?.archived&&(state?.status!=='cancelled'||t.manualClosure);
    });
    const groups=visibleSubprojects(s,tasks).filter(g=>!hasSecret(g.name));
    return {s,tasks,groups};
  });
  const groups=lookupRows(rows.flatMap(row=>row.groups.map(g=>({row,g}))),v=>v.g.name,namedRoot);
  const namedParent=namedRoot||groups.some(({g})=>contains(g.name));
  const tasks=lookupRows(rows.flatMap(row=>row.tasks.flatMap(t=>{
    const g=row.groups.find(v=>v.id===t.subprojectId);
    if(t.subprojectId&&!g||groups.length&&!groups.some(v=>v.row===row&&v.g===g))return [];
    return [{row,g,t}];
  })),v=>v.t.title,namedParent);
  const paths=tasks.length?tasks.map(({row,g,t})=>candidate(row.s,g,t)):
    groups.length?groups.map(({row,g})=>candidate(row.s,g)):roots.map(s=>candidate(s));
  return lookup?paths.filter(p=>contains(p.path)):paths;
}

export function uniqueScope(paths:ProjectMatch[]){
  if(paths.length&&paths.every(p=>scopeKey(p.scope)===scopeKey(paths[0].scope)))return paths[0].scope;
}

export function travelSubject(text:string){
  const value=text.trim().replace(resume,'').replace(/^(?:做|聊|规划|那趟|那个|这次|这趟|我们|我的|的)+/u,'');
  const trip=suggestBrief(value);
  const place=trip.destination;
  if(!place||!validName(place)||/还没|待定|不确定|一起找|未定|哪里|什么|^(?:我的|一份|一趟|生成|计划|帮我|推荐|几个|这次|怎么|这个|有没有|哪儿|想去)$|^(?:看|吃|逛|做|找|订|查|规划|排一|排个|帮我|推荐|选择|挑选|先别)/.test(place))return;
  return trip;
}

export function checkTripDates(trip:TripBrief,prior:Pick<TripBrief,'start'|'days'|'when'>){
  if(trip.start&&trip.start!==prior.start||trip.days&&trip.days!==prior.days)return true;
  const holiday=!trip.start&&trip.when.split(' · ')[0];
  return !!holiday&&!/^\d+ 天$/.test(holiday)&&!prior.when.includes(holiday);
}

// A conversation with its own itinerary is an "open", not a place to attach
// another trip. Show separate journeys from a project as separate choices.
export function tripPaths(trip:TripBrief,projects:Snapshot[],notes:KnowledgeNote[],skip?:string){
  const eligible=compatibleTrips(trip,projects,notes);
  const place=titleRoot(trip.destination);
  const paths:ProjectMatch[]=[];
  for(const s of projects){
    const p=s.project;
    if(!p.id||p.deletedAt||hasSecret(p.name))continue;
    const legacy=notes.find(n=>n.id===analysisNoteId(p.id));
    if(legacy?.archivedAt)continue;
    const named=titleRoot(p.name)===place||!!legacy?.projectTripPlan&&titleRoot(legacy.projectTripPlan.title)===place;
    const linked=notes.filter(n=>n.id!==skip&&!n.archivedAt&&n.studio?.kind==='travel'&&n.studio.work?.owner?.project===p.id);
    const before=paths.length;
    if(legacy?.projectTripPlan&&named){
      const original=legacy.projectTripPlan,start=original.schedule?.startDate,days=original.days.length;
      const base=candidate(s);
      paths.push({...base,resume:legacy.id,legacy:true,date:[start,days&&days+' 天'].filter(Boolean).join(' · '),
        checkDates:checkTripDates(trip,{start,days,when:start||''}),
        stamp:hashText(JSON.stringify([base.stamp,legacy.id,original.revision,original.title,start,days]))});
    }
    for(const note of linked){
      const studio=note.studio!,prior=tripBrief(studio,note.projectTripPlan);
      if(titleRoot(prior.destination)!==place||hasSecret(note.title))continue;
      const group=s.projectPlanning?.subprojects?.find(g=>g.id===studio.work?.owner?.sub);
      if(studio.work?.owner?.sub&&(!group||hasSecret(group.name)))continue;
      const base=candidate(s,group);
      const description=[prior.when||prior.start,note.title!==p.name&&note.title].filter(Boolean).join(' · ');
      paths.push({...base,resume:note.id,checkDates:checkTripDates(trip,prior),date:description||note.updatedAt.slice(0,10),
        stamp:hashText(JSON.stringify([base.stamp,note.id,prior.start,prior.days,note.projectTripPlan?.revision,note.title]))});
    }
    if(before===paths.length&&eligible.includes(s))paths.push(candidate(s));
  }
  return paths;
}

export function proposeProject(text:string,projects:Snapshot[],notes:KnowledgeNote[],skip:string,trip?:TripBrief,lookup?:string):ProjectProposal|undefined{
  if(keepPersonal(text))return;
  const existing=trip?tripPaths(trip,projects,notes,skip):projectPaths(text,projects,lookup);
  const matches=trip&&fresh.test(text)?[]:existing;
  const name=trip?tripProjectName(trip.destination):projectSubject(text);
  if(!matches.length&&!lookup&&!(trip&&wantsProject(text))&&!(name&&wantsProject(text))&&
     !/(?:考虑|开展|推进|发起|着手|启动|继续|新开|接着|新建|创建|立项|跟进).{0,28}(?:项目|研究|调研|旅行计划)/u.test(text))return;
  return {query:text,matches:matches.slice(0,5),total:matches.length,trip,name,lookup};
}

export type ProjectAnswer={kind:'dismiss'|'create'|'choose'}|{kind:'bind'|'reference'|'open';index:number};
export function projectAnswer(text:string,prompt:ProjectProposal):ProjectAnswer|undefined{
  const answer=text.trim().replace(/[！!。.\s，,]/gu,'');
  if(/^(?:都不是|不是|不是这个|不用|取消|算了|先聊聊|先不(?:关联|建项目)?|不要(?:关联|建项目)?|暂不关联|不关联|先不建|不建项目|都不要|先不选)$/.test(answer))return {kind:'dismiss'};
  if(prompt.unavailable)return;
  if(/^(?:新建|另建|创建|新建一个|另开|创建并关联|建一个)(?:个?项目)?$/.test(answer))return {kind:'create'};
  const yes=/^(?:是|对|是的|没错|确认|就这个|就是这个|是同一个|同一个|对就是这个|是同一个项目|关联|关联项目|确认关联|继续原计划|打开原计划|仅引用|仅参考|只参考|只引用)$/.test(answer);
  const number=answer.match(/^(?:就|选|选择|关联|打开|继续|参考|引用)?第?([一二两三四五1-5])(?:个|项|条)?$/u)?.[1];
  const index=number?Number(number)||'一二三四五'.indexOf(number.replace('两','二'))+1:yes&&prompt.total===1?1:0;
  if(!prompt.matches.length)return;
  if(!number&&!yes){
    // Prefer an explicit name. Never turn an ordinary fragment of an answer
    // (for example a destination) into a choice.
    const label=answer.match(/^(?:选(?:择)?|关联|绑定|打开|继续|仅?引用|只?参考)(.+)$/u)?.[1];
    if(!label)return;
    const fold=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[「」“”《》！!。.\s，,]/gu,'');
    const key=fold(label);
    const options=prompt.matches.flatMap((m,i)=>{
      const names=[m.path,...m.path.split(' / ')];
      return names.some(n=>[fold(n),fold(n)+'项目',fold(n)+'子项目',fold(n)+'任务'].includes(key))?[i]:[];
    });
    if(!options.length)return;
    if(options.length>1||prompt.total>prompt.matches.length)return {kind:'choose'};
    const i=options[0];
    return {kind:/参考|引用/.test(answer)?'reference':prompt.matches[i].resume?'open':'bind',index:i};
  }
  const selected=prompt.matches[index-1];
  if(!selected)return {kind:'choose'};
  return {kind:/参考|引用/.test(answer)?'reference':selected.resume?'open':'bind',index:index-1};
}
