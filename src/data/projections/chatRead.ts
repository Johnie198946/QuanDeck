import {segmentKnowledgeWords} from '../knowledgeWords';
import {activitySources,shelfSources,agendaSources,join,noteSources,otherSources,projectSources,visibleWorkspace,type WorkspaceData} from './chatSources';
import {archivedSources,reportSources} from './chatHistory';
import {clamp,clean} from '../chat/privacy';
import {sourceTypes,type Citation,type Query,type ReadKind,type Reading,type Source,type SourceKind} from '../chat/catalog';
import {historySubject,namedRows,projectSubject,quoted} from '../chat/query';

const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');
const scopes:Partial<Record<ReadKind,SourceKind[]>>={
  annotations:['annotation'],checklist:['checklist'],notes:['note','answer','clip'],tasks:['task'],projects:['project'],agenda:['agenda'],discussions:['answer','chat'],
  files:['file'],ideas:['idea'],monitor:['alert','inbox','activity'],settings:['settings'],summary:['report'],
  history:['revision','report'],memory:['memory','decision'],results:['delivery','review','shelf'],collection:['clip','place'],vault:['vault'],
  overview:['project','task','note','alert','agenda','trip'],
};
const generic=new Set(('请问 帮我 找到 帮忙 我想 给我 想要 请你 替我 一下 一个 一份 一篇 哪些 什么 有关 资料 内容 查看 有没有 是否 关于 有哪些 过去 上次 以前 上回 之前 参考 相关 过往 历史 最近 记录 笔记 我的 这些 把我 看看 结合 如何 做过 工作 的话 这次 方案 总结 准备 项目 新的 之前 进行 今天 明天 昨天 现在 基于 根据 可以 建议 旅行 旅游 游玩 行程 攻略 任务 搜索 查找 查询 规划 全部 所有 帮你 帮你记 工作台 知识库 本地 找找 个人 推荐 安排 计划 今天 出发 关于 延续 经验 复用 做法 借鉴 提供 思路 目标 这份 这篇 这个 作为 这条 保存 原文 之前 提到 需要 找一下 之前的 还有 重新 列出 历史记录 我们 本周 这周 之前 里面 生成 记录过 继续 今年 去年 类似 我去 今年 想去 参考资料 搜一下 相关资料 最近 以前的 内容 整理 里面 所属 工作总结 上周 下周 新建 创建 待办 当前 详情 进展 已经 方向').split(' '));
export function searchWords(text:string){
  return [...new Set(segmentKnowledgeWords(text).filter(t=>t.length>1&&!generic.has(t)&&!/^\d{1,4}$/.test(t)))].slice(0,24);
}
export function getScope(data:WorkspaceData,q:Query):Query{
  if(q.focus?.length)return {...q};
  const subject=q.kind==='travel'||q.kind==='reference'?historySubject(q.text):q.text;
  const titles=quoted(subject);
  const noteQuery=['notes','history','collection','travel','discussions','annotations','checklist'].includes(q.kind);
  const names=noteQuery||q.kind==='files'||q.kind==='general'?data.library.notes.filter(n=>titles.includes(n.title)):[];
  const exact=!names.length&&['summary','tasks','projects','results','reference','files','memory','discussions'].includes(q.kind)?projectSubject(subject):undefined;
  const precise=exact?data.projects.filter(s=>[exact,exact+'项目'].some(name=>normalize(s.project.name)===normalize(name))):[];
  const named=names.length||q.kind==='search'?[]:precise.length?precise:namedRows(data.projects,p=>p.project.name,subject);
  if(exact&&!precise.length&&(!named.length||named.every(s=>normalize(exact).endsWith(normalize(s.project.name))))){
    // In “参考以往的展览项目”, 展览 describes a subject, not necessarily a project title.
    if(!titles.length&&(q.kind==='reference'||/项目和|项目与|有关|相关|关于|类似/.test(subject)))return {...q,term:q.term||exact};
    return {...q,missingProject:exact,projectIds:undefined};
  }
  const projects=named.length?named.map(s=>s.project.id):q.projectIds;
  const notes=names.length?names.map(n=>n.id):q.notes;
  const used=(title:string)=>named.some(s=>s.project.name===title)||names.some(n=>n.title===title);
  const term=q.term&&used(q.term)?titles.find(t=>!used(t)):q.term;
  return {...q,term,projectIds:projects,notes};
}
function pool(data:WorkspaceData,q:Query){
  const rows:Source[]=[];
  const all=q.focus?.length||['reference','travel','search','general','overview'].includes(q.kind);
  if(q.kind==='summary')return reportSources(data,q);
  if(q.kind==='annotations'||q.kind==='checklist')return noteSources(data,q);
  if(q.kind==='monitor'&&/谁在执行|正在执行|排队|在忙|在做|在执行|等待执行|运行中/.test(q.text)&&!/收件箱/.test(q.text))
    return activitySources(data);
  if(q.kind==='results'&&/成果库|日程成果/.test(q.text))return shelfSources(data);
  if(all||['notes','history','results','files','collection','discussions'].includes(q.kind))rows.push(...noteSources(data,q));
  if(all||['tasks','projects','files','results','collection','memory'].includes(q.kind))rows.push(...projectSources(data));
  if(all||q.kind==='agenda')rows.push(...agendaSources(data,q));
  if(all||q.kind==='results')rows.push(...shelfSources(data));
  if(all||q.kind==='ideas'||q.kind==='monitor')rows.push(...otherSources(data));
  if(all||q.kind==='history')rows.push(...archivedSources(data));
  if(all||q.kind==='results'||q.kind==='memory'){
    const facts=reportSources(data,q).filter(s=>s.status==='accepted'||s.status==='revision'||s.status==='block'||s.status==='decision');
    for(const s of facts)rows.push({...s,kind:s.status==='decision'?'decision':'review'});
  }
  return rows.concat(data.extra||[]);
}
function inScope(r:Source,q:Query){
  if(q.focus?.length)return q.focus.includes(r.id);
  if(q.projectIds?.length&&(!r.project||!q.projectIds.includes(r.project)))return false;
  if(q.notes?.length&&(!r.note||!q.notes.includes(r.note)))return false;
  if(q.period&&(!r.date||r.date<q.period.start||r.date>q.period.end))return false;
  const completed=r.status==='done'||r.status==='accepted';
  if(q.status==='open'&&completed||q.status==='done'&&!completed||q.status==='running'&&r.status!=='running')return false;
  if(q.kind==='projects'&&/子项目/.test(q.text))return r.kind==='plan'&&r.status==='子项目';
  if(q.kind==='tasks'&&/进展记录|更新记录|进展历史|历史进展|写过.{0,6}进展/.test(q.text))return r.kind==='progress';
  if(q.kind==='notes'&&!q.term&&!q.notes?.length)return !!r.note&&r.kind==='note';
  if(q.kind==='monitor'){
    if(r.kind==='activity')return r.status===(/排队|等待执行/.test(q.text)?'queued':'running');
    if(/已返回/.test(q.text))return r.kind==='inbox'&&r.status==='returned';
    if(/收件箱/.test(q.text))return r.kind==='inbox'&&(!/正在执行/.test(q.text)||r.status==='running');
    return r.kind==='alert';
  }
  if(q.kind==='history'&&/日报|周报|月报|汇报/.test(q.text))return r.kind==='report'&&
    (!/草稿|未定稿/.test(q.text)||r.status==='未定稿')&&
    (!/日报|周报|月报/.test(q.text)||q.text.includes(r.title)||/日报/.test(q.text)&&r.title==='每日总结'||/月报/.test(q.text)&&r.status==='历史月报');
  if(q.kind==='collection'&&/收藏的笔记|收藏了什么笔记|星标笔记/.test(q.text))return r.kind==='note'&&r.status==='已收藏';
  if(q.kind==='collection'&&r.kind==='note'&&r.status==='已收藏')return true;
  if(q.kind==='travel'&&!r.travel&&r.kind!=='vault'&&r.kind!=='trip'&&r.kind!=='place')return false;
  return !scopes[q.kind]||scopes[q.kind]!.includes(r.kind);
}
function excerpt(r:Source,terms:string[],limit:number):Citation{
  const {body,...ref}=r;
  const plain=clean(body).replace(/\s+/g,' '),lower=plain.toLowerCase();
  const term=terms.find(t=>lower.includes(t.toLowerCase()));
  const start=term?Math.max(0,lower.indexOf(term.toLowerCase())-Math.round(limit/4)):0;
  return {...ref,title:clamp(clean(r.title),160),projectName:r.projectName&&clean(r.projectName),
    excerpt:(start?'…':'')+clamp(plain.slice(start),limit)};
}
function diversify(rows:Source[]){
  const queues=new Map<string,Source[]>(),result:Source[]=[];
  for(const row of rows){
    const key=row.project||'personal';
    if(!queues.has(key))queues.set(key,[]);
    queues.get(key)!.push(row);
  }
  for(let i=0;queues.size;i++)for(const [key,list] of queues){
    result.push(list[i]);
    if(i+1===list.length)queues.delete(key);
  }
  return result;
}
const counts=(rows:Source[],kind:SourceKind)=>rows.filter(v=>v.kind===kind).length;
const grouped=(rows:Source[],status:string[])=>rows.filter(v=>v.status&&status.includes(v.status)).length;
function describe(rows:Source[],q:Query){
  const p=q.period,range=p?(p.start===p.end?p.start:p.start+' 至 '+p.end)+'，':'';
  if(!rows.length)return range+(q.focus?.length?'所选来源已变更或不在当前范围，请重新选择。':
    q.kind==='summary'?'没有可用于工作总结的记录。可以换一个日期范围。':
    q.kind==='travel'?'没有找到相关的旅行记录。可以补充目的地、出发时间或同行人。':
    q.kind==='general'?'没有匹配的本机记录。':'没有找到匹配的记录。');
  switch(q.kind){
    case 'checklist':return range+'还有 '+rows.length+' 条未完全划去的列表项。';
    case 'annotations':return range+'找到 '+rows.length+' 条批注。勾选来源后可就所选批注继续提问。';
    case 'summary':return range+join(rows.length+' 条工作记录',grouped(rows,['progress','reply'])+' 条进展或回复',
      grouped(rows,['submission'])+' 次提交',grouped(rows,['accepted'])+' 次验收通过',
      grouped(rows,['block','waiting','revision'])+' 条受阻或退回记录')+'。';
    case 'agenda':return range+rows.length+' 条日程，'+grouped(rows,['open'])+' 条待办，'+grouped(rows,['done'])+' 条已完成。';
    case 'tasks':return rows[0].kind==='progress'?range+rows.length+' 条进展记录。':range+rows.length+' 项任务及子任务，'+grouped(rows,['done'])+' 项已完成。';
    case 'overview':return join(counts(rows,'note')+' 篇笔记',counts(rows,'project')+' 个项目',counts(rows,'task')+' 项任务及子任务',counts(rows,'agenda')+' 条日程',counts(rows,'alert')+' 条提醒')+'。';
    case 'travel':return range+'找到 '+rows.length+' 条旅行参考。历史价格、班次和候选地点需要重新核实。';
    case 'reference':return range+'找到 '+rows.length+' 条可参考的过往记录。';
    case 'projects':return range+rows.length+(/子项目/.test(q.text)?' 个子项目。':' 个项目。');
    default:return range+'找到 '+rows.length+' 条'+(scopes[q.kind]?.length===1?sourceTypes[scopes[q.kind]![0]]:'记录')+'。';
  }
}
export function readWorkspace(input:WorkspaceData,query:Query,limit=60,offset=0):Reading{
  const data=visibleWorkspace(input),q=getScope(data,query);
  if(q.missingProject)return {query:q,matches:[],total:0,summary:'没有找到项目「'+q.missingProject+'」。请核对项目名称。',warnings:[]};
  if(q.kind==='summary'&&q.period&&q.period.start<=data.today&&q.period.end>data.today)q.period={...q.period,end:data.today};
  const candidates=pool(data,q).filter(r=>inScope(r,q)),warnings=[...data.warnings||[]];
  const terms=q.term?[q.term]:searchWords(q.kind==='reference'||q.kind==='travel'?historySubject(q.text):q.text);
  const trips=new Set<string>();
  if(q.kind==='travel'&&q.term)for(const r of candidates){
    if(r.note&&r.kind==='trip'&&normalize(r.title).includes(normalize(q.term)))trips.add(r.note);
  }
  const orderByRelevance=['travel','reference','notes','general','search','vault','files','memory','collection','discussions','history'].includes(q.kind);
  const unique=new Set<string>();
  const scored=candidates.flatMap(r=>{
    if(unique.has(r.id))return [];
    unique.add(r.id);
    const title=normalize(join(r.title,r.projectName)),content=normalize(r.body);
    const score=terms.reduce((total,t)=>total+(title.includes(normalize(t))?5:content.includes(normalize(t))?2:0),0);
    const sameTrip=q.kind==='travel'&&r.note&&trips.has(r.note)&&['place','trip'].includes(r.kind);
    if(!q.focus?.length&&!sameTrip&&(!score&&(q.term||q.kind==='search'&&terms.length||q.kind==='general'&&!q.projectIds?.length&&!q.notes?.length)))return [];
    const weight=q.kind==='summary'?(['accepted','decision','block','done','revision'].includes(r.status||'')?3:['created','started','plan'].includes(r.status||'')?0:2):
      q.kind==='travel'?(r.kind==='trip'?3:r.kind==='place'?2:0):0;
    return [{r,matched:score>0||!!sameTrip,score:(orderByRelevance||q.term?score:0)+weight}];
  });
  if(q.kind!=='agenda')scored.sort((a,b)=>b.score-a.score||b.r.date.localeCompare(a.r.date));
  const hasTopic=!q.focus?.length&&['reference','travel','notes','files','memory','discussions','history','collection'].includes(q.kind)
    &&scored.some(s=>s.matched);
  const rows=scored.filter(s=>!hasTopic||s.matched).map(s=>s.r);
  const visible=q.kind==='summary'?diversify(rows):rows;
  if(q.focus?.length&&rows.length!==q.focus.length)warnings.push('部分所选来源已不可用，请检查本轮来源。');
  const revisions=new Map(data.library.notes.map(n=>[n.id,n.revision]));
  const matches=visible.slice(offset,offset+limit).map(r=>excerpt(r.note?{...r,revision:revisions.get(r.note)}:r,terms,q.focus?.length?2400:550));
  return {query:q,total:rows.length,matches,summary:describe(rows,q),warnings};
}
