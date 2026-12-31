import type {KnowledgeNote} from './knowledgeNotes';
import type {NotePage,PageBook,PageOrigin,PageSeed} from './notePages';

// A title carried over from the preview marks an explicit edit before filing.
type Draft=PageSeed&Pick<NotePage,'slide'|'outlineTitle'>;
type Entry=Draft&{id:string;outlineNumber:number};
export type OutlineEdit={kind:'outline';entries:Entry[];from?:PageOrigin;version:number;repair?:boolean};
export const outlineOwner=(book?:Pick<PageBook,'items'|'outline'>)=>book?.outline!==undefined?book.outline:
  book?.items.find(p=>p.outlineNumber&&!p.hidden)?.from;

export function sameOrigin(a:PageOrigin|null|undefined,b:PageOrigin){
  return !!a&&('turnId' in b?'turnId' in a&&a.turnId===b.turnId:
    'receiptId' in a&&a.receiptId===b.receiptId&&a.projectId===b.projectId&&a.taskId===b.taskId);
}

export function canRevise(book?:PageBook){
  if(!book?.items.length)return true;
  // Older, unnumbered imports and PowerPoint attachments need a deliberate
  // update. Never interpret an arbitrary group of handwritten tabs as a deck.
  if(book.items.some(p=>p.slide)||!book.items.some(p=>p.outlineNumber&&!p.hidden))return false;
  const owner=outlineOwner(book);
  return book.items.every(p=>protectedPage(p)||p.outlineNumber&&
    (owner?sameOrigin(p.from,owner):book.outline===null&&p.authored==='outline'&&!p.from));
}

function protectedPage(p:NotePage){
  // A pre-migration page with more than one revision may have been typed by
  // hand. Without evidence, keep it. Pinning a picture also protects its copy.
  return p.hidden||p.graphics?.length||p.authored==='edit'||p.authored==='insert'||!p.authored&&p.version>1;
}

const key=(s:string)=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,'');
const sameTopic=(p:NotePage,title:string)=>key(p.title)===key(title)||!!p.outlineTitle&&key(p.outlineTitle)===key(title);

// Match titles across the entire outline *before* using the remaining slots.
// This is important when a new opening is inserted or two slides swap places.
// A duplicate title can own at most one incoming row.
export function planOutline(note:KnowledgeNote,drafts:Draft[],from?:PageOrigin):OutlineEdit{
  const book=note.pageBook;
  const old=book?.items??[];
  const used=new Set<string>();
  const matches=drafts.map(({title,outlineTitle},index)=>{
    const candidates=old.filter(p=>!used.has(p.id)&&sameTopic(p,outlineTitle||title));
    // With repeated chapter names, reuse the prior slot before considering
    // another copy that happens to come first in the user's display order.
    const match=candidates.find(p=>p.outlineNumber===index+1)??
      candidates.find(p=>!p.hidden&&protectedPage(p))??candidates.find(p=>!p.hidden)??candidates[0];
    if(match)used.add(match.id);
    return match;
  });
  const managed=old.filter(p=>p.authored!=='insert'&&!p.hidden);
  const entries=drafts.map(({title,body,slide,outlineTitle},i)=>{
    const fallback=managed.find(p=>!used.has(p.id)&&(p.outlineNumber??p.slide?.number)===i+1)??managed[i];
    const slot=fallback&&!used.has(fallback.id)&&(!protectedPage(fallback)||
      fallback.outlineNumber===i+1&&managed.length===drafts.length);
    const prior=matches[i]??(slot?fallback:undefined);
    if(prior)used.add(prior.id);
    return {title:title.trim(),body,outlineNumber:i+1,id:prior?.id??crypto.randomUUID(),
      ...slide&&{slide},...outlineTitle&&{outlineTitle}};
  });
  return {kind:'outline',entries,from,version:book?.version??0};
}

// Add missing rows immediately after the nearest preceding surviving page.
// This keeps a manually inserted note in place even when a chapter disappears.
function withMissing(primary:NotePage[],secondary:NotePage[]){
  const ids=new Set(primary.map(p=>p.id));
  const after=new Map<string,NotePage[]>();
  let anchor='';
  for(const p of secondary){
    if(ids.has(p.id)){anchor=p.id;continue}
    if(!after.has(anchor))after.set(anchor,[]);
    after.get(anchor)!.push(p);
  }
  return [...after.get('')??[],...primary.flatMap(p=>[p,...after.get(p.id)??[]])];
}

export function reviseOutline(before:PageBook,op:OutlineEdit,at:string):PageBook{
  const old=new Map(before.items.map(p=>[p.id,p]));
  const incoming=op.entries.map((entry):NotePage=>{
    const prior=old.get(entry.id);
    if(prior&&protectedPage(prior)){
      return {...prior,outlineNumber:entry.outlineNumber,
        ...!sameTopic(prior,entry.outlineTitle||entry.title)&&{outlineTitle:entry.outlineTitle||entry.title},
        ...op.repair&&{authored:'edit' as const}};
    }
    const body=entry.body||(!entry.outlineTitle&&!entry.slide&&prior&&sameTopic(prior,entry.title)?prior.body:'');
    const changed=!prior||prior.body!==body||prior.title!==entry.title||
      JSON.stringify(prior.slide)!==JSON.stringify(entry.slide);
    return {...entry,body,...op.from&&{from:op.from},authored:entry.outlineTitle?'edit':'outline',
      version:(prior?.version??0)+Number(changed),updatedAt:changed?at:prior!.updatedAt};
  });
  const next=new Map(incoming.map(p=>[p.id,p]));
  const numbered=before.items.flatMap(p=>p.outlineNumber?[p.outlineNumber]:[]);
  const moved=new Set(numbered).size===numbered.length&&numbered.some((n,i)=>i>0&&n<numbered[i-1]);
  const kept=before.items.flatMap((p):NotePage[]=>{
    const active=next.get(p.id);
    if(active)return [active];
    if(!protectedPage(p))return [];
    if(!p.outlineNumber)return [p];
    // A kept page outside the new outline may no longer claim its old
    // number. Otherwise a later upload mistakes two P03s for a legacy stack
    // and resets the author's drag order. Keep its title for a later match.
    const prior={...p,outlineTitle:p.outlineTitle||p.title};
    delete prior.outlineNumber;
    if(prior.authored!=='insert')prior.authored='edit';
    return [prior];
  });
  const items=moved?withMissing(kept,incoming):withMissing(incoming,kept);
  const outline=op.from??null;
  if((outline?sameOrigin(before.outline,outline):before.outline===null)&&
    JSON.stringify(items)===JSON.stringify(before.items))return before;
  return {...before,items,outline,version:before.version+1,
    ...before.items.length&&{previousOutline:{items:before.items,outline:before.outline}}};
}
