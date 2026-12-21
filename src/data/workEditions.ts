import type {EditionKind,StudyLens,WorkAnswer,WorkBlock,WorkQuote,WorkRemark,SuggestedChange,WorkAction,WorkScope} from './workNote';
import {writingExcerpt} from './projectMemoryFacts';
import {activityLabel,taskTimingLabel,inScope,type WorkTarget} from './projections/workWriting';

export const editionNames={study:'研究报告',briefing:'工作汇报',management:'项目管理'} as const;
export const editionLabels:Record<EditionKind|'travel',string>={study:'做研究报告',travel:'规划旅行',briefing:'准备工作汇报',management:'项目管理'};
export const studyModes:Record<StudyLens,{name:string;detail:string;method:string}>={
 insight:{name:'趋势洞察',detail:'信号、证据和影响',method:'从一组带时间与出处的信号提炼核心判断，列出反例，说明哪些判断可能改变。'},
 benchmark:{name:'横向对标',detail:'对象、维度和差距',method:'以相同口径比较案例，解释选择理由、样本差异与不可比项。单列可借鉴的具体做法。'},
 scenario:{name:'情景推演',detail:'假设、情景和预警',method:'列出关键不确定性，对比至少两种可能情景和对应策略，为每种情景设置可观察的触发条件。'},
 decision:{name:'决策简报',detail:'选项、取舍和行动',method:'先说要决定什么，再用证据对照几个备选方案的可行性、代价和风险。指出决定前最值得核实的一个问题。'}
};
export const isEdition=(a?:WorkAction):a is EditionKind=>!!a&&Object.prototype.hasOwnProperty.call(editionNames,a);
export const generalReview='请逐条核对我的标记，给出原位修改建议。';
export function editionContext(action:WorkAction,lens:StudyLens|undefined,tasks:WorkTarget[],owner?:WorkScope,related:WorkTarget[]=[]){
 if(!isEdition(action)&&!related.length)return '';
 const selected=owner?tasks.filter(t=>inScope(t,owner)):[];
 const mode=action==='study'?studyModes[lens||'insight']:undefined;
 const links=related.filter(t=>inScope(t,owner));
 const ordered=isEdition(action)?[...new Set([...links,...selected])]:links;
 const statuses=ordered.slice(0,Math.max(14,links.length)).map(t=>[t.group,t.title.slice(0,100),activityLabel(t),taskTimingLabel(t),writingExcerpt(t.progress.at(-1)?.text,100)]);
 return [mode&&('分析方法 '+mode.name+'。'+mode.method),
   (action!=='study'||links.length>0)&&owner&&('所属项目任务快照，共 '+selected.length+' 项，已完成 '+selected.filter(t=>t.done).length+' 项。'+
     (links.length?'前 '+links.length+' 项关联当前工作。责任分工不代表已通知他人。':'')+
     '以下列出 '+statuses.length+' 项，字段为分组、任务、状态、排期、最近进展 '+JSON.stringify(statuses))
 ].filter(Boolean).join('\n');
}

// WorkQuote offsets are UTF-16 within a single stable editable block. Never search for a
// second copy of a phrase when the paragraph changed or its identity disappeared.
export function unchangedQuote(q:WorkQuote,blocks:WorkBlock[]){
 const b=blocks.find(x=>x.id===q.id);
 return !!b&&Number.isInteger(q.start)&&Number.isInteger(q.end)&&q.start>=0&&q.end<=q.before.length&&q.start<q.end&&b.text===q.before&&b.text.slice(q.start,q.end)===q.range;
}
export function validateRemarks(remarks:WorkRemark[],blocks:WorkBlock[]){
 if(!remarks.length||remarks.length>8)throw Error('一次可发送 1 到 8 处标记。');
 remarks.forEach(({quote:q,comment},i)=>{
   if(!comment.trim()||comment.length>600||q.range.length>2000||!q.range.trim())throw Error('每处标记可选 2000 字，修改要求请控制在 600 字内。');
   if(!unchangedQuote(q,blocks)||!blocks.some(b=>b.id===q.id&&(b.type==='p'||b.type==='h')&&!b.code))throw Error('标记 '+(i+1)+' 所在的段落已变化，请重新选词。');
   if(remarks.slice(0,i).some(({quote:v})=>v.id===q.id&&q.start<v.end&&v.start<q.end))throw Error('标记选段重叠，请合并修改意见。');
 });
}
export function remarkContext(remarks:WorkRemark[],blocks:WorkBlock[]){
 validateRemarks(remarks,blocks);
 return '用户的选词标记（只改选中的文字。上文与下文用于定位，不要出现在替换结果里） '+JSON.stringify(remarks.map(({quote:q,comment},i)=>({
   index:i+1,selected:q.range,comment,before:q.before.slice(Math.max(0,q.start-90),q.start),after:q.before.slice(q.end,q.end+90)
 })));
}
export function matchingChanges(remarks:WorkRemark[],result:WorkAnswer):SuggestedChange[]|undefined{
 const edits=result.changes||[];
 if(!remarks.length||edits.length!==remarks.length||remarks.some((_,i)=>edits.filter(e=>e.index===i+1).length!==1))return;
 return remarks.map((mark,i)=>({...mark,...edits.find(c=>c.index===i+1)!}));
}
export function reviseBlocks(blocks:WorkBlock[],changes:SuggestedChange[]){
 const chosen=changes.filter(c=>!c.skip);
 if(!chosen.length)throw Error('请至少选一处修改。');
 validateRemarks(chosen,blocks);
 if(chosen.some(c=>!c.text.trim()||c.text.length>4000||/[\r\n]/.test(c.text)))throw Error('请为每处标记填写单段替换文字。');
 const ids=[...new Set(chosen.map(c=>c.quote.id))];
 const next=blocks.map(b=>{
   if(!ids.includes(b.id))return b;
   let text=b.text;
   for(const c of chosen.filter(v=>v.quote.id===b.id).sort((a,z)=>z.quote.start-a.quote.start)){
     text=text.slice(0,c.quote.start)+c.text+text.slice(c.quote.end);
   }
   if(b.type==='p'&&/^(?:#{1,6}\s|\x60{3})/.test(text)&&!/^(?:#{1,6}\s|\x60{3})/.test(b.text))throw Error('选词修改不能改变段落格式，请先移除开头的格式符。');
   return {...b,text};
 });
 return {blocks:next,ids};
}
