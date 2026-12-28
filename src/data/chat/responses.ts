import {placeSets,planOverlaps} from './itineraryEvidence';
import {sourceTypes,toolLabels,type Citation,type ChatReply,type ChatTurn,type Reading,type Tool,type ToolCall} from './catalog';
import {workBrief,workReference} from './workBrief';
import {travelBrief} from './travelBrief';
import {outlineStage} from '../requestRouting';
import {outlineExcerpt,workspaceMethodPlan} from '../requestMethods';
import {workspaceChannels} from './channels';
import {rewriteLast} from './query';
import {clamp,clean,cleanAnswer,hasSecret} from './privacy';
import {join,type WorkspaceData} from '../projections/chatSources';
import {suggestedTools,noteTools,projectTools} from './commands';
import type {WorkspaceRequest} from '../../integration/assistantQuestions';

export function plainReply(answer:string,calls:ToolCall[]=[]):ChatReply{
  return {answer,calls,citations:[],total:0,changes:[],warnings:[]};
}

const labels:Record<string,string>={manual:'手动结束，未验收',discarded:'已废止',accepted:'已验收',submission:'已提交',reply:'历史回复',progress:'进展',done:'已完成',open:'待办',running:'进行中',pending:'待开始',waiting:'等待中',idle:'未开始',blocked:'受阻',paused:'已暂停'};
export function sourceLabel(row:Citation){
  const state=row.statusLabel??(row.status&&(labels[row.status]||(/^[a-z]+$/i.test(row.status)?'':row.status)));
  return join(sourceTypes[row.kind],row.projectName!==row.title&&row.projectName,row.date,state);
}
export function referenceText(rows:Citation[],limit=8){
  return rows.slice(0,limit).map((r,i)=>'['+(i+1)+'] '+join(r.title,sourceLabel(r))+'\n'+clamp(r.excerpt,230)).join('\n\n');
}
function localAnswer(reading:Reading):string{
  const {query,matches,summary,total}=reading;
  if(reading.parts&&!query.focus?.length){
    const numbers=new Map(matches.map((r,i)=>[r.id,i+1]));
    return reading.parts.flatMap(p=>{
      const heading=p.query.kind==='summary'?'工作总结':p.query.kind==='reference'?'新工作参考':'旅行参考';
      const answer=localAnswer(p).replace(/\[(\d+)\](?!\()/g,(raw,n)=>{
        const ref=p.matches[Number(n)-1],index=ref&&numbers.get(ref.id);
        return index?'['+index+']':raw;
      });
      return !p.total||p.matches.length?['## '+heading+'\n\n'+answer]:[];
    }).join('\n\n');
  }
  if(!matches.length)return summary;
  const lines=[summary];
  const detail=!!query.focus?.length;
  const rowText=(r:Citation,size=135)=>{
    const title=join(r.projectName!==r.title&&r.projectName,r.title);
    return '• '+join(r.date,clamp(title,100),r.title!==r.excerpt&&clamp(r.excerpt,size))+' ['+(matches.indexOf(r)+1)+']';
  };
  if(detail)return matches.map(r=>join(r.title,sourceLabel(r))+'\n'+r.excerpt+' ['+(matches.indexOf(r)+1)+']').join('\n\n');
  const used=new Set<Citation>();
  function group(label:string,filter:(r:Citation)=>boolean,max=4){
    const list=matches.filter(r=>!used.has(r)&&filter(r)).slice(0,max);
    if(!list.length)return;
    list.forEach(r=>used.add(r));
    lines.push(label+'\n'+list.map(r=>rowText(r)).join('\n'));
  }
  if(query.kind==='summary')return workBrief(reading);
  if(query.kind==='reference')return workReference(reading);
  if(query.kind==='travel')return travelBrief(reading);
  if(query.kind==='management'){
    group('项目与计划',r=>r.kind==='project'||r.kind==='plan');
    group('任务',r=>r.kind==='task');
    group('进展与决策',r=>r.kind==='progress'||r.kind==='decision');
  }
  if(query.kind==='overview'){
    group('日程',r=>r.kind==='agenda');
    group('需要处理',r=>r.kind==='alert');
    group('任务',r=>r.kind==='task');
    group('项目与笔记',r=>r.kind==='note'||r.kind==='project');
  }
  if(!used.size)lines.push(matches.slice(0,8).map(r=>rowText(r,matches.length===1?500:135)).join('\n'));
  if(total>matches.length)lines.push('本轮列出 '+matches.length+' 条来源，可继续查看其余记录。');
  return lines.join('\n\n');
}
/** Keep source numbers in a short follow-up, including after a local-only question. */
function condense(text:string,answer:string){
  const short=/(?:简短|精简|简洁|缩短|压缩|简要|更短|短一点|概括|浓缩|提炼|只要重点|只保留重点)/.test(text);
  if(!short||!answer.includes('### '))return answer;
  const count=text.match(/([一二三四五六七八九十]|\d{1,2})\s*(?:[个条点句项]|要点)/)?.[1];
  const size=count?Math.min(10,Number(count)||'零一二三四五六七八九十'.indexOf(count)):3;
  const [lead,...sections]=answer.split(/\n\n### /);
  const rows=sections.map(part=>part.split('\n').filter(line=>line.startsWith('- '))).filter(items=>items.length);
  if(!rows.length)return answer;
  const points:string[]=[];
  for(let i=0;points.length<size&&rows.some(items=>items[i]);i++)
    for(const items of rows)if(items[i]&&points.length<size)points.push(items[i]);
  return lead.split('\n')[0]+'\n\n'+points.join('\n');
}

export function localReply(reading:Reading,offset=0):ChatReply{
  const answer=condense(reading.query.text,localAnswer(reading));
  const calls=suggestedTools(reading.query);
  return {...plainReply(answer,calls),query:reading.query,citations:reading.matches,total:reading.total,warnings:reading.warnings,offset};
}

/** All numbers refer to this page, never to private note identifiers or a different section. */
function numberedEvidence({matches,summary,parts}:Reading){
  const refs=(items:Citation[])=>items.map(r=>matches.indexOf(r)).filter(i=>i>=0).map(i=>'['+(i+1)+']').join('');
  const plans=matches.filter(r=>r.itinerary&&r.note);
  const wishes=matches.filter(r=>r.status==='想去');
  const {sources,uncertain}=placeSets(wishes);
  const reminders:string[]=[];
  for(const part of parts||[]){
    const name=part.query.kind==='summary'?'工作总结':part.query.kind==='reference'?'工作参考':'旅行参考';
    reminders.push(name+'可用 '+refs(part.matches));
  }
  const open=matches.filter(r=>r.status==='open'&&r.due).sort((a,b)=>a.due!.localeCompare(b.due!));
  if(open.length)reminders.push('未勾选的原定时间 '+open.slice(0,12).map(r=>refs([r])+r.due).join('、')+'。请与已完成、已结束的项目任务分开。');
  if(plans.length>1)reminders.push('每份行程独立 '+plans.map(r=>refs([r])+(r.itinerary?.dated?r.date:'未定日期')).join('、')+'。同行人数与预订状态按所属计划分别核对。');
  for(const {first,second,span} of planOverlaps(plans).slice(0,5))
    reminders.push(refs([first,second])+' 在 '+span+' 日期重叠，提醒核对，不合并日程。');
  const records=matches.map(r=>{
    const owner=r.note&&!r.itinerary&&r.travel&&plans.find(p=>p.note===r.note);
    const related=wishes.includes(r)?sources(r).filter(t=>t!==r):[];
    const gap=r.visit?.gap;
    if(gap!==undefined)reminders.push(refs([r])+(gap<0?' 与下一站重叠 '+(-gap):' 到下一站仅留 '+gap)+' 分钟。需要核对转场并给出调整建议。');
    if(related.length&&uncertain(r)&&matches.indexOf(r)<matches.indexOf(related[0]))
      reminders.push(refs([r,...related])+' 当地名称相同但地址未能对应，核对入口，勿重复排入。');
    return clamp(clean(join(sourceLabel(r),r.due&&'原定 '+r.due,
      owner&&'所属原计划 '+refs([owner]),r.destination&&'本次目的地原有记录',
      r.status==='想去'&&(r.visit?'该计划已排入':'仅收藏'),related.length>0&&
        ((uncertain(r)?'疑似同一地点，地址待核对 ':'同一地点另见 ')+refs(related)),
      r.title,r.excerpt)),4000);
  });
  return {records,summary:clamp(clean([summary+' 本次附上 '+matches.length+' 条来源。',...reminders].join('\n')),2000)};
}

export function agentInput(data:WorkspaceData,reading:Reading,question:string,id:string,history:ChatTurn[],allowLookup:boolean):WorkspaceRequest{
  const {matches}=reading;
  const noteIds=new Set(matches.map(m=>m.note)),projects=new Set(matches.map(m=>m.project));
  const notes=data.library.notes.filter(n=>noteIds.has(n.id)).map(({id,revision,updatedAt})=>({id,revision,updatedAt}));
  // Never forward local-only questions, settings, secrets or excerpts of removed sources on a follow-up.
  const current=new Map(matches.map(m=>[m.id,m]));
  const channels=workspaceChannels(reading.query);
  const rewrite=rewriteLast(question);
  const prior=reading.query.focus?.length?[]:history.filter(t=>t.reply?.provider&&t.reply.query&&!hasSecret(t.question)&&
    (rewrite?t===history.at(-1):workspaceChannels(t.reply.query).join()===channels.join())&&
    t.reply.citations.every(r=>{
      const same=current.get(r.id);
      return !!same&&r.excerpt===same.excerpt&&r.title===same.title&&r.revision===same.revision;
    }));
  const {records,summary}=numberedEvidence(reading);
  const latest=history.at(-1);
  const methodPlan=workspaceMethodPlan(question,channels,latest&&prior.includes(latest)?latest:undefined);
  return {requestId:id,question,channels,...methodPlan&&{methodPlan},adaptPresentation:!reading.query.channel&&!reading.query.parts,date:data.today,summary,
    notes,projects:data.projects.filter(s=>projects.has(s.project.id)).map(s=>({id:s.project.id,version:s.version})),records,
    history:prior.slice(-4).map(t=>clamp(clean(t.question),450)+'\n'+(outlineStage(t.reply?.methodPlan?.stage)?outlineExcerpt(clean(t.reply!.answer),1900):clamp(clean(t.reply!.answer),1600))),
    tools:Object.entries(toolLabels).map(([id,label])=>id+' '+label),allowLookup};
}

function proposal(item:unknown,sources:Citation[]):ToolCall|undefined{
  if(!item||typeof item!=='object'||Array.isArray(item))return;
  const {tool,ref,title,text}=item as Record<string,unknown>;
  if(typeof tool!=='string'||!Object.prototype.hasOwnProperty.call(toolLabels,tool))return;
  const name=tool as Tool;
  // Destructive requests require an explicit user command or direct tool selection.
  if(name==='deleteNote')return;
  const r=typeof ref==='number'&&Number.isSafeInteger(ref)?sources[ref-1]:undefined;
  if(ref!==undefined&&!r)return;
  const draft=(s:unknown,size:number)=>typeof s==='string'&&!hasSecret(s)&&s.length<=size?clean(s):undefined;
  const call:ToolCall={tool:name,title:draft(title,120),text:draft(text,12000)};
  if(r?.note&&noteTools.includes(name)){call.noteId=r.note;call.expectedRevision=r.revision}
  if(r?.project&&(projectTools.includes(name)||['progress','task','collect'].includes(name)))call.projectId=r.project;
  if(name==='progress'&&r?.target.page==='projects')call.taskId=r.target.taskId;
  if(name==='editSchedule'&&r?.target.page==='home')call.entryKey=r.target.key;
  return call;
}

/** An adapter may return Markdown or a small declarative card. Never execute output or trust target IDs in it. */
export function parseWorkspaceAnswer(text:string,reply:ChatReply,question:string){
  let answer=text.trim();
  const calls:ToolCall[]=[];
  const raw=answer.replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'');
  if(raw.startsWith('{')&&/"(?:answer|quandeck_lookup|actions)"\s*:/.test(raw)){
    const o=JSON.parse(raw) as Record<string,unknown>;
    const term=typeof o.quandeck_lookup==='string'&&o.quandeck_lookup.trim();
    if(term&&term.length>=2&&term.length<=80&&question.toLowerCase().includes(term.toLowerCase()))
      return {lookup:term};
    answer=typeof o.answer==='string'?o.answer.trim():'';
    if(Array.isArray(o.actions))for(const item of o.actions.slice(0,5)){
      const call=proposal(item,reply.citations);
      if(call&&!calls.some(c=>c.tool===call.tool))calls.push(call);
    }
  }
  if(!answer||hasSecret(answer)||/\[(\d{1,4})\](?!\()/g.test(answer)&&
    Array.from(answer.matchAll(/\[(\d{1,4})\](?!\()/g)).some(m=>!reply.citations[Number(m[1])-1]))
    throw Error('未能核对回答或引用，已显示本机记录。');
  // Markdown emphasis ending in punctuation cannot close before a CJK letter.
  const formatted=answer.replace(/^(\s*(?:[-*]|\d+\.)?\s*)\*\*([^*\n]{1,80}?)([：:。！？])\*\*(?=[\p{L}\d])/gmu,'$1**$2**$3');
  return {answer:cleanAnswer(formatted),calls:[...calls,...reply.calls.filter(c=>!calls.some(p=>p.tool===c.tool))]};
}
