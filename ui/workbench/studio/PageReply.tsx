
import {useLayoutEffect,useMemo,type ReactNode} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {outlinePages,pageLabel,pageTarget,type PageOrigin} from '../../../src/data/notePages';
import {numberedPages} from '../../../src/data/presentationOutline';
import {draftOutline,proposedPage,sameOrigin} from '../../../src/data/slideDraft';
import {useSource} from './PageDialogs';
import {resultParts} from '../../../src/data/noteResultExcerpts';
import {replyGraphics} from '../../../src/data/pageGraphics';
import {usePageBook} from './useNotePages';
import {useSidebar} from './StudioInspector';

export function usePageComposer(fill:(text:string)=>void){
  const book=usePageBook();
  useLayoutEffect(()=>{
    if(!book?.enabled)return;
    book.compose.current=fill;
    return ()=>{book.compose.current=undefined};
  });
  return book?.enabled?book:undefined;
}
export function PagePrompt(){
  const book=usePageBook();
  if(!book?.enabled||!book.pages.length)return null;
  return <button type="button" className="qnp-target" title="选择本轮讨论的页面" aria-haspopup="dialog"
    onClick={()=>book.open({kind:'manage'})}><Icon name="document" size={13}/>
    <span>{book.page?pageLabel(book.index+1)+' · '+book.page.title:'主笔记'}</span><Icon name="chevron-down" size={12}/></button>;
}

export function TurnPage({turn}:{turn:StudioTurn}){
  const book=usePageBook();
  if(!book?.enabled||!turn.page)return null;
  const index=book.pages.findIndex(p=>p.id===turn.page?.id);
  const page=book.pages[index],old=page&&page.version!==turn.page.version;
  return <button type="button" className="qnp-turn" onClick={()=>page?void book.jump(page.id):book.open({kind:'manage'})}
    title={page?'回到 '+page.title:'页面已删除'}>
    <Icon name="document" size={12}/>{page?pageLabel(index+1)+' · '+page.title+(old?' · 页已更新':''):'原第 '+turn.page.number+' 页 · 已删除'}
  </button>;
}

// Once filed, a long reply becomes the navigation for its own pages.
// Keep the unmodified answer in its original selection/annotation boundary.
export function OutlineAnswer({turn,children}:{turn:StudioTurn;children:ReactNode}){
  const book=usePageBook();
  if(!book?.enabled||turn.page||!turn.result||turn.stopped||turn.dismissed||turn.feedback==='down')return <>{children}</>;
  const from={turnId:turn.id};
  if(!book.pages.some(page=>page.outlineNumber&&sameOrigin(page.from,from)))return <>{children}</>;
  // This is a live index. Manual inserts and moves use the same numbers as the tabs.
  const pages=book.pages;
  return <div className="qnp-summary">
    <details className="qnp-original">
      <summary><strong>逐页大纲 · {pages.length} 页</strong><span>原文</span><Icon name="chevron-down" size={13}/></summary>
      {children}
      <PageReply text={turn.result.work?.answer||turn.result.shape.answer} from={from} original/>
    </details>
    <div role="group" aria-label="大纲页码">
      {pages.map((page,i)=><button key={page.id} type="button" aria-current={book.page?.id===page.id?'page':undefined}
        title={page.title} onClick={()=>void book.jump(page.id)}>
        <small>{String(i+1).padStart(2,'0')}</small><span>{page.title}</span>
      </button>)}
    </div>
  </div>;
}

export function PageReply({text,from,original}:{text:string;from:PageOrigin;original?:boolean}){
  const book=usePageBook(),side=useSidebar(),verify=useSource();
  const compact='turnId' in from&&!!book?.pages.some(page=>page.outlineNumber&&sameOrigin(page.from,from));
  const inIndex=compact&&!original;
  const details=useMemo(()=>{
    if(!text||!book?.enabled||inIndex)return;
    const graphic=replyGraphics(text,'回复中的图形')[0];
    const count=numberedPages(text).length;
    return {graphic,count,outline:count>1||!count&&/大纲|纲要|提纲/.test(text)&&outlinePages(text).length>1,
      paragraphs:resultParts(text).some(p=>!graphic||!p.text.includes(graphic.source))};
  },[text,book?.enabled,inIndex]);
  if(!details||!book?.enabled||!side)return null;
  const turn='turnId' in from?book.note.studio?.turns.find(t=>t.id===from.turnId):undefined;
  const source=turn?.page;
  const proposal=turn&&source&&book.page?.id===source.id?proposedPage(book.note,turn):undefined;
  const linked=book.pages.filter(page=>sameOrigin(page.from,from));
  const related=book.note.pageBook?.items.some(page=>sameOrigin(page.from,from));
  const destination=source?book.pages.findIndex(p=>p.id===source.id):book.index;
  const label=proposal?'采用'+pageLabel(destination+1):destination>=0?'摘到'+pageLabel(destination+1):source?'恢复原页':'摘到正文';
  async function act(choose:'use'|'outline'){
    const saved=await book!.flush();
    if(choose==='outline'){
      if(related){
        if(linked.length)book!.display(linked[0].id);
        else book!.open({kind:'manage'});
        return;
      }
      const op=draftOutline(saved,text,from,'create');
      if(op){
        await book!.apply(op,undefined,await verify(saved,from,text));
        book!.display(op.entries[0].id);
      }else book!.open({kind:'outline',text,from});
      return;
    }
    if(proposal&&source&&book!.page){
      const check=await verify(saved,from,text);
      const previous=book!.page;
      const updated=await book!.apply({kind:'edit',id:source.id,value:proposal},source,check);
      book!.remember({id:previous.id,title:previous.title,body:previous.body,version:pageTarget(updated,previous.id).version});
      return;
    }
    if(source&&destination<0){book!.open({kind:'manage'});return}
    const id=source?.id??book!.page?.id;
    const target=id?pageTarget(saved,id):undefined;
    if(target&&target.id!==book!.page?.id)book!.display(target.id);
    if(!target&&!side!.editing)side!.edit();
    book!.open({kind:'use',text,from,target});
  }
  return <>
    {details.outline&&!compact&&<button className="qnp-action" type="button" onClick={()=>void act('outline').catch(book.fail)}>
      <Icon name={related?'document':'add-square'} size={14}/>
      {related?linked.length?'查看 '+linked.length+' 页':'恢复页面':details.count>1?'按大纲建 '+details.count+' 页':'按大纲建页'}</button>}
    {details.graphic&&<button className="qnp-action" type="button"
      onClick={()=>book.open({kind:'graphics',initial:details.graphic})}><Icon name="picture" size={14}/>选用图形</button>}
    {details.paragraphs&&(book.page||'turnId' in from)&&<button className="qnp-action" type="button"
      onClick={()=>void act('use').catch(book.fail)}><Icon name={proposal?'check':'plus'} size={14}/>{label}</button>}
  </>;
}
