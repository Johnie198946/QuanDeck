import {sourceTypes,toolLabels,type Citation,type ChatReply,type ChatTurn,type Reading,type Tool,type ToolCall} from './catalog';
import {clamp,clean,hasSecret} from './privacy';
import {join,type WorkspaceData} from '../projections/chatSources';
import {suggestedTools,noteTools,projectTools} from './commands';
import type {WorkspaceRequest} from '../../integration/assistantQuestions';

export function plainReply(answer:string,calls:ToolCall[]=[]):ChatReply{
  return {answer,calls,citations:[],total:0,changes:[],warnings:[]};
}

const labels:Record<string,string>={done:'已完成',open:'待办',running:'进行中',pending:'待开始',waiting:'等待中',idle:'未开始',blocked:'受阻',paused:'已暂停'};
export function sourceLabel(row:Citation){
  const state=row.status&&(labels[row.status]||(/^[a-z]+$/i.test(row.status)?'':row.status));
  return join(sourceTypes[row.kind],row.projectName!==row.title&&row.projectName,row.date,state);
}
export function referenceText(rows:Citation[],limit=8){
  return rows.slice(0,limit).map((r,i)=>'['+(i+1)+'] '+join(r.title,sourceLabel(r))+'\n'+clamp(r.excerpt,230)).join('\n\n');
}
function localAnswer({query,matches,summary,total}:Reading){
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
  if(query.kind==='summary'){
    const status=(...names:string[])=>(r:Citation)=>names.includes(r.status||'');
    group('完成与验收',status('done','accepted'),6);
    group('已提交，验收状态见原任务',status('submission'));
    group('判断与要求',status('decision','request'));
    group('进展与记录',status('progress','reply','note','idea'),6);
    group('需要跟进',status('block','revision','waiting','plan','repair'),6);
    group('任务变动',status('created','started','manual','discarded','cancelled','reopened','milestone','closed','withdrawn'),4);
  }else if(query.kind==='reference'){
    group('可复用的决定和经验',r=>r.kind==='decision'||r.kind==='memory');
    group('可对照的成果',r=>r.kind==='delivery'||r.kind==='shelf'||r.kind==='review'&&r.status==='accepted');
    group('先核对这些问题',r=>r.kind==='review'||r.kind==='alert');
    group('以往的计划和做法',r=>['plan','progress','task','project'].includes(r.kind));
    group('相关笔记与讨论',r=>['note','report','chat','clip','vault','answer'].includes(r.kind));
    if(!used.size)group('相关记录',()=>true);
    if(used.size)lines.push('建议先核对这次的目标和交付要求，再把适用的做法写进新任务。');
  }else if(query.kind==='travel'){
    group('以前的行程',r=>r.kind==='trip',6);
    group('收藏与想去',r=>r.status==='想去'||r.kind==='clip'||r.status==='已收藏');
    group('可参考的地点和交通',r=>r.kind==='place',6);
    group('相关记录',()=>true,3);
    lines.push('重新规划时，请确认出行日期、同行人数和预算。旧行程中的预订仅对应原日期。');
  }else if(query.kind==='overview'){
    group('日程',r=>r.kind==='agenda');
    group('需要处理',r=>r.kind==='alert');
    group('任务',r=>r.kind==='task');
    group('项目与笔记',r=>r.kind==='note'||r.kind==='project');
  }
  if(!used.size)lines.push(matches.slice(0,8).map(r=>rowText(r,matches.length===1?500:135)).join('\n'));
  if(total>matches.length)lines.push('本轮列出 '+matches.length+' 条来源，可继续查看其余记录。');
  return lines.join('\n\n');
}
export function localReply(reading:Reading,offset=0):ChatReply{
  const answer=localAnswer(reading);
  const calls=suggestedTools(reading.query);
  return {...plainReply(answer,calls),query:reading.query,citations:reading.matches,total:reading.total,warnings:reading.warnings,offset};
}

export function agentInput(data:WorkspaceData,reading:Reading,question:string,id:string,history:ChatTurn[],allowLookup:boolean):WorkspaceRequest{
  const {matches}=reading;
  const noteIds=new Set(matches.map(m=>m.note)),projects=new Set(matches.map(m=>m.project));
  const notes=data.library.notes.filter(n=>noteIds.has(n.id)).map(({id,revision,updatedAt})=>({id,revision,updatedAt}));
  // Never forward local-only questions, settings, secrets or excerpts of removed sources on a follow-up.
  const current=new Map(matches.map(m=>[m.id,m]));
  const prior=reading.query.focus?.length?[]:history.filter(t=>t.reply?.provider&&t.reply.query&&!hasSecret(t.question)&&
    t.reply.citations.every(r=>{
      const same=current.get(r.id);
      return !!same&&r.excerpt===same.excerpt&&r.title===same.title&&r.revision===same.revision;
    }));
  const records=matches.map(r=>clamp(clean(join(sourceLabel(r),r.title,r.excerpt)),4000));
  return {requestId:id,question,date:data.today,summary:reading.summary+' 本次附上 '+matches.length+' 条来源。',
    notes,projects:data.projects.filter(s=>projects.has(s.project.id)).map(s=>({id:s.project.id,version:s.version})),records,
    history:prior.slice(-4).map(t=>clamp(clean(t.question),450)+'\n'+clamp(clean(t.reply!.answer),1600)),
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
  return {answer:clean(answer),calls:[...calls,...reply.calls.filter(c=>!calls.some(p=>p.tool===c.tool))]};
}
