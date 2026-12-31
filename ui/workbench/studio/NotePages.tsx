
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {documentKey,noteResultFiles} from '../../../src/data/projections/noteResultFiles';
import {InlineAttachmentPreview} from '../../../src/components/runtime/AttachmentPreview';
import {useSidebar} from './StudioInspector';
import {useReducedEffects} from '../../../src/components/ui/useReducedEffects';
import {revealSurface} from '../../../src/components/ui/surfaceMotion';
import {Icon} from '../../../src/components/ui/Icon';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {sessionDraftWriter,sessionValues} from '../../../src/integration/protectedStorage';
import {notePages,pageLabel,type NotePage,type PageSeed} from '../../../src/data/notePages';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {BodyEditor} from './BodyEditor';
import {usePageBook,type PageControls} from './useNotePages';
import {PagePictures} from './PageGraphics';
import './note-pages.css';

export function PageTools({tabs=false}:{tabs?:boolean}){
  const book=usePageBook();
  if(!book?.enabled||(book.pages.length>1||!!book.page)!==tabs)return null;
  const only=book.pages.length===1?book.pages[0]:undefined;
  const initial=!book.note.pageBook?.items.length;
  return <div className="qnp-tools">
    {only&&!book.page&&<button type="button" className="qnp-single" aria-label={'打开子页 '+only.title} title={only.title}
      onClick={()=>void book.jump(only.id,true)}><Icon name="document" size={15}/><span>{only.title}</span></button>}
    {book.deleted&&<button type="button" className="qnp-restore" title={'恢复 '+book.deleted.title} aria-label="撤销删除"
      disabled={book.busy} onClick={()=>void book.changePage('undo',book.deleted?book.deleted.id:undefined)}><Icon name="undo" size={14}/><span>撤销删除</span></button>}
    {only&&book.page&&<button type="button" title="删除本页，可撤销" aria-label="删除第 1 页" disabled={book.busy}
      onClick={()=>void book.changePage('delete',only.id)}><Icon name="close" size={14}/></button>}
    <button type="button" aria-label="新建子页" disabled={book.busy} title={initial?'按大纲或标题建页':book.page?'在本页后插入一页':'在末尾加一页'} aria-haspopup={initial?'dialog':undefined}
      onClick={()=>initial?void book.flush().then(()=>book.open({kind:'add'}),book.fail):void book.changePage('insert')}><Icon name="plus" size={15}/>{!tabs&&!only&&<span>子页</span>}</button>
    {!initial&&<button type="button" title="跳转、排序与恢复页面" aria-label="管理页面" aria-haspopup="dialog"
      onClick={()=>void book.flush().then(()=>book.open({kind:'manage'}),book.fail)}><Icon name="list-bullets" size={16}/></button>}
    <button type="button" aria-label="SVG 素材库" title="SVG 素材库" aria-haspopup="dialog"
      onClick={()=>void book.flush().then(()=>book.open({kind:'graphics'}),book.fail)}><Icon name="picture" size={16}/><span>SVG 素材</span></button>
  </div>;
}

