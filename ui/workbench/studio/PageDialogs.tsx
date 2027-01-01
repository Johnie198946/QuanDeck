
import { readProjectById } from '../../../src/data/projectUpdates';
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useWorkdeck} from '../../../src/state/WorkdeckContext';
import {desktopHost} from '../../../src/integration/desktop';
import {Icon} from '../../../src/components/ui/Icon';
import {DirectorySearch} from '../../../src/components/ui/DirectorySearch';
import {usePageDrag} from './usePageDrag';
import {DialogCloseButton,ModalDialog} from '../../../src/components/ui/ModalDialog';
import type {KnowledgeNote} from '../../../src/data/knowledgeNotes';
import {notePages,outlinePages,pageLabel,pageTarget,type PageOrigin,type PageSeed} from '../../../src/data/notePages';
import {excerptMarkdown} from '../../../src/data/noteResultExcerpts';
import {insertBlockText} from '../../../src/data/documentText';
import {sameNotebook} from '../../../src/data/chat/handoff';
import {documentKey} from '../../../src/data/projections/noteResultFiles';
import {noteWorkGroups} from '../../../src/data/projections/noteWork';
import {draftOutline} from '../../../src/data/slideDraft';
import {planOutline,sameOrigin} from '../../../src/data/outlineRevision';
import {pendingSlideDraft} from '../../../src/data/projections/noteSlideDraft';
import {sessionValues} from '../../../src/integration/protectedStorage';
import {projectNoteReceipts} from '../../../src/data/noteReceipts';
import {ReplyPicker} from './ReplyPicker';
import {scopeKey} from '../../../src/data/workNote';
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
    const snap=from&&'receiptId' in from?await readProjectById(api, from.projectId):undefined;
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
  const updating=!!base.pageBook?.items.length;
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
    const pages=entries.map(({title,body,number})=>{
      const original=number&&initial[number-1];
      return {title,body,
        ...original&&(original.title!==title.trim()||original.body!==body)&&{outlineTitle:original.title},
        ...deck?.version&&number&&{slide:{number,fileId:documentKey(deck.file),version:deck.version}},
      };
    });
    if(mode==='outline'&&deck){
      const result=await desktopHost()?.previewRunAttachment?.(deck.file.runId,deck.file.path);
      if(!result||result.kind!=='slides'||result.fileVersion!==deck.version||JSON.stringify(result.slides)!==JSON.stringify(deck.slides))
        throw Error('演示稿已变化，请重新预览。');
    }
    const check=mode==='outline'?await verify(base,from,source):undefined;
    const op=planOutline(base,pages,mode==='outline'?from:undefined);
    const result=await book.apply(op,undefined,check);
    const visible=notePages(result),ids=new Set(visible.map(p=>p.id));
    side?.chat();
    book.display(book.page&&ids.has(book.page.id)?book.page.id:op.entries.find(p=>ids.has(p.id))?.id??visible[0]?.id);
    requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.qnp-page .qdh-edit-body textarea')?.focus({preventScroll:true}));
    toast(updating?result.pageBook?.version===op.version?'页面已是这一版':'大纲已更新，共 '+visible.length+' 页':
      pages.length===1?'已新建子页':'已添加 '+visible.length+' 页，原文已保留');
  }
  const heading=updating?'更新大纲':'新建子页';
  return <ModalDialog aria-label={heading} className="qnp-dialog" onDismiss={close} busy={busy} initialFocus="input[type=text]">
    <header><div><h2>{heading}</h2><small>{updating?'替换旧大纲，保留手改、插页和配图。':'沿用本篇对话，原文保留在主笔记。'}</small></div>
      <DialogCloseButton label={'关闭'+heading} onClick={close} disabled={busy}/></header>
    {!deck&&initial.length>0&&<div className="qnp-mode" role="group" aria-label="建页方式" data-segment-control="">
      {(['outline','names'] as const).map((key,i)=><button type="button" key={key} aria-pressed={mode===key} disabled={busy} onClick={()=>choose(key)}>
        {[updating?from?'回复大纲':'主笔记大纲':'按大纲建页','粘贴标题'][i]}</button>)}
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
          {!!initial[i].body&&<details><summary>{p.body.slice(0,65)||'文案'}</summary><textarea rows={4} disabled={busy} value={p.body} aria-label={'文案 '+(i+1)}
            onChange={e=>modify(seeds.map((row,j)=>j===i?{...row,body:e.target.value}:row))}/></details>}</div>
        </div>)}
      </div>}
    </div>
    {alert}
    <footer>{popup.kind==='add'&&!updating?<button type="button" disabled={busy||book.busy} onClick={()=>void book.changePage('insert')}>新建空白页</button>:
      <button type="button" onClick={close} disabled={busy}>取消</button>}
      <button type="button" className="qr-primary-action" disabled={busy||!entries.length||entries.some(row=>!row.title.trim())} onClick={()=>void perform(create)}>
        {updating?'更新大纲':'创建 '+entries.length+' 页'}</button></footer>
  </ModalDialog>;
}

