import {useEffect,useLayoutEffect,useRef,useState,type ClipboardEvent} from 'react';
import {clipboardTables} from '../../../src/components/knowledge/noteClipboard';
import {NoteFormatChoice} from '../../../src/components/knowledge/NoteFormatChoice';
import {writerBody} from '../../../src/components/knowledge/NoteWriter';
import {flashFormat} from './PaperFormat';
import {formatNoteText,type NoteFormat} from '../../../src/data/noteFormatting';
import {pastePaperText,type Paper,type PaperInsertion} from '../../../src/data/workPaper';
import {selectText} from './PaperText';
import {I} from './common';
import './paper-paste.css';

export type ChangePaper=(expected:Paper,next:Paper,title:string,amend?:boolean)=>void;
type Paste={raw:string;before:Paper;at:PaperInsertion;mode:NoteFormat}&ReturnType<typeof pastePaperText>;

// Only read the clipboard event that the user initiated. Take markup from our
// allowlisted reconstruction, never from the original HTML in the clipboard.
function readText(data:DataTransfer){
 const plain=data.getData('text/plain'),md=data.getData('text/markdown');
 if(md.trim())return md;
 if(plain.length>50000)throw Error('粘贴内容超过 5 万字，请分段粘贴。');
 if(/(?:^|\n) {0,3}(?:#{1,6}\s|[-+*]\s|\x60{3}|~{3})|\*\*[^*\n]+\*\*|\]\(<?https?:/i.test(plain))return plain;
 const safe=clipboardTables(data,true);
 if(safe){
   const fragment=document.createElement('div');
   fragment.innerHTML=safe;
   const source=writerBody(fragment);
   if(source)return source;
 }
 return plain;
}
const blockStart=/^ {0,3}(?:#{1,6}\s|>\s|[-+*]\s|\d+[.)]\s|\x60{3}|~{3})/;

// A rendered list or table has no caret. Keep the next keystroke out of
// the pre-paste paragraph, without persisting an extra blank paragraph.
function focusPaste(row:HTMLElement,active:Paste){
 const field=row.querySelector<HTMLElement>('.editable[data-focus]');
 const tail=active.tail&&document.getElementById('b'+active.tail)?.querySelector<HTMLElement>('.editable[data-focus]');
 const target=field||tail;
 if(target){
   target.focus({preventScroll:true});
   selectText(target,field?active.caret??field.textContent?.length??0:0);
   return;
 }
 const end=active.next.blocks.at(-1)?.id===active.focus;
 const button=end?row.closest('.bodyContent')?.querySelector<HTMLElement>('.addLine'):row.querySelector<HTMLElement>('.paperSpecial>button');
 getSelection()?.removeAllRanges();
 button?.focus({preventScroll:true});
}

export function usePaperPaste(paper:Paper,enabled:boolean,change:ChangePaper,undo:()=>void,clear:()=>void,message:(s:string)=>void){
 const [last,show]=useState<Paste>();
 const bar=useRef<HTMLDivElement>(null);
 const active=enabled&&last?.next===paper?last:undefined;
 useEffect(()=>{if(last&&!active)show(undefined)},[last,active]);
 function apply(request:Pick<Paste,'raw'|'before'|'at'>,mode:NoteFormat,amend=false){
   const {raw,before,at}=request;
   const value=formatNoteText(raw,mode);
   const result=pastePaperText(before,at,value,raw.includes('\n')||blockStart.test(raw));
   change(amend?paper:before,result.next,'粘贴文字',amend);
   clear();
   show({raw,before,at,mode,...result});
 }
 function choose(mode:NoteFormat){
   if(!active||mode===active.mode)return;
   try{apply(active,mode,true)}catch(error){message(error instanceof Error?error.message:'未能切换格式。')}
 }
 function paste(e:ClipboardEvent<HTMLElement>,at:PaperInsertion){
   if(e.defaultPrevented||!enabled||e.clipboardData.files.length)return;
   try{
     const raw=readText(e.clipboardData).replace(/\r\n?/g,'\n');
     if(!raw.trim())return;
     if(raw.length>50000)throw Error('粘贴内容超过 5 万字，请分段粘贴。');
     // Normal typing and unstyled one-line text stay with the native editor.
     if(!raw.includes('\n')&&!blockStart.test(raw)&&!/[\\*_~=\x60]|\]\(/.test(raw)&&raw===e.clipboardData.getData('text/plain'))return;
     e.preventDefault();e.stopPropagation();
     apply({raw,before:paper,at},'body');
   }catch(error){
     e.preventDefault();e.stopPropagation();
     message(error instanceof Error?error.message:'粘贴失败，请重试。');
   }
 }
 useLayoutEffect(()=>{
   if(!active||!bar.current)return;
   const row=document.getElementById('b'+active.focus);
   if(!row)return;
   if(!bar.current.contains(document.activeElement))focusPaste(row,active);
   row.scrollIntoView({block:'nearest',behavior:'instant'});
   const view=bar.current.parentElement!.getBoundingClientRect();
   bar.current.dataset.edge=row.getBoundingClientRect().bottom>view.bottom-85?'top':'bottom';
   flashFormat(active.focus);
 },[active]);
 useEffect(()=>{
   if(!active)return;
   function close(e:Event){if(!bar.current?.contains(e.target as Node))show(undefined)}
   function leave(e:FocusEvent){
     if(!(e.target instanceof Element)||!e.target.closest('.bodyContent,.paperPaste'))show(undefined);
   }
   const key=(e:KeyboardEvent)=>{
     if(e.isComposing||e.defaultPrevented)return;
     if(e.key==='Escape'){e.preventDefault();show(undefined)}
     if(e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&['Digit1','Digit2','Digit3'].includes(e.code)){
       e.preventDefault();choose(e.code==='Digit1'?'body':e.code==='Digit2'?'source':'text');
     }
   };
   document.addEventListener('pointerdown',close,true);
   document.addEventListener('focusin',leave);
   document.addEventListener('keydown',key);
   return ()=>{
     document.removeEventListener('pointerdown',close,true);
     document.removeEventListener('focusin',leave);
     document.removeEventListener('keydown',key);
   };
 },[active]);
 const panel=active&&<div ref={bar} className="paperPaste" role="group" aria-label="粘贴选项">
   <span role="status"><I n="check" size={15}/>已粘贴</span>
   <NoteFormatChoice value={active.mode} change={choose}/>
   <button type="button" aria-label="撤销粘贴" title="撤销粘贴" onClick={()=>{show(undefined);undo()}}><I n="undo2" size={16}/></button>
   <button type="button" aria-label="收起粘贴选项" title="收起 · Esc" onMouseDown={e=>e.preventDefault()} onClick={()=>show(undefined)}><I n="close" size={15}/></button>
 </div>;
 return {paste,panel};
}