function PageTabs({book}:{book:PageControls}){
  const rail=useRef<HTMLElement>(null);
  const {page,pages,index}=book;
  useLayoutEffect(()=>{
    const el=rail.current;
    if(!el)return;
    const active=el.querySelector<HTMLElement>('[aria-selected=true]');
    if(!active)return;
    const fit=()=>{
      if(!el.clientWidth)return;
      // Keep short decks legible. On longer ones collapse only the other
      // titles, never the current number or the way back to the main note.
      el.toggleAttribute('data-compact',el.clientWidth < 96+pages.length*119);
      const remaining=el.clientWidth-(el.firstElementChild?.clientWidth??0)-pages.length*3;
      const room=remaining-(pages.length-1)*32;
      el.style.setProperty('--active-width',Math.min(192,room>=112?room:Math.min(158,remaining+pages.length*3))+'px');
      if(!page)el.scrollLeft=0;
      else active.scrollIntoView({block:'nearest',inline:'nearest'});
      const box=active.getBoundingClientRect();
      el.style.setProperty('--mark-left',(box.left-el.getBoundingClientRect().left+el.scrollLeft)+'px');
      el.style.setProperty('--mark-width',box.width+'px');
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(el);
    observer.observe(active);
    return ()=>observer.disconnect();
  },[page?.id,index,pages.length]);
  return <div className="qnp-rail">
    <nav className="qnp-tabs" ref={rail} data-segment-motion="off" role="tablist" aria-label="笔记分页"
      onWheel={e=>{
        const el=e.currentTarget;
        if(!e.deltaX&&el.scrollWidth>el.clientWidth)el.scrollLeft+=e.deltaY;
      }}
      onKeyDown={e=>{
        if((e.key==='Delete'||e.key==='Backspace')&&page&&(e.target as HTMLElement).getAttribute('role')==='tab'){e.preventDefault();if(!e.repeat)void book.changePage('delete',page.id);return}
        const n=pages.length+1;
        if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();
        const i=e.key==='Home'?0:e.key==='End'?n-1:(index+1+(e.key==='ArrowLeft'?-1:1)+n)%n;
        void book.jump(pages[i-1]?.id,true);
      }}>
      <button type="button" role="tab" id="qnp-tab-main" aria-selected={!page} tabIndex={page?-1:0} aria-controls="qnp-main"
        onClick={()=>void book.jump()}><Icon name="document" size={14}/>主笔记</button>
      {pages.map((p,i)=><div role="presentation" className="qnp-tab" data-active={i===index||undefined} key={p.id}>
        <button type="button" role="tab" id={'qnp-tab-'+p.id} tabIndex={index===i?0:-1}
        aria-selected={index===i} aria-controls={index===i?'qnp-current':undefined} aria-label={pageLabel(i+1)+' · '+p.title}
        title={p.title} onClick={()=>void book.jump(p.id)}>
        <small>{String(i+1).padStart(2,'0')}</small><span>{p.title.split(/[：｜]|\s[|—]\s/u,1)[0]||p.title}</span>
        </button>
        <button type="button" tabIndex={-1} className="qnp-delete" aria-label={'删除'+pageLabel(i+1)} title="删除此页，可撤销" disabled={book.busy}
          onClick={()=>void book.changePage('delete',p.id)}><Icon name="close" size={13}/></button>
      </div>)}
    </nav>
    <PageTools tabs/>
  </div>;
}

const seed=({title,body}:PageSeed):PageSeed=>({title,body});
function restore(key:string,page:NotePage){
  try{
    const saved=JSON.parse(sessionValues.getItem(key)??'null');
    if(saved&&typeof saved.title==='string'&&typeof saved.body==='string'&&(saved.title!==page.title||saved.body!==page.body))return saved as PageSeed&{version:number};
  }catch{/* A protected draft must never overwrite a readable committed page. */}
}
function PageOrigin({page}:{page:NotePage}){
  const side=useSidebar();
  const {slide,from}=page;
  if(!side)return null;
  if(!from)return null;
  if('turnId' in from){
    const saved=side.note.studio?.turns.find(t=>t.id===from.turnId);
    if(!saved?.result||saved.stopped||saved.dismissed)return null;
    return <button type="button" onClick={()=>side.locate(from.turnId)}><Icon name="reply" size={14}/>原对话</button>;
  }
  const group=side.activity?.groups.find(g=>g.snapshot.project.id===from.projectId);
  const row=group?.rows.find(r=>r.taskId===from.taskId);
  const original=row?.history?.find(r=>r.id===from.receiptId);
  if(!group||!row||!original&&row.latest?.id!==from.receiptId)return null;
  if(slide){
    const files=original?noteResultFiles(group.snapshot,original):row.files;
    const file=files?.find(f=>documentKey(f)===slide.fileId);
    if(file)return <InlineAttachmentPreview runId={file.runId} attachment={file} origin={slide}/>;
  }
  return <button type="button" onClick={()=>side.work({id:'receipt:'+from.receiptId,exact:true})}><Icon name="reply" size={14}/>原结果</button>;
}
function PageWriter({book,page}:{book:PageControls;page:NotePage}){
  const {toast}=useWorkdeck();
  const key='work.draft.page.'+book.note.id+'.'+page.id;
  const [scratch]=useState(()=>restore(key,page));
  const [protect]=useState(()=>sessionDraftWriter(key,ok=>{if(!ok)toast('本机草稿未能保存，请先复制文字。','error')}));
  const [value,show]=useState(()=>seed(scratch??page));
  const [state,mark]=useState(scratch?'已找回草稿':'已保存');
  const [problem,warn]=useState(scratch&&scratch.version!==page.version?'找回的草稿与新版不同，先复制文字再读取新版。':'');
  const dirty=useRef(!!scratch),draft=useRef(value),base=useRef(book.note);
  const writing=useRef(false),conflict=useRef(!!problem),timer=useRef<number>(undefined);
  const chain=useRef(Promise.resolve());
  const [images]=useState(()=>new Map<string,File>());
  const title=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{
    if(book.nameNext.current!==page.id)return;
    book.nameNext.current=undefined;
    title.current?.focus({preventScroll:true});
    title.current?.select();
  },[page.id]);
  const version=(note:KnowledgeNote)=>notePages(note).find(row=>row.id===page.id)?.version;
  function install(note:KnowledgeNote){
    const next=notePages(note).find(row=>row.id===page.id);
    if(!next)return;
    base.current=note;
    draft.current=seed(next);show(draft.current);
    dirty.current=conflict.current=false;
    protect.write(null);warn('');mark('已保存');
  }
  useLayoutEffect(()=>{
    if(writing.current||page.version<=(version(base.current)??0))return;
    if(dirty.current){
      conflict.current=true;warn('其他窗口更新了这页，当前输入仍保留在这里。');return;
    }
    install(book.note);
  },[page.version,book.note]);
  function flush(){
    clearTimeout(timer.current);
    const pending=chain.current.then(async()=>{
      if(!dirty.current)return base.current;
      if(conflict.current)throw Error('请先核对这页的新版本。');
      const next=draft.current;
      writing.current=true;
      try{
        const saved=await book.commit(base.current,{kind:'edit',id:page.id,value:next});
        base.current=saved;
        if(draft.current===next){
          dirty.current=false;warn('');mark('已保存');protect.write(null);
        }else protect.write(JSON.stringify({...draft.current,version:version(saved)}));
        return saved;
      }catch(e){warn(e instanceof Error?e.message:'未能保存。');mark('未保存');throw e}
      finally{writing.current=false}
    });
    chain.current=pending.then(()=>{},()=>{});
    return pending;
  }
  useLayoutEffect(()=>{
    book.writer.current={id:page.id,flush};
    return ()=>{if(book.writer.current?.id===page.id)book.writer.current=undefined};
  });
  useEffect(()=>{
    const save=()=>{protect.flush();if(dirty.current)void flush().catch(()=>{})};
    const hide=()=>{if(document.hidden)save()};
    window.addEventListener('pagehide',save);
    document.addEventListener('visibilitychange',hide);
    return ()=>{window.removeEventListener('pagehide',save);document.removeEventListener('visibilitychange',hide);save()};
  },[]);
  function edit(patch:Partial<PageSeed>){
    dirty.current=true;
    draft.current={...draft.current,...patch};show(draft.current);
    protect.write(JSON.stringify({...draft.current,version:version(base.current)}));
    clearTimeout(timer.current);
    if(!conflict.current){
      warn('');mark('保存中');
      timer.current=window.setTimeout(()=>void flush().catch(()=>{}),350);
    }
  }
  return <section className="qnp-page qds-writing" id="qnp-current" role={book.pages.length>1?'tabpanel':'region'}
    aria-label={book.pages.length===1?page.title:undefined} aria-labelledby={book.pages.length>1?'qnp-tab-'+page.id:undefined}
    onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void flush().catch(()=>{})}}}>
    <div className="qnp-sheet">
    <div className="qnp-page-info">
      {book.pages.length===1?<button type="button" className="qnp-back" onClick={()=>void book.jump(undefined,true)}>
        <Icon name="chevron-left" size={14}/>返回主笔记</button>:<span>{pageLabel(book.index+1)} / 共 {book.pages.length} 页</span>}
      <span aria-live="polite">{state}</span>
      {book.pages.length===1&&<PageTools tabs/>}
      <PageOrigin page={page}/>
      {book.undo?.id===page.id&&book.undo.version===page.version&&state==='已保存'&&
        <button type="button" onClick={()=>{edit({body:book.undo!.body,...book.undo!.title&&{title:book.undo!.title}});book.remember(undefined)}}><Icon name="undo" size={14}/>撤销写入</button>}
      <button type="button" title="复制当前页标题和正文" onClick={()=>void navigator.clipboard.writeText([value.title,value.body].join('\n\n')).then(()=>toast('已复制本页文字'),book.fail)}><Icon name="copy" size={14}/>复制本页</button>
    </div>
    {problem&&<div className="qnp-issue" role="alert">{problem}
      <button type="button" onClick={()=>install(book.note)}>读取已保存的版本</button></div>}
    <textarea rows={1} aria-label="子页标题" className="qnp-title" ref={title} value={value.title} maxLength={180}
      onChange={e=>edit({title:e.target.value.replace(/[\r\n]+/g,' ')})} onKeyDown={e=>{
        if(e.key==='Enter'&&!e.nativeEvent.isComposing){
          e.preventDefault();
          document.querySelector<HTMLTextAreaElement>('.qnp-page .qdh-edit-body textarea')?.focus();
        }
      }}/>
    <BodyEditor body={value.body} change={body=>edit({body})} page={page.outlineNumber||page.outlineTitle||page.slide?'slide':true} note={book.note}
      images={images} append={false} disabled={book.busy} travel={false}/>
    <PagePictures book={book}/>
    </div>
  </section>;
}