function ManagePages({book}:{book:PageControls}){
  const {busy,alert,perform}=useSave();
  const [query,search]=useState('');
  const list=useRef<HTMLDivElement>(null),field=useRef<HTMLInputElement>(null);
  const afterSave=useRef<{before:Element|null;target?:string;term:string;reorder?:true}|undefined>(undefined);
  const close=()=>book.open(undefined);
  const deleted=book.note.pageBook?.items.filter(p=>p.hidden)??[];
  const term=query.normalize('NFKC').trim().toLowerCase();
  const number=/^(?:p|第)?\s*(\d{1,3})\s*页?$/u.exec(term)?.[1];
  const matches=(title:string)=>title.normalize('NFKC').toLowerCase().includes(term);
  const rows=book.pages.map((p,i)=>({p,i})).filter(({p,i})=>number?i+1===Number(number):matches(p.title));
  const hidden=deleted.filter(p=>matches(p.title));
  const main=matches('主笔记');
  const drag=usePageDrag(book.note.pageBook?.version??0,term,move);
  useLayoutEffect(()=>{
    if(term)return;
    const current=list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    current?.scrollIntoView({block:'nearest',behavior:'instant'});
  },[term,book.page?.id]);
  function items(){return Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[])}
  // Restore focus as the enabled rows commit. A callback on a later frame
  // could redirect the next Delete to a different page.
  useLayoutEffect(()=>{
    const pending=afterSave.current;
    if(busy||!pending)return;
    afterSave.current=undefined;
    const active=document.activeElement;
    if(term!==pending.term||active!==pending.before&&active!==document.body&&active!==list.current?.closest('dialog'))return;
    const next=pending.target&&items().find(el=>el.dataset.page===pending.target);
    (next||field.current)?.focus({preventScroll:!!pending.reorder});
  });
  function move(id:string,by:number){
    const before=document.activeElement;
    return perform(async()=>{
      await book.apply({kind:'move',id,by});
      afterSave.current={before,target:id,term,reorder:true};
    });
  }
  function update(id:string,restore=false){
    const before=document.activeElement;
    const live=items().filter(el=>el.dataset.page),index=live.findIndex(el=>el.dataset.page===id);
    const target=(live[index+1]??live[index-1])?.dataset.page;
    void perform(async()=>{
      const result=await book.apply({kind:restore?'restore':'hide',id});
      if(restore)book.display(id);
      else if(!notePages(result).length)book.display();
      else afterSave.current={before,target,term};
    });
  }
  return <ModalDialog aria-label="管理页面" className="qnp-dialog qnp-manage" initialFocus={field}
    onDismiss={close} busy={busy} dismissOnBackdrop onKeyDown={e=>{
      if(e.key==='Escape'&&drag.cancel())e.preventDefault();
    }}>
    <header><div><h2>管理页面</h2><small>{book.pages.length} 页</small></div>
      <DialogCloseButton label="关闭管理页面" onClick={close} disabled={busy}/></header>
    <DirectorySearch label="搜索页面标题" placeholder="搜索标题或页码" inputRef={field} value={query}
      onChange={value=>{search(value);list.current?.scrollTo(0,0)}} onNext={()=>items()[0]?.focus()}
      onEnter={()=>{if(term&&!busy)items().find(el=>!el.hasAttribute('data-restore'))?.click()}}/>
    <div className="qnp-list" ref={list} aria-label="笔记页面" role="group"
      style={{height:Math.min(540,Math.max(160,10+44*(book.pages.length+1+deleted.length)+(deleted.length?36:0)))}}
      onKeyDown={e=>{
        if(busy||e.nativeEvent.isComposing||e.ctrlKey||e.metaKey||e.shiftKey)return;
        const row=e.target as HTMLButtonElement,id=row.dataset.page;
        const keys=items(),at=keys.indexOf(row);
        if(at<0)return;
        const by=e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0;
        if(e.altKey&&by&&id&&!term){
          e.preventDefault();
          const index=book.pages.findIndex(p=>p.id===id);
          if(book.pages[index+by])void move(id,by).then(()=>row.scrollIntoView({block:'nearest'}));
        }else if(!e.altKey&&(by||e.key==='Home'||e.key==='End')){
          e.preventDefault();
          const i=e.key==='Home'?0:e.key==='End'?keys.length-1:Math.min(keys.length-1,at+by);
          (i<0?field.current:keys[i])?.focus();
        }else if(id&&['Delete','Backspace'].includes(e.key)){
          e.preventDefault();if(!e.repeat)update(id);
        }
      }}>
      {main&&<button type="button" disabled={busy} className="qnp-home" aria-current={!book.page?'page':undefined}
        onClick={()=>void book.jump()}><Icon name="document" size={16}/><span>主笔记</span>{!book.page&&<Icon name="check" size={16}/>}</button>}
      {rows.map(({p,i})=><button type="button" key={p.id} data-page={p.id} title={p.title}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Delete" aria-current={book.page?.id===p.id?'page':undefined}
        aria-disabled={busy} {...drag.handlers} onClick={e=>{
          if(!busy&&(!e.detail||!drag.skipClick.current))void book.jump(p.id);
        }}>
        <small>{String(i+1).padStart(2,'0')}</small><span>{p.title}</span>
        {book.page?.id===p.id&&<Icon name="check" size={16}/>}
        {!term&&book.pages.length>1&&<i data-grip=""><Icon name="grip" size={16}/></i>}
      </button>)}
      {!!hidden.length&&<h3>已删除</h3>}
      {hidden.map(p=><button key={p.id} type="button" data-restore="" aria-label={'恢复 '+p.title} title={'恢复 '+p.title}
        disabled={busy} onClick={()=>update(p.id,true)}><Icon name="undo" size={15}/><span>{p.title}</span></button>)}
      {!main&&!rows.length&&!hidden.length&&<p role="status">没有匹配的页面</p>}
    </div>
    {alert}
    <footer><button type="button" disabled={busy} onClick={()=>book.open({kind:'add'})}><Icon name="list-numbers" size={15}/>更新大纲</button>
      {book.note.pageBook?.previousOutline?<button type="button" disabled={busy} onClick={()=>void perform(async()=>{
        const restored=await book.apply({kind:'undoOutline'});
        book.display(notePages(restored).find(p=>p.id===book.page?.id)?.id);
      })}><Icon name="undo" size={14}/>撤销大纲更新</button>:
        <small>{term?'找到 '+(rows.length+Number(main))+' 项':book.pages.length>1?'上下拖动标题排序':''}</small>}</footer>
  </ModalDialog>;
}

