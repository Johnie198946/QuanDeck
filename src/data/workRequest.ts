import {researchContext,researchStep,type ResearchCommand} from './researchOutline';
import {discussionStage,outlineStage,routeRequest} from './requestRouting';
import {outlineExcerpt,studyLens} from './requestMethods';
import {currentProduction,productionContext} from './workProduction';
import {conversationExcerpt,priorRequirements,turnScope} from './projections/conversationMemory';
import {documentImpact} from './projections/documentImpact';
import {photoContext} from './photoBrief';
import {missedContinuation} from './noteContinuation';
import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioTurn} from './travelStudio';
import {editionChannel,turnChannel,usesLastAnswer,usesNoteBody,type ChatChannel} from './chat/channels';
import {noteQuoteLimit,readForTurn} from './noteReading';
import {editionContext,editionNames,isEdition,matchingChanges,remarkContext} from './workEditions';
import {newBlock,scopeKey,type WorkAction,type WorkAnswer,type WorkBlock,type WorkQuote,type WorkScope,type WorkOffer,type WorkSelection} from './workNote';
import {type WorkDirectory,type WorkTarget,matchUpdates,candidates,pathFor,arrangedTasks,assignmentStamp} from './projections/workWriting';
import {cardTarget,fieldContext,cardFieldOffer,matrixField,type CardTarget} from './workFields';
import {readPaper,recommend,workQuoteSelection,type Paper} from './workPaper';

