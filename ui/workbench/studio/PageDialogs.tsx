
import {useEffect,useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {desktopHost} from '../../../src/integration/desktop';
import {Icon} from '../../../src/components/ui/Icon';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {notePages,outlinePages,pageLabel,pageTarget,type PageOrigin,type PageSeed} from '../../../src/data/notePages';
import {resultParts,excerptMarkdown} from '../../../src/data/noteResultExcerpts';
import {insertBlockText} from '../../../src/data/documentText';
import {sameNotebook} from '../../../src/data/chat/handoff';
import {documentKey} from '../../../src/data/projections/noteResultFiles';
import {noteWorkGroups} from '../../../src/data/projections/noteWork';
import {draftOutline,sameOrigin} from '../../../src/data/slideDraft';
import {pendingSlideDraft} from '../../../src/data/projections/noteSlideDraft';
import {sessionValues} from '../../../src/integration/protectedStorage';
import {projectNoteReceipts} from '../../../src/data/noteReceipts';
import {useSidebar} from './StudioInspector';
import {usePageBook,type PageControls,type PageDialog} from './useNotePages';
import {GraphicDrawer} from './PageGraphics';

const message=(e:unknown)=>e instanceof Error?e.message:'请重试。';
function useSave(){
  const [busy,wait]=useState(false),[error,issue]=useState('');
  async function perform(job:()=>Promise<void>){
    if(busy)return;
    wait(true);issue('');
    try{await job()}catch(e){issue(message(e))}
    finally{wait(false)}
  }
  return {busy,perform,alert:error&&<p className="qnp-issue" role="alert">{error}</p>};
}

export function useSource(){
  const {api}=useWorkdeck();
  return async (base:KnowledgeNote,from:PageOrigin|undefined,text:string)=>{
    const snap=from&&'receiptId' in from?(await api.listProjects()).find(p=>p.project.id===from.projectId):undefined;
    return (note:KnowledgeNote)=>{
      if(!from){
        if(note.revision!==base.revision||note.body!==base.body)throw Error('正文已变化，请重新查看大纲。');
        return;
      }
      if('turnId' in from){
        const turn=note.studio?.turns.find(t=>t.id===from.turnId);
        if(turn?.result&&!turn.stopped&&!turn.dismissed&&sameNotebook(note.studio!,turn)&&
          (turn.result.work?.answer||turn.result.shape.answer)===text)return;
      }else if(snap){
        const anchors=projectNoteReceipts([snap],[note]).get(note.id)??[];
        const row=noteWorkGroups(note,[snap],anchors).flatMap(group=>group.rows).find(r=>r.taskId===from.taskId);
        if(row?.latest?.id===from.receiptId&&row.material?.text===text)return;
      }
      throw Error('原回复已更新或撤回，请重新选段。');
    };
  };
}

function PageBuilder({book,popup}:{book:PageControls;popup:Extract<PageDialog,{kind:'add'|'manage'|'outline'}>}){
  const {busy,alert,perform}=useSave();
  const {toast}=useWorkdeck();
  const side=useSidebar(),verify=useSource();
  const [base]=useState(book.note);
  const source=popup.kind==='outline'?popup.text:base.body;
  const deck=popup.kind==='outline'?popup.deck:undefined;
  const initial=useMemo(()=>deck?deck.slides.map((lines,i)=>({
    title:lines[0]||pageLabel(i+1),body:lines.slice(1).join('\n\n'),
  })):outlinePages(excerptMarkdown(source)),[source,deck]);
  const [mode,choose]=useState<'outline'|'names'>(initial.length?'outline':'names');
  const [lines,change]=useState('');
  const [seeds,modify]=useState(()=>initial.map((p,index)=>({...p,number:index+1,selected:true})));
  const entries:(PageSeed&{number?:number})[]=mode==='outline'?seeds.filter(p=>p.selected):
    lines.split('\n').map(title=>({title:title.trim(),body:''})).filter(p=>p.title);
  const close=()=>book.open(undefined);
  const from=popup.kind==='outline'?popup.from:undefined;
  async function create(){
    const pages=entries.map(({title,body,number})=>({title,body,id:crypto.randomUUID(),
      ...deck?.version&&number&&{slide:{number,fileId:documentKey(deck.file),version:deck.version}},
    }));
    if(mode==='outline'&&deck){
      const result=await desktopHost()?.previewRunAttachment?.(deck.file.runId,deck.file.path);
      if(!result||result.kind!=='slides'||result.fileVersion!==deck.version||JSON.stringify(result.slides)!==JSON.stringify(deck.slides))
        throw Error('演示稿已变化，请重新预览。');
    }
    const check=mode==='outline'?await verify(base,from,source):undefined;
    await book.apply({kind:'create',entries:pages,from:mode==='outline'?from:undefined},undefined,check);
    side?.chat();
    book.display(pages[0].id);
    requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.qnp-page textarea')?.focus({preventScroll:true}));
    toast(pages.length===1?'已新建子页':'已添加 '+pages.length+' 页，原文已保留');
  }
  return <ModalDialog aria-label="新建子页" className="qnp-dialog" onDismiss={close} busy={busy} initialFocus="input[type=text]">
    <header><div><h2>新建子页</h2><small>沿用本篇对话，原文保留在主笔记。</small></div>
      <DialogCloseButton label="关闭新建子页" onClick={close} disabled={busy}/></header>
    {!deck&&initial.length>0&&<div className="qnp-mode" role="group" aria-label="建页方式" data-segment-control="">
      {(['outline','names'] as const).map((key,i)=><button type="button" key={key} aria-pressed={mode===key} disabled={busy} onClick={()=>choose(key)}>
        {['按大纲建页','粘贴标题'][i]}</button>)}
    </div>}
    <div className="qnp-body">
      {mode==='names'?<label className="qnp-label">每行一个标题<textarea rows={7} autoFocus disabled={busy} value={lines}
        placeholder={'开场\n核心发现\n下一步'} onChange={e=>change(e.target.value)}/></label>:
      !seeds.length?<p className="qnp-hint">没有识别到分页面的标题。可以粘贴标题，一行建一页。对话里的大纲也可以直接建页。</p>:
      <div className="qnp-outline">
        <div className="qnp-caption">来自{deck?'演示稿文字':from?'所选回复':'主笔记'} · 已选 {entries.length} 页
          <button type="button" disabled={busy} onClick={()=>modify(seeds.map(p=>({...p,selected:entries.length!==seeds.length})))}>
            {entries.length===seeds.length?'取消全选':'全选'}</button></div>
        {seeds.map((p,i)=><div key={i} data-off={!p.selected||undefined}>
          <input type="checkbox" aria-label={'创建 '+p.title} disabled={busy} checked={p.selected}
            onChange={()=>modify(seeds.map((row,j)=>j===i?{...row,selected:!row.selected}:row))}/>
          <div><input type="text" aria-label={'标题 '+(i+1)} value={p.title} disabled={busy} maxLength={180}
            onChange={e=>modify(seeds.map((row,j)=>j===i?{...row,title:e.target.value}:row))}/>
          {!!p.body&&<details><summary>{p.body.slice(0,65)}</summary><textarea rows={4} disabled={busy} value={p.body} aria-label={'文案 '+(i+1)}
            onChange={e=>modify(seeds.map((row,j)=>j===i?{...row,body:e.target.value}:row))}/></details>}</div>
        </div>)}
      </div>}
    </div>
    {alert}
    <footer>{popup.kind==='add'?<button type="button" disabled={busy||book.busy} onClick={()=>void book.changePage('insert')}>新建空白页</button>:
      <button type="button" onClick={close} disabled={busy}>取消</button>}
      <button type="button" className="qr-primary-action" disabled={busy||!entries.length||entries.some(row=>!row.title.trim())} onClick={()=>void perform(create)}>
        {'创建 '+entries.length+' 页'}</button></footer>
  </ModalDialog>;
}

function ManagePages({book}:{book:PageControls}){
  const {busy,alert,perform}=useSave();
  const [query,search]=useState('');
  const close=()=>book.open(undefined);
  const hidden=book.note.pageBook?.items.filter(p=>p.hidden)??[];
  function update(id:string,by?:-1|1,restore=false){
    void perform(async()=>{
      const result=await book.apply(by?{kind:'move',id,by}:{kind:restore?'restore':'hide',id});
      if(restore)book.display(id);
      else if(!by&&(book.page?.id===id||!notePages(result).length))book.display();
    });
  }
  const matches=(title:string)=>title.toLowerCase().includes(query.toLowerCase().trim());
  return <ModalDialog aria-label="管理页面" className="qnp-dialog" onDismiss={close} busy={busy}>
    <header><div><h2>管理页面</h2><small>删除后可以恢复，聊天记录保留。</small></div>
      <DialogCloseButton label="关闭管理页面" onClick={close} disabled={busy}/></header>
    <div className="qnp-body">
      <input type="search" placeholder="搜索页面标题" aria-label="搜索页面标题" value={query} onChange={e=>search(e.target.value)}/>
      <div className="qnp-list">
        {matches('主笔记')&&<div><button type="button" onClick={()=>void book.jump()}><Icon name="document" size={14}/>主笔记</button></div>}
        {book.pages.map((p,i)=>matches(p.title)&&<div key={p.id}>
          <button type="button" disabled={busy} onClick={()=>void book.jump(p.id)}><small>{String(i+1).padStart(2,'0')}</small><span>{p.title}</span></button>
          <button type="button" disabled={busy||!i} aria-label={'前移 '+p.title} title="前移" onClick={()=>update(p.id,-1)}><Icon name="chevron-left" size={16}/></button>
          <button type="button" disabled={busy||i===book.pages.length-1} aria-label={'后移 '+p.title} title="后移" onClick={()=>update(p.id,1)}><Icon name="chevron-right" size={16}/></button>
          <button type="button" disabled={busy} aria-label={'删除 '+p.title} onClick={()=>update(p.id)}>删除</button>
        </div>)}
        {!!hidden.length&&<h3>已删除</h3>}
        {hidden.filter(p=>matches(p.title)).map(p=><div key={p.id}>
          <span>{p.title}</span><button type="button" disabled={busy} aria-label={'恢复 '+p.title} onClick={()=>update(p.id,undefined,true)}>恢复</button></div>)}
      </div>
    </div>
    {alert}
    <footer><button type="button" disabled={busy} onClick={()=>book.open({kind:'add'})}><Icon name="plus" size={14}/>批量建页</button>
      <button type="button" className="qr-primary-action" onClick={close} disabled={busy}>完成</button></footer>
  </ModalDialog>;
}

function UseReply({book,popup}:{book:PageControls;popup:Extract<PageDialog,{kind:'use'}>}){
  const {toast}=useWorkdeck();
  const {busy,alert,perform}=useSave();
  const side=useSidebar(),verify=useSource();
  const [base]=useState(book.note);
  const {text,from,target}=popup;
  const parts=useMemo(()=>resultParts(text),[text]);
  const [replace,overwrite]=useState(false);
  const [picked,select]=useState(()=>new Set(parts.length===1?[parts[0].offset]:[]));
  const chosen=parts.filter(p=>picked.has(p.offset)).map(p=>p.text).join('\n\n');
  const close=()=>book.open(undefined);
  const page=target&&notePages(base).find(p=>p.id===target.id);
  const title=page&&target?pageLabel(target.number)+' · '+page.title:'主笔记';
  const turn='turnId' in from?base.studio?.turns.find(t=>t.id===from.turnId):undefined;
  const stale=turn?.page&&(turn.page.id!==target?.id||turn.page.version!==target.version||turn.page.number!==target.number);
  async function save(){
    const check=await verify(base,from,text);
    if(!chosen)throw Error('请先选择要写入的段落。');
    if(target&&page){
      const body=replace?chosen:insertBlockText(page.body,{start:page.body.length,end:page.body.length},chosen).body.trimEnd();
      if(page.body===body||!replace&&('\n\n'+page.body+'\n\n').includes('\n\n'+chosen+'\n\n'))throw Error('本页已有这段文字。');
      const result=await book.apply({kind:'edit',id:page.id,value:{title:page.title,body},from},target,check);
      book.remember({id:page.id,body:page.body,version:pageTarget(result,page.id).version});
      book.display(page.id);
    }else{
      if(target||!side?.insert.current)throw Error('正文编辑器尚未就绪，请重新打开。');
      if(('\n\n'+base.body+'\n\n').includes('\n\n'+chosen+'\n\n'))throw Error('正文已有这段文字。');
      await side.insert.current(base.body,chosen,check);close();
      requestAnimationFrame(()=>{
        const editor=document.querySelector<HTMLElement>('.qds-format-pane .qd-writer-content');
        editor?.lastElementChild?.scrollIntoView({block:'center'});
      });
    }
    toast('已写入'+title);
  }
  return <ModalDialog aria-label="摘录回复" className="qnp-dialog" onDismiss={close} busy={busy}>
    <header><div><h2>摘录到{title}</h2><small>{stale?'原回复针对另一页或旧版。请核对后再追加。':'只写入选中的段落，保留原对话。'}</small></div>
      <DialogCloseButton label="关闭摘录" onClick={close} disabled={busy}/></header>
    <div className="qnp-body">
      <div className="qnp-caption">已选 {picked.size} 段
        <button type="button" disabled={busy} onClick={()=>select(new Set(picked.size===parts.length?[]:parts.map(p=>p.offset)))}>
          {picked.size===parts.length?'取消全选':'全选'}</button></div>
      {parts.map(p=><label className="qnp-cut" key={p.offset}>
        <input type="checkbox" checked={picked.has(p.offset)} disabled={busy} onChange={()=>{
          const next=new Set(picked);if(!next.delete(p.offset))next.add(p.offset);select(next);
        }}/><span>{p.text}</span></label>)}
    </div>
    {alert}
    <footer>
      {page?.body&&!stale&&<label><input type="checkbox" checked={replace} onChange={e=>overwrite(e.target.checked)} disabled={busy}/> 替换本页正文</label>}
      <button type="button" className="qr-primary-action" disabled={busy||!picked.size} onClick={()=>void perform(save)}>
        {replace?'确认替换':'追加到'+(page?'本页':'主笔记')}</button>
    </footer>
  </ModalDialog>;
}

// This projection lives outside the chat list. A task may finish with the
// list closed or while the note is closed. Recheck the persisted source and
// version inside the same command used for manual page changes.
function useSlideReceipts(book?:PageControls){
  const side=useSidebar(),{api,toast}=useWorkdeck();
  const tried=useRef('');
  useEffect(()=>{
    if(!book?.enabled||book.page||book.busy||book.popup)return;
    const note=book.note;
    if(note.pageBook?.items[0]?.outlineNumber)return;
    const candidate=pendingSlideDraft(note,side?.activity?.groups??[]);
    if(!candidate)return;
    const {from,text,mode}=candidate;
    const key=JSON.stringify([note.id,note.revision,note.pageBook?.version,from]);
    if(key===tried.current)return;
    if(note.pageBook?.items.some(p=>sessionValues.getItem('work.draft.page.'+note.id+'.'+p.id)))return;
    tried.current=key;
    const command=draftOutline(note,text,from,mode);
    if(!command)return;
    async function sync(){
      const project='receiptId' in from?(await api.listProjects()).find(p=>p.project.id===from.projectId):undefined;
      await book!.commit(note,command!,current=>{
        const groups=project?noteWorkGroups(current,[project],projectNoteReceipts([project],[current]).get(current.id)??[]):[];
        const verified=pendingSlideDraft(current,groups);
        if(!verified||verified.mode!==mode||verified.text!==text||!sameOrigin(verified.from,from))
          throw Error('大纲已有变化，已保留原来的页面。');
      });
      toast((mode==='repair'?'已按原大纲校正为 ':'已按大纲整理为 ')+command!.entries.length+' 页');
    }
    void sync().catch(book.fail);
  },[book?.enabled,book?.note,book?.busy,book?.page,book?.popup,side?.activity]);
}

export function PageDialogs(){
  const book=usePageBook();
  useSlideReceipts(book);
  if(!book?.enabled||!book.popup)return null;
  const popup=book.popup;
  switch(popup.kind){
    case 'graphics':return <GraphicDrawer book={book} initial={popup.initial}/>;
    case 'manage':return <ManagePages book={book}/>;
    case 'use':return <UseReply book={book} popup={popup}/>;
    default:return <PageBuilder book={book} popup={popup}/>;
  }
}
