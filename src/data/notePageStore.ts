
import type {KnowledgeNote} from './knowledgeNotes';
import {mutateKnowledge,readKnowledge} from './knowledgeStore';
import {scopeKey} from './workNote';
import {notePages,type NotePage,type PageBook,type PageGraphic,type PageOrigin,type PageSeed} from './notePages';
import {reviseOutline,type OutlineEdit} from './outlineRevision';
import {pageGraphic} from './pageGraphics';

type PageEdit=
  |{kind:'create';entries:(PageSeed&Pick<NotePage,'id'|'slide'>)[];from?:PageOrigin;after?:string}
  |OutlineEdit
  |{kind:'undoOutline'}
  |{kind:'edit';id:string;value:PageSeed;from?:PageOrigin}
  |{kind:'hide'|'restore';id:string}
  |{kind:'move';id:string;by:number}
  |{kind:'collect';graphics:PageGraphic[]}
  |{kind:'pin';id?:string;graphic:PageGraphic;diagram?:boolean}
  |{kind:'unpin';id?:string;graphicId:string}
  |{kind:'forget';graphicId:string};
const conflict='笔记页面已在别处更新。请核对新版，当前输入已保留。';
function validate(value:PageSeed){
  if(!value.title.trim()||/[\r\n]/u.test(value.title)||value.title.length>180)
    throw Error('请为每页写一个 180 字以内的单行标题。');
  if(value.body.length>100000)throw Error('单页超过 10 万字，请拆分后保存。');
}
function collect(book:PageBook,items:PageGraphic[]){
  const graphics=new Map(book.graphics?.map(g=>[g.id,g]));
  const before=graphics.size;
  for(const item of items){
    const graphic=pageGraphic(item.source,item.name);
    if(!graphic||graphic.id!==item.id)throw Error('只能使用独立静态 SVG。');
    if(!graphics.has(graphic.id))graphics.set(graphic.id,graphic);
  }
  if(graphics.size===before)return;
  book.graphics=[...graphics.values()];
  if(book.graphics.reduce((n,g)=>n+g.source.length,0)>8*1024*1024)throw Error('本篇 SVG 已超过 8 MB，请先移除不用的素材。');
  return true;
}