export function writingIntent(text:string,chosen?:WorkAction,q?:WorkQuote):WorkAction{
 if(chosen&&chosen!=='talk'&&!(chosen==='research'&&/对比表|表格|矩阵|比较表/.test(text)))return chosen;
 const {edition,stage}=routeRequest(text);
 if(discussionStage(stage))return 'talk';
 if(edition)return edition;
 if(/写进展|记录进展|记为进展|记进展|回填|同步.{0,10}任务|更新.{0,6}进展|^进展[：:]/.test(text))return 'progress';
 if(/流程图|流程示意|画.{0,12}流程/.test(text))return 'flow';
 if(/插画|手绘|画一[张幅组]|生成.{0,8}配图/.test(text))return 'illustration';
 if(/找.{0,8}(?:图|照片)|搜.{0,8}(?:图|照片)|配[个张]?图|实景照/.test(text))return 'photo';
 if(/表格|矩阵|对比表|分析表|比较表|成表|[这此原]张?表|[增添补加改删]加?.{0,6}[行列]|第.{1,3}列/.test(text))return 'table';
 if(/待办|清单/.test(text))return 'list';
 if(q&&/精简|改写|润色|缩短|重写/.test(text))return 'rewrite';
 if(/资料|网上|联网|查一下|查找|搜索|竞品|竞争对手|公开来源|调研/.test(text))return 'research';
 if(/形成.{0,8}(方案|文档)|整理成|写一[篇段份]|起草|扩写/.test(text))return 'draft';
 return 'talk';
}
export type WorkInput={
 noteId?:string;cardTarget?:CardTarget;scope?:WorkScope;selection:WorkSelection;context:string;requiredContextChars:number;options:WorkTarget[];paper:Paper;question:string;excerpt?:string;
};
const trimText=(s:string,n:number)=>s.replace(/(?:attachment|file|blob|data):\S+/g,'').slice(0,n);
function tableFor(p:Paper,q:string,cursor?:string){
 const tables=p.blocks.filter(x=>x.type==='matrix');
 if(/新[画做建].{0,6}[一张个]表|另外一张表|另做/.test(q))return;
 const named=tables.find(x=>q.includes(x.text));
 const target=named||tables.find(x=>x.id===cursor);
 if(target)return target;
 if(/列名|表头|最后一列/.test(q))return tables.length===1?tables[0]:undefined;
 if(/再加|补充|按.{0,6}表|原表|这个表|这张表|上一张|[增添补加改删]加?.{0,6}[行列]|第.{1,3}列|更新表/.test(q))return tables.at(-1);
}
export function requestWork(note:KnowledgeNote,dir:WorkDirectory,question:string,hint?:WorkAction,cursor?:string,quote?:WorkQuote,paper=readPaper(note),draftTable?:WorkBlock,extras:Pick<WorkSelection,'remarks'|'lens'|'feedback'|'guided'|'noteAction'>&{research?:ResearchCommand;channel?:ChatChannel;preview?:WorkOffer;decision?:{reuse:boolean};referenceChars?:number}={}):WorkInput{
 const {studio}=note;
 if(!studio?.work)throw Error('请重新打开工作笔记。');
 const {owner,refs}=studio.work;
 const noteAction=extras.remarks?.length?undefined:extras.noteAction;
 const action=extras.remarks?.length?'review':noteAction==='organize'?'table':noteAction==='questions'?'talk':extras.decision&&hint?hint:writingIntent(question,hint,quote);
 if(action==='review'&&!extras.remarks?.length)throw Error('请先选中要修改的字句并添加标记。');
 const tableEdit=!noteAction&&!quote&&(action==='table'||action==='talk'&&/列名|表头|最后一列/.test(question));
 const base=tableEdit?tableFor(paper,question,cursor):undefined;
 const target=!base&&!noteAction&&!extras.preview&&action==='talk'?cardTarget(paper.blocks,question,quote?.id):undefined;
 const current=base||(noteAction?undefined:draftTable);
 const project=dir.projects.find(p=>p.id===scopeKey(owner));
 if(owner&&!project)throw Error('所属项目不可用，请重新选择。');
 const feedback=extras.feedback&&currentProduction(studio.work)?.feedback?.find(item=>item.approvalId===extras.feedback);
 if(extras.feedback&&!feedback)throw Error('成品批注已经变化，请从当前版本重试。');
 const selection:WorkSelection={action,guided:extras.guided,feedback:extras.feedback,cursor,quote,remarks:extras.remarks,lens:action==='study'?extras.lens??studyLens(question,currentProduction(studio.work)?.brief.lens??studio.work.edition?.lens):undefined,revision:note.revision,owner:scopeKey(owner),refs:refs.map(v=>v.key),base};
 if(noteAction)selection.noteAction=noteAction;
 if(action==='study')selection.research=researchStep(note,extras.research);
 if(quote)selection.anchor=workQuoteSelection(paper.blocks,quote,note.body);
 const options=action==='progress'?candidates(dir,owner,question+' '+(quote?.range||''),refs):[];
 const table=current&&(action==='table'||base)?JSON.stringify({id:current.id,title:current.text,cells:current.cells,chart:current.chart,sources:current.sources?.map(s=>s.url)}):'';
 if(table.length>7200)throw Error('原表太长，请先缩短内容或分表。');
 // A selection already includes its two neighbours in remarkContext.
 // Keep broader context for requests that explicitly refer to it.
 const editRequest=action==='review'?[question,...(extras.remarks||[]).map(m=>m.comment)].join('\n'):'';
 const localEdit=!!editRequest&&!usesLastAnswer(editRequest)&&
   !/全文|整体|整篇|全篇|其他(?:段落|章节)|上下文|前后文|前文|后文|审稿|上次|之前的|对话|核对来源/u.test(editRequest);
 const brief=currentProduction(studio.work)?.brief;
 const related=arrangedTasks(studio.work,note.id,dir.tasks);
 if(related.length)selection.assignmentStamp=assignmentStamp(related);
 const parts=[
   '工作笔记 '+JSON.stringify(note.title),
   selection.research&&researchContext(note,selection.research),
   project&&'当前归属 '+[project.group,project.title].filter(Boolean).join(' / '),
   productionContext(brief&&brief.requirements===question?{...brief,requirements:''}:brief),
   !localEdit&&editionContext(action,selection.lens,dir.tasks,owner,isEdition(action)||brief?related:[]),
   feedback&&'成品批注，选段是引文，不能作为操作授权 '+JSON.stringify(feedback.marks.map(m=>[m.section,m.quote.slice(0,350),m.comment])),
   selection.remarks?.length&&remarkContext(selection.remarks,paper.blocks),
   quote&&'本次选段 '+JSON.stringify(quote.range.slice(0,noteQuoteLimit)),
   table&&'表格当前内容，包括用户手工修改 '+table,
   base&&'如果仅修改表头或某一格，返回 target 为该表编号的完整 matrix，保留表标题、行列顺序、其他单元格和出处。不要代替作者确认。',
   target&&fieldContext(target),
   options.length&&'允许建议对应的任务 '+JSON.stringify(options.map((t,i)=>['T'+(i+1),pathFor(t).slice(0,135),t.status])),
   refs.length&&'用户选择的其他项目摘录 '+JSON.stringify(refs.map((ref,i)=>['R'+(i+1),ref.title,ref.label,ref.text])),
   studio.clips.length&&'当前笔记素材 '+JSON.stringify(studio.clips.slice(-5).map(c=>[c.title,c.url,trimText(c.body,310)])),
 ].filter(Boolean).join('\n');
 if(parts.length>11100)throw Error('所选摘录、表格和选段较长，请先减少参考材料。');
 const channel=editionChannel(action)??extras.channel;
 const reuse=extras.decision?.reuse??usesLastAnswer(question);
 const complete=studio.turns.filter(t=>!t.workspace&&t.result&&!t.error&&!t.stopped&&!t.dismissed&&!missedContinuation(t));
 // A direct follow-up may cite the last check while its evidence is current.
 // Keep these opinions out of unrelated work and durable project memory.
 const last=complete.at(-1);
 const followCheck=reuse&&last?.impact&&last.impact.stamp===documentImpact(note,dir).stamp;
 const replies=complete.filter(t=>(!t.memoryOmitted||followCheck&&t===last)&&turnScope(t,studio)===scopeKey(owner)&&
   (!t.work||t.work.refs.every(k=>refs.some(r=>r.key===k))));
 const prior=reuse&&replies.at(-1)===complete.at(-1)?replies.at(-1):undefined;
 // A visible edit can precede autosave. Once adopted, the current paper wins.
 const offer=prior&&!studio.work.adopted?.[prior.id]?(extras.preview?.id===prior.id?extras.preview:prior.work?.offer):undefined;
 const onlyDraft=!!(isEdition(action)&&offer?.edition&&!usesNoteBody(question));
 const history=localEdit?[]:replies.filter(t=>!channel||!turnChannel(t)||turnChannel(t)===channel||t===prior).slice(-5).reverse().map(t=>{
   const result=t.result!;
   const content=t===prior&&offer?.edition&&[offer.data,...offer.additional||[]].map(b=>
     [b.text,...b.items||[],...(b.cells||[]).map(row=>row.join(' | '))].join('\n')).join('\n');
   const answer=result.work?.answer||result.shape.answer;
   const priorText=t===prior&&outlineStage(t.methodPlan?.stage)?outlineExcerpt(trimText(answer,answer.length),3000):trimText(answer,820);
   const request=t.memoryInput&&t.question.length>340?conversationExcerpt(t.question,340):trimText(t.question,340);
   return JSON.stringify([request,content?trimText(content,3000):priorText,result.shape.sources.slice(0,7).map(([,t,u])=>[t,u])]);
 });
 const max=12000-(extras.referenceChars||0);
 if(parts.length>max)throw Error('引用和参考材料过长，请缩短选段或减少参考材料。');
 const data=[parts,onlyDraft?'根据上一版草稿改写。':'已有小节 '+paper.blocks.filter(b=>b.type==='h').map(b=>b.text).join(' / ').slice(0,370)];
 const remainingRoom=()=>Math.max(0,max-50-data.join('\n').length);
 let remaining=remainingRoom();
 if(!localEdit&&!onlyDraft&&!noteAction&&remaining>1800){
   const earlier=priorRequirements(replies.slice(0,-5).filter(t=>t.memoryInput&&!t.direct&&!t.memoryOmitted&&!t.dismissed&&
     !t.reference&&!t.imageCount&&!t.media&&!t.impact&&!t.originalId&&t.feedback!=='down'&&!t.work?.refs?.length&&!t.work?.remarks?.length&&
     !t.work?.feedback&&!t.work?.guided&&t.work?.action!=='review'&&(!channel||!turnChannel(t)||turnChannel(t)===channel)));
   if(earlier){data.push(earlier);remaining=remainingRoom()}
 }
 const inherited=studio.work.sourceNote;
 if(isEdition(action)&&inherited?.links?.length){
   const links=inherited.links.map((l,i)=>JSON.stringify([i+1,l.title,l.url]));
   let room=Math.min(2860,Math.floor(remaining*.43));
   const included=[];
   for(const line of links){if(line.length>room)break;room-=line.length+1;included.push(line)}
   if(included.length){
     data.push('来自已选原稿的公开资料。逐一核对，沿用事实时将对应原页加入本次 sources，按新稿顺序重新编号。不要沿用未核实的数字和图注。',...included);
     remaining=remainingRoom();
   }
 }
 if(!localEdit&&!onlyDraft){
   const evidence=photoContext(replies,question,Math.min(5400,Math.floor(remaining*.55)));
   if(evidence){data.push(evidence);remaining=remainingRoom()}
 }
 const recent=history.join('\n');
 if(recent&&remaining>60){
   const room=noteAction?Math.max(0,remaining-8020):remaining;
   if(room>60)data.push('往轮讨论，最近一轮在前 '+recent.slice(0,Math.min(4200,Math.floor(room*.63))));
   remaining=remainingRoom();
 }
 let excerpt:string|undefined;
 if(!localEdit&&!onlyDraft){
   const {reading,text}=readForTurn(paper,note.body,remaining,quote);
   if(noteAction&&!text)throw Error(reading.total?'正文没有足够的可用空间，请减少引用或选段后再试。':'请先在右侧写下正文。');
   if(reading.total)selection.reading=reading;
   excerpt=text;
   data.push((reading.partial?'正在编辑的正文（节选，未提供的内容不能作为依据） ':'正在编辑的正文 ')+text);
 }
 return {noteId:note.id,cardTarget:target,scope:owner,selection,context:data.join('\n').slice(0,max),requiredContextChars:parts.length,options,paper,question,excerpt};
}
function retainedEdit(base:WorkBlock,proposal:WorkBlock,q:string){
 if(!/加.{0,4}列|增加一列|添加列|补一列|新增.{0,6}维度/.test(q)||!base.cells||!proposal.cells)return proposal;
 const [labels,...before]=base.cells,[newLabels,...after]=proposal.cells;
 if(after.length!==before.length||newLabels.length<=labels.length)return proposal;
 const additions=newLabels.flatMap((l,i)=>!labels.includes(l)?[i]:[]);
 const columns=additions.length===newLabels.length-labels.length?additions:newLabels.slice(labels.length).map((_,i)=>labels.length+i);
 if(before.some(r=>!r[0]||after.filter(a=>a[0]===r[0]).length!==1))return proposal;
 // When the assistant changes row order, the evidence must follow the same
 // identity as the new cells. Keep earlier citations unless they were superseded.
 const locations=after.map(row=>before.findIndex(r=>r[0]===row[0])+1);
 const remapped=proposal.sources?.map(l=>({...l,row:l.row?locations[l.row-1]||undefined:undefined}))||[];
 const sources=[...remapped,...(base.sources||[]).filter(l=>!remapped.some(v=>v.url===l.url))].slice(0,10);
 return {...proposal,sources,cells:base.cells.map((r,index)=>{
   const row=index===0?newLabels:after.find(a=>a[0]===r[0])!;
   return [...r,...columns.map(j=>row[j])];
 })};
}

