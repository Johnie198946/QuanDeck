import { publicImageLink } from './publicImageLink';

// The Agent composes data, never executable markup. Layout names describe only
// individual blocks. Neither the card title nor the sequence is a template id.
export const cardParts=['paragraph','numbers','matrix','columns','timeline','checklist','route','quote','flight'] as const;
export type PartKind=typeof cardParts[number];
export type CardPart={kind:PartKind; title:string; columns:string[]; rows:string[][]};
export type CardPicture={subject:string;url:string;page:string;credit?:string;license?:string;lic?:string;caption?:string; display?:true};
export type CardMedia={pictures:CardPicture[]; requested?:string[]};
export type CardDesign={
  v:1; title:string; label:string; summary:string; parts:CardPart[];
  references:{title:string;url:string}[]; provider:string; modified?:boolean;
};
export type CardArtifact={design:CardDesign;media?:CardMedia};
export type CardQuery={
  requestId:string; text:string; context?:string; change?:string; prior?:CardDesign;
  mode?:'design'|'pictures'; layout?:string;
};
export type CardReply={requestId:string; raw?:string; media?:CardMedia; design?:CardDesign; provider:string};
export type CardPhase='compose'|'images'|'checking'|'supplement';
export type CardStage={stage:CardPhase; provider:string; count?:number; draft?:CardDesign; media?:CardMedia};
type Data=Record<string,unknown>;
const isData=(a:unknown):a is Data=>typeof a==='object'&&a!==null&&!Array.isArray(a);
const plain=(s:unknown,n=160)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n):typeof s==='number'&&Number.isFinite(s)?String(s):'';
const list=(x:unknown)=>Array.isArray(x)?x:[];
const cleanLink=(url:unknown)=>typeof url==='string'?publicImageLink(url):undefined;
export function readCardMedia(input:unknown):CardMedia|undefined{
 if(!isData(input))return;
 const seen=new Set<string>();
 const pictures=list(input.pictures).slice(0,8).flatMap((p):CardPicture[]=>{
  if(!isData(p))return [];
  const subject=plain(p.subject,70),page=cleanLink(p.page),url=cleanLink(p.url);
  if(!subject||!page||!url||seen.has(url))return [];
  seen.add(url);
  return [{subject,page,url,...p.display===true&&{display:true as const},caption:plain(p.caption,140)||undefined,credit:plain(p.credit,96)||undefined,
    license:cleanLink(p.license),lic:plain(p.lic,64)||undefined}]
 }).slice(0,6);
 const requested=[...new Set(list(input.requested).slice(0,6).map(x=>plain(x,70)).filter(Boolean))];
 return (pictures.length||requested.length)?{pictures,...requested.length&&{requested}}:undefined;
}
function readPart(item:unknown,writing=false):CardPart[] {
 if(!isData(item))return [];
 const kind=cardParts.find(k=>k===item.kind);
 if(!kind)return [];
 const columns=list(item.columns).slice(0,6).map(x=>plain(x,70));
 const rows=list(item.rows).slice(0,14).flatMap(r=>{
   const cells=(Array.isArray(r)?r:[r]).slice(0,6).map(s=>writing&&typeof s==='string'?s.slice(0,2400):plain(s,500));
   if(!writing&&!cells.some(Boolean))return [];
   if(kind==='flight'){
     cells[0]=(cells[0]||'').replace(/\s+/g,'').toUpperCase();
     if(!/^(?=[A-Z0-9]{0,1}[A-Z])[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(cells[0])||cells.length<4)return [];
   }
   return [cells];
 });
 return rows.length?[{kind,title:plain(item.title,80),columns,rows}]:[];
}
export function readCardDesign(value:unknown,writing=false):CardDesign|undefined{
 if(!isData(value)||value.v!==1)return;
 const title=plain(value.title,100);
 const parts=list(value.parts).slice(0,10).flatMap(p=>readPart(p,writing));
 if(!title||!parts.length||JSON.stringify(parts).length>15500)return;
 const seen=new Set<string>();
 const references=list(value.references).slice(0,10).flatMap(ref=>{
   if(!isData(ref))return [];
   const url=cleanLink(ref.url);
   if(!url||seen.has(url))return [];
   seen.add(url);
   return [{title:plain(ref.title,90)||new URL(url).hostname,url}];
 });
 return {v:1,title,label:plain(value.label,32),summary:plain(value.summary,460),parts,references,
    provider:plain(value.provider,32),...value.modified===true&&{modified:true}};
}
export function cardTasks(card:CardDesign) {
 return card.parts.flatMap(p=>p.kind==='checklist'?p.rows.map(r=>r.filter(Boolean).join(' · ')):[]);
}
export function remapChecks(card:CardDesign,previous?:CardDesign,bits=''){
 const queues=new Map<string,string[]>();
 if(previous)cardTasks(previous).forEach((task,i)=>queues.set(task,[...(queues.get(task)??[]),bits[i]==='1'?'1':'0']));
 return cardTasks(card).map(k=>queues.get(k)?.shift()||'0').join('');
}
export function designText(card:CardDesign,checks:string,includeSources=true){
 let cursor=0;
 const text=[card.title,card.summary];
 for(const p of card.parts){
   if(p.title)text.push(p.title);
   if(p.columns.length)text.push(p.columns.join(' · '));
   for (const row of p.rows)text.push((p.kind==='checklist'?(checks[cursor++]==='1'?'- [x] ':'- [ ] '):'')+row.filter(Boolean).join(' · '));
 }
 if(includeSources)for(const r of card.references)text.push(r.title+' '+r.url);
 return text.filter(Boolean).join('\n');
}