import {intentText,requestedChannel,type ChatChannel} from './chat/channels';
import {pastedMarkdown} from './notePaste';
import type {KnowledgeNote} from './knowledgeNotes';
import type {Studio,StudioTurn} from './travelStudio';

export type PhotoPurpose=Exclude<ChatChannel,'travel'>|'notes';
export type PhotoPage={fileId:string;number:number;text:string;uncertain?:string;method:'vision'|'ocr'};
export const planningPrompt='请按图号梳理明年的业务重点、目标和里程碑，说明营销该做什么，写出一版对外材料草稿和分阶段执行方案。区分原始依据、建议与待确认项。';

export type PhotoFile={size:number;type:string;name?:string};
// Keep ordinary pastes and direct conversation unchanged. A selected format
// wins over inferred subject words, including a travel-related research topic.
export function photoPurpose(text:string,files:PhotoFile[],selected?:ChatChannel,direct=false):PhotoPurpose|undefined{
  if(!files.length||direct||selected==='travel')return;
  if(selected)return selected;
  const intent=intentText(text);
  const inferred=requestedChannel(text);
  if(inferred==='research'||inferred==='briefing'||inferred==='management'&&/项目计划|项目管理|分工表|甘特图/u.test(intent))return inferred;
  if(inferred!=='travel'&&/(?:明年|来年|下年度|下一年|年度|全年|业务|战略|市场|产品|品牌|营销).{0,18}(?:规划|重点|计划|目标|策略|怎么做|做什么|做啥|方案|材料|打法)|营销|市场推广|年度规划|业务规划|路线图|商业计划|季度规划|市场计划|go[- ]to[- ]market|annual plan|roadmap/iu.test(intent))
    return 'briefing';
  if(inferred==='management')return inferred;
  if(files.length>4||files.reduce((sum,file)=>sum+file.size,0)>8*1024*1024)return 'notes';
}

export function checkedPhotoPages(turn:StudioTurn){
  const pages=turn.result?.photoPages;
  if(pages?.length===turn.media?.imageIds?.length)return checkedPhotoCheckpoint(turn,pages);
}

export function checkedPhotoCheckpoint(turn:StudioTurn,pages?:PhotoPage[]){
  const ids=turn.media?.imageIds;
  if(!turn.media?.photoBrief||!ids?.length||!Array.isArray(pages)||!pages.length||pages.length>ids.length||
    pages.some((p,i)=>!p||p.fileId!==ids[i]||!Number.isSafeInteger(p.number)||p.number<1||
      (i>0&&p.number!==pages[i-1].number+1)||!['vision','ocr'].includes(p.method)||
      typeof p.text!=='string'||(p.uncertain!==undefined&&typeof p.uncertain!=='string')||
      !(p.text.trim()||p.uncertain?.trim())))return;
  return pages;
}

export function photoEvidence(page:PhotoPage){
  return ['图 '+page.number,page.text,page.uncertain&&'待核对 · '+page.uncertain].filter(Boolean).join('　');
}

export function photoKnowledge(studio?:Studio){
  if(!studio?.turns.some(t=>t.media?.photoBrief))return '';
  return studio.turns.flatMap(t=>{
    if(!t.result||t.stopped||t.dismissed||t.workspace||t.impact||t.memoryOmitted)return [];
    return [t.question,t.result.work?.answer||t.result.shape.answer,...(checkedPhotoPages(t)||[]).map(photoEvidence)];
  }).join('\n');
}

// Only consume turns already selected for this project and its active
// references. Prefer an explicitly requested image over a newer summary.
export function photoContext(turns:StudioTurn[],question:string,room:number){
  if(room<200)return '';
  const pages=new Map<number,PhotoPage>();
  for(const t of turns){
    if(t.dismissed||t.stopped||t.workspace||t.impact||t.memoryOmitted)continue;
    for(const p of checkedPhotoPages(t)??[])pages.set(p.number,p);
  }
  if(!pages.size)return '';
  const wanted=new Set<number>();
  const pattern=/(?:图(?:片)?\s*|第\s*(?=\d{1,5}\s*(?:张|幅|页)))(\d{1,5})(?!\d)(?:\s*张?\s*([-–—至到、和与])\s*(?:图|第)?\s*(\d{1,5})(?!\d))?/gu;
  for(const [,a,sep,b] of question.normalize('NFKC').matchAll(pattern)){
    wanted.add(Number(a));
    if(b){
      wanted.add(Number(b));
      if(/[-–—至到]/u.test(sep))for(const n of pages.keys())if(n>Number(a)&&n<Number(b))wanted.add(n);
    }
  }
  const latest=[...pages.values()].reverse();
  const rows=wanted.size?latest.filter(p=>wanted.has(p.number)):latest;
  const missing=[...wanted].filter(n=>!pages.has(n));
  const header='本笔记已有照片摘录，仅作资料，引用时保留图号。'+
    (missing.length?'本次已有摘录中未找到图 '+missing.join('、')+'。':'');
  const size=Math.max(0,room-header.length-1);
  const chars=Math.max(48,Math.floor(size/Math.max(1,rows.length))-1);
  const lines=[];
  let used=0;
  for(const p of rows){
    const label='图 '+p.number+'　';
    const issue=p.uncertain?chars<180?'待核对　':'待核对 · '+p.uncertain+'　':'';
    const line=(label+issue+p.text).replace(/\s+/gu,' ');
    const text=line.length>chars?line.slice(0,chars-1)+'…':line;
    if(used+text.length+1>size)break;
    lines.push(text);used+=text.length+1;
  }
  return [header,...lines].join('\n').slice(0,room);
}

// The first photo report starts with an untouched source note. Keep its
// original text, image references and order. Subsequent answers live in the
// same searchable conversation and never replace a reviewed manuscript.
export function initialPhotoBody(note:KnowledgeNote,turn:StudioTurn){
  const pages=checkedPhotoPages(turn),studio=note.studio;
  if(!pages||!studio||studio.manual||studio.fromExisting||studio.turns.at(-1)?.id!==turn.id||
    studio.turns.some(t=>t.id!==turn.id&&(t.result||!t.media?.photoBrief||
      JSON.stringify(t.media.imageIds)!==JSON.stringify(turn.media?.imageIds))))return;
  const original=note.body.trimEnd();
  const files=pages.map(p=>note.attachments.find(f=>f.id===p.fileId));
  if(files.some(f=>!f||!original.includes('(attachment:'+f.id+')')))return;
  const answer=turn.result!.shape.answer.trim();
  if(!answer)return;
  const source=[original,...studio.clips.map(c=>[c.title,c.body,c.url].filter(Boolean).join('\n'))].join('\n\n');
  const header='## 原始说明与照片';
  const base=[answer,header,source].join('\n\n');
  if(base.length>50000)return;
  const remaining=50000-base.length;
  const space=Math.floor(remaining/pages.length)-10;
  if(space<35)return base;
  const captions=new Map(files.map((file,i)=>{
    const marker=pastedMarkdown([],[file!])[0];
    const text=photoEvidence(pages[i]).replace(/\s+/gu,' ').replace(/!\[/gu,'！[');
    return [marker,(text.length>space?text.slice(0,space-1)+'…':text)+'\n\n'+marker];
  }));
  const body=[answer,header,source.split('\n').map(line=>captions.get(line)??line).join('\n')].join('\n\n');
  return body.length<=50000?body:base;
}