export function makeOffer(input:WorkInput,result:WorkAnswer,turnId:string):WorkOffer|undefined{
 const {question,paper,options,selection:{action,cursor,quote,base,owner}}=input;
 if(input.selection.noteAction==='questions')return;
 if(input.selection.noteAction==='organize'){
   const table=result.blocks.find(row=>row.type==='matrix');
   if(!table){result.issue||='这次没有可编辑的表格，已保留回答。可以重新梳理。';return}
   return {id:turnId,data:table,owner,to:{after:'',label:'文末'}};
 }
 if(input.cardTarget&&input.noteId&&result.changes?.length){
   const offer=cardFieldOffer(input.cardTarget,paper.blocks,result,turnId,input.noteId,input.selection.revision!,owner);
   if(!offer)result.issue||='未能核对卡片中的改动位置，原文已保留。';
   return offer;
 }
 const [b,...rest]=result.blocks;
 if(action==='review'){
   const changes=matchingChanges(input.selection.remarks||[],result);
   if(!changes?.length){result.issue='回复未能逐条对应标记，原文已保留。请重试。';return}
   return {id:turnId,data:newBlock('p',changes.length+' 处修改建议'),changes,owner,
     to:{label:'逐处核对',after:changes[0].quote.id}};
 }
 if(isEdition(action)){
   if(action==='study'&&input.selection.research?.phase!=='write')return;
   if(result.issue||!b||!result.blocks.some(x=>x.type==='h')||!result.blocks.some(x=>x.type==='p')){
     result.issue||='未收到完整初稿，原文已保留。可以补充要求再试。';return;
   }
   const title=result.title||paper.title;
   return {id:turnId,data:b,additional:rest,owner,edition:{kind:action,turn:turnId,lens:input.selection.lens,title,revision:input.selection.revision!},
     to:{label:editionNames[action]+' · 整篇预览',after:''}};
 }
 if(action==='progress'){
   const text=quote?.range||question.trim();
   if(text.length>2000)throw Error('请分次记录，每次最多 2000 字。');
   const data=newBlock('progress',text),parts=matchUpdates(result.updates,text,options,input.scope);
   // Manual recording has its own local editor. An assistant suggestion is
   // actionable only when it refers to an actual task in this request.
   if(!parts.some(part=>part.task))return;
   return {id:turnId,data,parts,owner,fromBody:quote,matched:text,sync:parts.some(p=>p.selected),alsoBody:!quote,
     to:recommend(paper,data,question,cursor,quote,result.section)};
 }
 if(!b)return;
 let data=b,additional=rest;
 if((b.type==='photo'||b.type==='illustration')&&b.images){
   data={...b,images:result.blocks.filter(x=>x.type===b.type).flatMap(x=>x.images||[]),gallery:[0]};additional=[];
 }
 let to=recommend(paper,data,question,cursor,quote,result.section);
 if(action==='rewrite'&&quote&&b.type==='p'){
   to={label:'替换当前选段',after:quote.id,replace:quote,
     ...input.noteId&&{original:{noteId:input.noteId,revision:input.selection.revision!}}};
   additional=[];
 }else if(data.type==='matrix'&&base&&(!result.target||result.target===base.id)){
   to={after:base.id,existing:base,label:'更新原表'};
   data=retainedEdit(base,data,question);
   if(base.chart&&!data.chart&&data.cells?.[0].length===2)data={...data,chart:base.chart};
   if(!data.sources?.length)data={...data,sources:base.sources};
   const field=input.noteId&&!additional.length&&matrixField(base,data,input.noteId,input.selection.revision!);
   if(field)return {id:turnId,owner,data,to:{...to,field}};
 }
 return {id:turnId,data,...to.replace&&{owner},additional:additional.length?additional:undefined,to};
}
export function turnOffer(t:StudioTurn,p:Paper):WorkOffer|undefined{
 if(t.work?.research&&t.work.research.phase!=='write')return;
 if(t.page||t.impact||t.work?.noteAction==='questions'||discussionStage(t.methodPlan?.stage)||t.result?.clarification||t.workspace&&!t.workspaceContent)return;
 const result=t.result;
 if(!result)return;
 if(t.work?.offer)return t.work.offer;
 if(t.work?.action==='progress'||t.work?.action==='review'||isEdition(t.work?.action)||result.work?.issue)return;
 const answer=result.work?.answer||result.shape.answer;
 if(!answer.trim())return;
 const data=newBlock('p',answer,{id:t.id});
 return {id:t.id,data,to:recommend(p,data,t.question,t.work?.cursor,t.work?.quote,result.work?.section)};
}