function UseReply({book,popup}:{book:PageControls;popup:Extract<PageDialog,{kind:'use'}>}){
  const {toast}=useWorkdeck();
  const {busy,alert,perform}=useSave();
  const side=useSidebar(),verify=useSource();
  const {text,from,target,base}=popup;
  const close=()=>book.open(undefined);
  const page=target&&notePages(base).find(p=>p.id===target.id);
  const title=page&&target?pageLabel(target.number)+' · '+page.title:'主笔记';
  const turn='turnId' in from?base.studio?.turns.find(t=>t.id===from.turnId):undefined;
  const stale=turn?.page&&(turn.page.id!==target?.id||turn.page.version!==target.version||turn.page.number!==target.number);
  async function save(chosen:string,replace:boolean){
    const source=await verify(base,from,text);
    const check=(note:KnowledgeNote)=>{
      if(note.id!==base.id||note.revision!==base.revision||note.body!==base.body||
        scopeKey(note.studio?.work?.owner)!==scopeKey(base.studio?.work?.owner)||
        (note.studio?.membershipRevision??0)!==(base.studio?.membershipRevision??0))
        throw Error('笔记或所属项目已变化，请重新选段。');
      source(note);
    };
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
      if(side.editing)requestAnimationFrame(()=>{
        const editor=document.querySelector<HTMLElement>('.qds-format-pane .qd-writer-content');
        editor?.lastElementChild?.scrollIntoView({block:'center'});
      });
    }
    toast('已写入'+title);
  }
  return <ReplyPicker title={page?.title??base.title} destination={title} source={text} body={page?.body??base.body}
    stale={!!stale} allowReplace={!!page?.body&&!stale} busy={busy} alert={alert} close={close}
    save={(chosen,replace)=>void perform(()=>save(chosen,replace))}/>;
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
    const candidate=pendingSlideDraft(note,side?.activity?.groups??[]);
    if(!candidate)return;
    const {from,text,mode,goal}=candidate;
    const key=JSON.stringify([note.id,note.revision,note.pageBook?.version,from]);
    if(key===tried.current)return;
    if(note.pageBook?.items.some(p=>sessionValues.getItem('work.draft.page.'+note.id+'.'+p.id)))return;
    tried.current=key;
    const command=draftOutline(note,text,from,mode,goal);
    if(!command)return;
    async function sync(){
      const project='receiptId' in from?await readProjectById(api, from.projectId):undefined;
      const saved=await book!.commit(note,command!,current=>{
        const groups=project?noteWorkGroups(current,[project],projectNoteReceipts([project],[current]).get(current.id)??[]):[];
        const verified=pendingSlideDraft(current,groups);
        if(!verified||verified.mode!==mode||verified.goal!==goal||verified.text!==text||!sameOrigin(verified.from,from))
          throw Error('大纲已有变化，已保留原来的页面。');
      });
      toast((mode==='repair'?'已按原大纲校正为 ':mode==='revise'?'大纲已更新，共 ':'已按大纲整理为 ')+notePages(saved).length+' 页');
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