export function pageBookEdit(note:KnowledgeNote,source:KnowledgeNote,op:PageEdit,at:string):PageBook{
  if(source.id!==note.id||note.archivedAt||note.studio?.kind==='travel'||note.specProjectId||
    scopeKey(source.studio?.work?.owner)!==scopeKey(note.studio?.work?.owner)||
    (source.studio?.membershipRevision??0)!==(note.studio?.membershipRevision??0))throw Error('笔记归属有变化，请重新打开。');
  const before:PageBook=note.pageBook??{version:0,items:[]};
  const current='id' in op&&op.id?before.items.find(p=>p.id===op.id):undefined;
  if('id' in op&&op.id&&(!current||current.version!==source.pageBook?.items.find(p=>p.id===op.id)?.version||
      current.hidden&&op.kind!=='restore'))throw Error(conflict);
  // A change in a different page does not discard an unrelated typing draft.
  if((!current||op.kind!=='edit')&&before.version!==(source.pageBook?.version??0))throw Error(conflict);
  const book={...before,items:[...before.items]};
  // Undo is valid only for the exact book that the outline transaction wrote.
  // The first subsequent edit ends that step. No stale undo can erase typing.
  delete book.previousOutline;
  if(op.kind==='outline'){
    const ids=new Set(op.entries.map(p=>p.id));
    if(before.version!==op.version||!op.entries.length||op.entries.length!==ids.size||
      !op.from&&note.revision!==source.revision)throw Error(conflict);
    op.entries.forEach((entry,i)=>{
      validate(entry);
      if(!entry.id||entry.outlineNumber!==i+1)throw Error(conflict);
    });
    return reviseOutline(before,op,at);
  }else if(op.kind==='undoOutline'){
    const prior=before.previousOutline;
    if(!prior)throw Error(conflict);
    const versions=new Map(before.items.map(p=>[p.id,p.version]));
    // Bumping versions invalidates replies to the replaced text. Preserve
    // authorship explicitly so that undo itself never looks like manual typing.
    book.items=prior.items.map(p=>({...p,authored:p.authored??(p.version===1?'outline':'edit'),
      updatedAt:at,version:1+Math.max(p.version,versions.get(p.id)??0)}));
    if(prior.outline===undefined)delete book.outline;
    else book.outline=prior.outline;
  }else if(op.kind==='create'){
    const ids=new Set(book.items.map(p=>p.id));
    if(!op.entries.length)throw Error('请至少选择一页。');
    if(!op.from&&note.revision!==source.revision)throw Error('主笔记已变化，请重新确认要创建的页面。');
    let atIndex=op.after?book.items.findIndex(p=>p.id===op.after&&!p.hidden)+1:book.items.length;
    if(op.after&&!atIndex)throw Error(conflict);
    for(const entry of op.entries){
      validate(entry);
      if(!entry.id||ids.has(entry.id))throw Error('这一页已存在。');
      ids.add(entry.id);
      book.items.splice(atIndex++,0,{...entry,title:entry.title.trim(),version:1,updatedAt:at,
        ...op.from?{from:op.from}:op.entries.length===1?{authored:'insert' as const}:{}});
    }
  }else if(op.kind==='move'){
    const pages=notePages(note);
    const start=pages.indexOf(current!),end=start+op.by;
    if(!op.by||!Number.isInteger(end)||start<0||end<0||end>=pages.length)return before;
    pages.splice(end,0,...pages.splice(start,1));
    // One atomic drop. Retain deleted slots and all original page identities.
    let visible=0;
    book.items=book.items.map(p=>p.hidden?p:pages[visible++]);
  }else if(op.kind==='collect'){
    if(!collect(book,op.graphics))return before;
  }else if(op.kind==='forget'){
    if(book.items.some(p=>p.graphics?.includes(op.graphicId))||book.mainGraphics?.includes(op.graphicId))
      throw Error('还有页面在使用这张图，请先在页面中移除。');
    book.graphics=book.graphics?.filter(g=>g.id!==op.graphicId);
  }else{
    const next=current&&{...current};
    if(op.kind==='edit'){
      validate(op.value);
      if(current?.title===op.value.title&&current.body===op.value.body)return before;
      if(current?.outlineNumber&&current.title!==op.value.title)next!.outlineTitle??=current.title;
      next!.authored=current?.authored==='insert'?'insert':'edit';
      Object.assign(next!,{title:op.value.title,body:op.value.body,...!current?.slide&&!current?.outlineNumber&&!current?.outlineTitle&&op.from&&{from:op.from}});
    }else if(op.kind==='hide'||op.kind==='restore'){
      if(op.kind==='restore')delete next!.hidden;
      else next!.hidden=true;
    }else if(op.kind==='pin'||op.kind==='unpin'){
      const ids=(next?next.graphics:book.mainGraphics)??[];
      let changed=ids;
      if(op.kind==='pin'){
        collect(book,[op.graphic]);
        if(ids.includes(op.graphic.id))return before;
        if(next&&op.diagram){
          const prior=next.diagram;
          changed=prior&&ids.includes(prior)?ids.map(id=>id===prior?op.graphic.id:id):[...ids,op.graphic.id];
          next.diagram=op.graphic.id;
        }else changed=[...ids,op.graphic.id];
      }else{
        changed=ids.filter(id=>id!==op.graphicId);
        if(next?.diagram===op.graphicId)delete next.diagram;
      }
      if(next)next.graphics=changed;
      else book.mainGraphics=changed;
    }
    if(next&&current)
      book.items[book.items.indexOf(current)]={...next,version:current.version+1,updatedAt:at};
  }
  book.version++;
  return book;
}

export async function changeNotePages(source:KnowledgeNote,op:PageEdit,verify?:(current:KnowledgeNote)=>void){
  const at=new Date().toISOString();
  const saved=await mutateKnowledge(library=>{
    const note=library.notes.find(n=>n.id===source.id&&!n.archivedAt);
    if(!note||library.deletedNoteIds?.includes(source.id))throw Error('原笔记已移除。');
    verify?.(note);
    const book=pageBookEdit(note,source,op,at);
    if(book!==note.pageBook){note.pageBook=book;note.updatedAt=at}
  },source.id);
  const expected=saved.notes.find(n=>n.id===source.id)!;
  const actual=(await readKnowledge()).notes.find(n=>n.id===source.id&&!n.archivedAt);
  if(!actual||actual.pageBook?.version!==expected.pageBook?.version||
      JSON.stringify(actual.pageBook)!==JSON.stringify(expected.pageBook))throw Error('未能核对保存结果。请回到笔记检查，避免重复插入。');
  return actual;
}
