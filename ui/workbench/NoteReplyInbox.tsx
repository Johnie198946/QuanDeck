import {useId, useLayoutEffect, useRef, useState} from 'react';
import {NoteOption,useNoteTrigger} from './NoteOptions';
import {createPortal} from 'react-dom';
import {Icon,type IconName} from '../../src/components/ui/Icon';
import {noteQuoteLabel} from '../../src/data/noteDispatchPictures';
import type {NoteReceipt} from '../../src/data/noteReceipts';
import './reply-inbox.css';

export type ReplyInbox = {
  rows:{receipt:NoteReceipt;unread:boolean;line?:number;quote?:string;arrangement?:boolean;prepared?:true}[];
  locate:(id:string, source:HTMLElement)=>void;
  open:(source:HTMLElement)=>void;
};
const stamp=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function excerpt(text:string){
  return noteQuoteLabel(text.slice(0,520).replace(/^\s*\|.*$/gmu,' ').trim() || text.slice(0,200).replace(/\|+/gu,' · ')).replace(/!?\[([^\]]+)\]\([^)]+\)/gu,'$1')
    .replace(/(?:^|\n)\s*(?:#{1,6}|[>*+-])\s+/gu,' ').replace(/\*\*|__|~~/gu,'').replace(/\s+/gu,' ').trim();
}

export type ActivityItem={id:string;unread:boolean;at:string;heading:string;title:string;icon?:IconName;where?:string;line?:number};

export function NoteReplyInbox({inbox}:{inbox:ReplyInbox}){
  const rows=inbox.rows.map(({receipt,unread,line,quote,arrangement,prepared})=>({
    id:receipt.id,at:receipt.at,unread,line,heading:receipt.projectName+' · '+receipt.kind,
    title:receipt.text||receipt.title||quote||receipt.kind,
    where:prepared?'笔记任务 · 查看记录':arrangement?'工作分工 · 查看记录':line===undefined?'原文位置已变化 · 查看记录':'第 '+(line+1)+' 行 · '+excerpt(quote||receipt.title)
  }));
  return <ActivityInbox rows={rows} locate={inbox.locate} onAll={inbox.open}/>;
}

export function ActivityInbox({rows,locate,onAll,markRead}:{rows:ActivityItem[];locate:ReplyInbox['locate'];onAll?:ReplyInbox['open'];markRead?:(ids:string[])=>void}){
  const travel=!!markRead;
  const [all,showAll]=useState(false);
  const trigger=useNoteTrigger(), popover=useRef<HTMLDialogElement>(null);
  const id=useId();
  const [open,setOpen]=useState(false);
  const unseen=rows.filter(row=>row.unread);
  useLayoutEffect(()=>{
    const panel=popover.current,source=trigger.current;
    if(!open || !panel || !source)return;
    function place(){
      if(!panel || !source)return;
      const rect=source.getBoundingClientRect();
      panel.style.left=Math.max(10,Math.min(innerWidth-panel.offsetWidth-10,rect.left+rect.width/2-panel.offsetWidth/2))+'px';
      panel.style.top=Math.max(10,Math.min(innerHeight-panel.offsetHeight-10,rect.bottom+9))+'px';
    }
    panel.showModal();
    place();
    const observer=new ResizeObserver(place);
    observer.observe(panel);
    window.addEventListener('resize',place);
    return ()=>{observer.disconnect();window.removeEventListener('resize',place);panel.close();};
  },[open]);
  // Marking the last unread items removes the footer. Keep focus inside the dialog.
  useLayoutEffect(()=>{
    if(open&&travel&&!unseen.length&&popover.current&&!popover.current.contains(document.activeElement)){
      popover.current.querySelector<HTMLButtonElement>('header button')?.focus();
    }
  },[open,travel,unseen.length]);
  const close=()=>{popover.current?.close();setOpen(false);};
  function read(receiptId?:string){
    close();
    const source=trigger.current;
    if(!source)return;
    if(receiptId)locate(receiptId,source);
    else onAll?.(source);
  }
  if(!rows.length&&!travel)return null;
  const list=unseen.length&&!all?unseen:rows;
  return <>
    <NoteOption trigger={trigger} className={travel?'qr-reply-trigger qds-text qds-inbox':'qr-reply-trigger'} aria-haspopup="dialog" aria-expanded={open}
      aria-label={(travel?'查看旅行动态，共':'查看任务回复与成果，共')+rows.length+'条'+(unseen.length?'，'+unseen.length+'条未读':'')}
      onSelectTool={()=>{showAll(false);setOpen(true)}}>
      <Icon name="inbox" size={14}/><span className={travel?'qds-inbox-label':undefined}>{unseen.length?'新动态':travel?'动态':'任务回复'}</span>
      {(!travel||!!unseen.length)&&<span data-new={!!unseen.length}>{unseen.length||rows.length}</span>}
    </NoteOption>
    {open && createPortal(<dialog className="qr-reply-inbox" aria-labelledby={id} ref={popover}
      onCancel={e=>{e.preventDefault();close();}} onPointerDown={e=>{if(e.target===e.currentTarget){
        const rect=e.currentTarget.getBoundingClientRect();
        if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();
      }}}>
      <header><strong id={id}>{unseen.length&&!all?'未读动态':travel?'旅行动态':'任务动态'}</strong><span>{list.length}</span>
        <button type="button" aria-label={travel?'关闭旅行动态':'关闭任务动态'} onClick={close}><Icon name="close" size={15}/></button>
      </header>
      {!list.length&&<p className="qr-activity-empty">还没有动态。核对结果、素材识别和任务回复会出现在这里。</p>}
      <ul>{list.map(row=>
        <li key={row.id}><button type="button" onClick={()=>read(row.id)} data-new={row.unread}
          title={row.where||'回到这次对话'}>
          <span className="qr-activity-icon" aria-hidden="true"><Icon name={row.icon??(row.line===undefined?'inbox':'pencil')} size={16}/></span>
          <small>{row.unread&&<span className="sr-only">未读</span>}<span>{row.heading}</span>
            <time dateTime={row.at}>{Number.isFinite(Date.parse(row.at))?stamp.format(new Date(row.at)):''}</time></small>
          <strong>{excerpt(row.title)}</strong>
          {row.where&&<em>{row.where}</em>}
          <Icon name="chevron-right" size={13}/>
        </button></li>
      )}</ul>
      {onAll?<footer><button type="button" onClick={()=>read()}>全部记录 <span>{rows.length}</span><Icon name="chevron-right" size={13}/></button></footer>:
        !!unseen.length&&<footer className="qr-activity-actions">
          <button type="button" onClick={()=>{showAll(!all);popover.current?.querySelector('ul')?.scrollTo(0,0)}}>{all?'未读动态':'全部记录'} <span>{all?unseen.length:rows.length}</span></button>
          <button type="button" onClick={()=>markRead?.(unseen.map(row=>row.id))}>全部标为已读</button>
        </footer>}
    </dialog>,document.body)}
  </>;
}
