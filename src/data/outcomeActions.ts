import {hashText} from './contentHash';
import type {Snapshot} from './types';
import {isDiscarded} from './taskClosure';
import type {GuideSource} from './outcomeGuide';

export type OutcomeActionSource={
  projectId:string;key:string;report:string;section:string;quote:string;edition?:string;
};
export type OutcomeActionDraft={
  source:OutcomeActionSource;title:string;background:string;plan:string;deliverable:string;criteria:string[];
};
export type ActionContext={projectId:string;report:string;section?:string;edition?:string;sources?:GuideSource[]};
const compact=(text:string)=>text.replace(/!?\[([^\]]+)\]\([^)]+\)/gu,'$1')
  .replace(/\[S\d+\]/gu,'').replace(/\*\*|__|~~|\x60/gu,'').replace(/\s+/gu,' ').trim();
const trim=(s:string,n:number)=>s.trim().slice(0,n).replace(/[\uD800-\uDBFF]$/u,'');
const clean=(s:string)=>compact(s).replace(/[，。；;]+$/u,'').trim();
const actionHeading=/^(?:下一步|后续行动|行动(?:项|计划|清单)|待办(?:事项|清单)?|执行计划|后续工作|后续验证|next steps?|action items?)/iu;
const sourceKey=(projectId:string,section:string,quote:string)=>
  hashText(JSON.stringify([projectId,compact(section),clean(quote)]));

export function readOutcomeAction(value:unknown):OutcomeActionSource {
  const row=value as Partial<OutcomeActionSource>|undefined;
  const field=(s:unknown,max:number):s is string=>typeof s==='string'&&s.length<=max&&!!s.trim();
  if(!row||!field(row.projectId,200)||!field(row.quote,4000)||!field(row.section,160)||!field(row.report,240)||
      (row.edition!==undefined&&!field(row.edition,200))||row.key!==sourceKey(row.projectId,row.section,row.quote))
    throw Error('行动来源无效，请回到成果笔记重新选择。');
  return {projectId:row.projectId,key:row.key,report:row.report,section:row.section,quote:row.quote,
    ...(row.edition&&{edition:row.edition})};
}

export function taskForAction(snapshot:Snapshot,key:string){
  return Object.values(snapshot.tasks).find(task=>task.brief?.outcomeAction?.key===key&&
    task.brief.outcomeAction.projectId===snapshot.project.id&&!snapshot.deletedTasks?.[task.id]&&
    !snapshot.collaboration?.tasks[task.id]?.archived&&!isDiscarded(task.manualClosure));
}

type Columns={title:string;output?:string;criteria?:string};
function draftFor(raw:string,section:string,ctx:ActionContext,columns?:Columns):OutcomeActionDraft|undefined {
  const quote=raw.trim(),body=clean(quote);
  if(!body||quote.length>4000||/^(?:已完成|已取消|已关闭|无需处理|done\b|cancelled\b|✅|☑)/iu.test(body))return;
  const lead=columns?.title||quote.match(/^\*\*(.+?)\*\*/u)?.[1]||body.split(/[：:。；;]/u)[0];
  const title=trim(clean(lead).replace(/^P[0-3]\s*[|｜·：:\-]\s*/iu,''),120);
  if(!title)return;
  const report=trim(ctx.report,240)||'成果笔记';
  section=trim(section,160)||'行动项';
  const source:OutcomeActionSource={projectId:ctx.projectId,key:sourceKey(ctx.projectId,section,quote),
    report,section,quote,...(ctx.edition&&{edition:trim(ctx.edition,200)})};
  const references=ctx.sources?.filter(row=>quote.includes('['+row.id+']')).map(row=>row.title)??[];
  const background=trim(['来自《'+report+'》 · '+section,body,
    references.length?'引用资料 · '+references.join('、'):''].filter(Boolean).join('\n'),6000);
  const goal=columns?body:body.replace(/^[^：:，,。；;]{1,130}[：:]\s*/u,'');
  // Keep named fields separate. In particular "产出清单，验收标准：…"
  // must not lose the output or copy an entire criterion into its name.
  const criteriaLabel=/(?:验收标准|交付标准|完成条件|验收条件|验收要求|完成标准|验收)\s*[：:]\s*(.+)$/u;
  const specified=columns?.criteria||body.match(criteriaLabel)?.[1];
  const beforeChecks=goal.replace(criteriaLabel,'').replace(/[，,；;。\s]+$/u,'');
  // Prefer an explicit deliverable over verbs in the surrounding instructions.
  // In “列出记录要求。核对后交一页说明”, 记录 is a noun, not the requested output.
  const match=beforeChecks.match(/(?:产出物|交付物|输出物|交付成果)\s*[：:]\s*([^。；;]+)/u)
    ??beforeChecks.match(/(?:产出物?|交付物|输出物|交付成果|形成|提交|提供|输出|交付(?!要求|标准|时间|日期)|交(?=\s*[一二三四五六七八九十两\d]+\s*[页份张个套]))\s*[：:]?\s*([^。；;]+)/u)
    ??beforeChecks.match(/(?:^|[，,；;。:\s]|并|再|需|须)(?:记录(?!要求|方式)|提出)\s*[：:]?\s*([^。；;]+)/u);
  const phrase=match?.[1]?.split(/[，,]\s*(?:负责人|截止时间|截止日期|优先级)\s*[：:]/u)[0];
  const detail=phrase?.match(/^(.+?)[，,]\s*((?:逐[台项条一]|须列出|需包含|必须注明).+)$/u);
  const output=columns?.output||detail?.[1]||phrase;
  const deliverable=clean(output||'「'+title+'」的完成记录');
  // The proposed owner and time stay in the quote. A suggestion never makes
  // a scheduling, assignment, execution or approval decision.
  const leadIn=columns?'':clean(beforeChecks.slice(0,match?.index));
  const scope=clean(leadIn.startsWith(title+'，')?leadIn.slice(title.length+1):leadIn);
  const checks=scope.replace(/(?:之后|以后|后)$/u,'').split(/[。；;]/u).map(clean).filter(Boolean);
  const criteria=specified?specified.split(/[；;]/u):[
    output?'提交'+deliverable+'。':'记录「'+title+'」的实际结果和核对依据。',
    detail&&!columns?clean(detail[2])+'。':'',
    ...(scope&&scope!==title&&checks.length&&checks.every(s=>/^(?:列出|核对|注明|说明|逐[台项一]|标注)/u.test(s))
      ?checks.map(s=>s+'。')
      :[scope&&scope!==title?'对照「'+scope+'」逐项说明完成情况和未解决的问题。':'']),
  ];
  return {source,title,background,plan:!columns&&goal!==title?goal:'',deliverable,
    criteria:criteria.map(s=>trim(s,2000)).filter(Boolean).slice(0,50)};
}