export function PageSurface({children,inactive}:{children:ReactNode;inactive?:boolean}){
  const book=usePageBook();
  const stack=useRef<HTMLDivElement>(null);
  const previous=useRef({id:book?.page?.id,index:book?.index??-1});
  const reduced=useReducedEffects();
  const id=book?.page?.id,index=book?.index??-1;
  useLayoutEffect(()=>{
    const from=previous.current;
    previous.current={id,index};
    if(reduced||from.id===id)return;
    const surface=stack.current?.querySelector<HTMLElement>(id?'.qnp-sheet':'.qnp-main');
    const animation=surface&&revealSurface(surface,id?'step':'page',index-from.index);
    return ()=>animation?.cancel();
  },[id,index,reduced]);
  if(inactive||!book?.enabled||!book.pages.length&&!book.note.pageBook?.mainGraphics?.length)return <>{children}</>;
  return <div className="qnp-stack" ref={stack}>
    {book.pages.length>1&&<PageTabs book={book}/>}
    <div id="qnp-main" className="qnp-main" role={book.pages.length>1?'tabpanel':undefined} aria-labelledby={book.pages.length>1?'qnp-tab-main':undefined}
      hidden={!!book.page}>
      <PagePictures book={book} main/>
      {children}
    </div>
    {book.page&&<PageWriter book={book} page={book.page} key={book.page.id}/>}
  </div>;
}
