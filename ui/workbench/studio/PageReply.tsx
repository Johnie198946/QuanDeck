
import {useLayoutEffect,useMemo} from 'react';
import {Icon} from '../../../src/components/ui/Icon';
import type {StudioTurn} from '../../../src/data/travelStudio';
import {outlinePages,pageLabel,pageTarget,type PageOrigin} from '../../../src/data/notePages';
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
    title={page?'回到 '+page.title:'页面已收起'}>
    <Icon name="document" size={12}/>{page?pageLabel(index+1)+' · '+page.title+(old?' · 页已更新':''):'原第 '+turn.page.number+' 页 · 已收起'}
  </button>;
}

export function PageReply({text,from}:{text:string;from:PageOrigin}){
  const book=usePageBook(),side=useSidebar();
  const details=useMemo(()=>{
    if(!text||!book?.enabled)return;
    const graphic=replyGraphics(text,'回复中的图形')[0];
    return {graphic,outline:outlinePages(text).length>1,
      paragraphs:resultParts(text).some(p=>!graphic||!p.text.includes(graphic.source))};
  },[text,book?.enabled]);
  if(!details||!book?.enabled||!side)return null;
  const source='turnId' in from?book.note.studio?.turns.find(t=>t.id===from.turnId)?.page:undefined;
  const destination=source?book.pages.findIndex(p=>p.id===source.id):book.index;
  const label=destination>=0?'摘到'+pageLabel(destination+1):source?'恢复原页':'摘到正文';
  async function act(choose:'use'|'outline'){
    const saved=await book!.flush();
    if(choose==='outline'){book!.open({kind:'outline',text,from});return}
    if(source&&destination<0){book!.open({kind:'manage'});return}
    const id=source?.id??book!.page?.id;
    const target=id?pageTarget(saved,id):undefined;
    if(target&&target.id!==book!.page?.id)book!.display(target.id);
    if(!target&&!side!.editing)side!.edit();
    book!.open({kind:'use',text,from,target});
  }
  return <>
    {details.outline&&<button className="qnp-action" type="button" onClick={()=>void act('outline').catch(book.fail)}>
      <Icon name="add-square" size={14}/>按大纲建页</button>}
    {details.graphic&&<button className="qnp-action" type="button"
      onClick={()=>book.open({kind:'graphics',initial:details.graphic})}><Icon name="picture" size={14}/>选用图形</button>}
    {details.paragraphs&&(book.page||'turnId' in from)&&<button className="qnp-action" type="button"
      onClick={()=>void act('use').catch(book.fail)}><Icon name="plus" size={14}/>{label}</button>}
  </>;
}