const cells=(line:string)=>line.trim().replace(/^\||\|$/gu,'').split(/(?<!\\)\|/u).map(s=>clean(s.replace(/\\\|/gu,'|')));
const heading=(value:string)=>compact(value).replace(/^(?:第?\d+[.、｜\s-]*|[一二三四五六七八九十]+[、.])\s*/u,'');

// Index by Markdown source line. Only an actual rendered list item or table
// row can display its control. Never interpret a link, a code block or a
// checked item as an instruction to run work.
export function outcomeActions(text:string,ctx:ActionContext){
  const rows=new Map<number,OutcomeActionDraft>();
  let section=ctx.section??'',action=actionHeading.test(heading(section)),fence='';
  let headers:string[]|undefined;
  const lines=text.split(/\r?\n/u);
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    const marker=line.match(/^(\x60{3,}|~{3,})/u)?.[1];
    if(marker){if(!fence)fence=marker;else if(marker.startsWith(fence))fence='';continue;}
    if(fence)continue;
    const h=line.match(/^(#{1,6})\s+(.+)$/u);
    if(h){
      if(h[1].length<=2||actionHeading.test(heading(h[2]))){
        section=heading(h[2]);action=actionHeading.test(section);
      }
      headers=undefined;
      continue;
    }
    if(!line){headers=undefined;continue;}
    const list=line.match(/^(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/u);
    let draft:OutcomeActionDraft|undefined;
    if(list){
      if(list[1]===' '||(!list[1]&&action)){
        const parts=[list[2]];
        for(let j=i+1;j<lines.length&&/^\s+\S/u.test(lines[j]);j++){
          const next=lines[j].trim();
          if(/^(?:[-*+]|\d+[.)]|#{1,6})\s+|^(?:\x60{3}|~{3}|\||>)/u.test(next))break;
          parts.push(next);
        }
        draft=draftFor(parts.join('\n'),section,ctx);
      }
    }else if(action&&line.includes('|')){
      if(/^\s*\|?\s*:?-+:?\s*\|/u.test(lines[i+1]??'')){
        headers=cells(line);
        i++;
        continue;
      }
      if(headers){
        const values=cells(line);
        const by=(pattern:RegExp)=>values[headers!.findIndex(key=>pattern.test(key))];
        const title=by(/^(?:行动(?:项|计划)?|任务|工作内容|下一步|事项|后续行动|措施|目标|action)$/iu);
        if(title&&!/^(?:已完成|完成|已取消|done)$/iu.test(by(/^(?:状态|进度)$/u)||'')){
          const quote=values.map((v,j)=>v&&headers?.[j]?headers[j]+'：'+v:'').filter(Boolean).join('；');
          const citations=[...new Set(line.match(/\[S\d+\]/gu)??[])].join('');
          draft=draftFor(quote+citations,section,ctx,{title,output:by(/^(?:输出物?|产出物?|交付物|交付成果|成果)$/u),
            criteria:by(/^(?:验收标准|交付标准|完成条件|验收条件)$/u)});
        }
      }
    }
    if(draft)rows.set(i+1,draft);
  }
  return rows;
}
