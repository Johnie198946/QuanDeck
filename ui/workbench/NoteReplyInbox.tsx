import {useId, useLayoutEffect, useRef, useState} from 'react';
import {NoteOption,useNoteTrigger} from './NoteOptions';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import {noteQuoteLabel} from '../../src/data/noteDispatchPictures';
import type {NoteReceipt} from '../../src/data/noteReceipts';
import './reply-inbox.css';

export type ReplyInbox = {
  rows:{receipt:NoteReceipt;unread:boolean;line?:number;quote?:string;arrangement?:boolean}[];
  locate:(id:string, source:HTMLElement)=>void;
  open:(source:HTMLElement)=>void;
};
const stamp=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function excerpt(text:string){
  return noteQuoteLabel(text.slice(0,520).replace(/^\s*\|.*$/gmu,' ').trim() || text.slice(0,200).replace(/\|+/gu,' · ')).replace(/!?\[([^\]]+)\]\([^)]+\)/gu,'$1')
    .replace(/(?:^|\n)\s*(?:#{1,6}|[>*+-])\s+/gu,' ').replace(/\*\*|__|~~/gu,'').replace(/\s+/gu,' ').trim();
}

export function NoteReplyInbox({inbox}:{inbox:ReplyInbox}){
  const trigger=useNoteTrigger(), popover=useRef<HTMLDialogElement>(null);
  const id=useId();
  const [open,setOpen]=useState(false);
  const unseen=inbox.rows.filter(row=>row.unread);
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
  const close=()=>{popover.current?.close();setOpen(false);};
  function read(receiptId?:string){
    close();
    const source=trigger.current;
    if(!source)return;
    if(receiptId)inbox.locate(receiptId,source);
    else inbox.open(source);
  }
  if(!inbox.rows.length)return null;
  const list=unseen.length ? unseen : inbox.rows;
  return <>
    <NoteOption trigger={trigger} className="qr-reply-trigger" aria-haspopup="dialog" aria-expanded={open}
      aria-label={'查看任务回复与成果，共'+inbox.rows.length+'条'+(unseen.length?'，'+unseen.length+'条未读':'')}
      onSelectTool={()=>setOpen(true)}>
      <Icon name="inbox" size={14}/>{unseen.length?'新动态':'任务回复'}
      <span data-new={!!unseen.length}>{unseen.length||inbox.rows.length}</span>
    </NoteOption>
    {open && createPortal(<dialog className="qr-reply-inbox" aria-labelledby={id} ref={popover}
      onCancel={e=>{e.preventDefault();close();}} onPointerDown={e=>{if(e.target===e.currentTarget){
        const rect=e.currentTarget.getBoundingClientRect();
        if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close();
      }}}>
      <header><strong id={id}>{unseen.length?'未读动态':'任务动态'}</strong><span>{list.length}</span>
        <button type="button" aria-label="关闭任务动态" onClick={close}><Icon name="close" size={15}/></button>
      </header>
      <ul>{list.map(({receipt,unread,line,quote,arrangement})=>
        <li key={receipt.id}><button type="button" onClick={()=>read(receipt.id)} data-new={unread}>
          <small><span>{receipt.projectName} · {receipt.kind}</span>
            <time dateTime={receipt.at}>{Number.isFinite(Date.parse(receipt.at))?stamp.format(new Date(receipt.at)):''}</time></small>
          <strong>{excerpt(receipt.text || receipt.title || quote || receipt.kind)}</strong>
          <em><Icon name={line===undefined?'inbox':'pencil'} size={12}/><span>{arrangement?'工作分工 · 查看记录':line===undefined?'原文位置已变化 · 查看记录':('第 '+(line+1)+' 行 · '+excerpt(quote || receipt.title))}</span></em>
        </button></li>
      )}</ul>
      <footer><button type="button" onClick={()=>read()}>全部记录 <span>{inbox.rows.length}</span><Icon name="chevron-right" size={13}/></button></footer>
    </dialog>,document.body)}
  </>;
}
