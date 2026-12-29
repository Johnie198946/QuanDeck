import React,{memo,type ReactNode,type RefObject} from 'react';
import {plainLine} from '../../../src/data/workInline';
import {paperStructure,writeStructure} from '../../../src/data/workStructures';
import {markdown} from '../../../src/data/workPaper';
import type {SentenceReview} from '../../../src/components/knowledge/SentenceCard';
import {ResultMarkdown} from '../../../src/components/results/ResultDocument';
import {NoteImage,type PictureOwner} from '../../../src/components/knowledge/NoteMedia';
import {isPreviewableNotePicture} from '../../../src/components/knowledge/NoteThumbnail';
import {PhotoCaption} from '../../../src/components/knowledge/PhotoCaption';
import type {Caption} from '../../../src/data/photoCaption';
import {paperLine} from './PaperFormat';
import {PaperText} from './PaperText';
import {Result} from './result';
import {Btn,I} from './common';
import type {Block,WorkLink} from './model';

export type RowActions={
 focus:(block:Block)=>void;type:(id:string)=>void;menu:(id:string)=>void;
 keyboard:(e:React.KeyboardEvent<HTMLElement>,b:Block,index:number)=>void;
 write:(b:Block,label?:string)=>void;change:(b:Block,label?:string)=>void;
 source:(ids:WorkLink[])=>void;format:(index:number)=>void;
 follow:(id:string)=>void;log:(turn?:string)=>void;
};
type Props={
 actions:RefObject<RowActions>;b:Block;index:number;note:PictureOwner;caption?:Caption;
 locked:boolean;typing:boolean;updating:boolean;review?:SentenceReview;follow?:boolean;
 log?:React.ComponentProps<typeof Result>['log'];
 revision?:ReactNode;discussion?:ReactNode;toolbar?:ReactNode;menu?:ReactNode;trial?:{visible:boolean;element:ReactNode};
};
function DocumentText({b,note}:{b:Block;note:PictureOwner}){
 const src=!b.code&&b.type==='p'&&/^!\[[^\]\n]*\]\(attachment:([\w-]+)\)$/.exec(b.text);
 const file=src&&note.attachments.find(f=>f.id===src[1]&&isPreviewableNotePicture(f));
 return <div data-focus={b.id} className="qdw-rich">
   {file?<div className="qd-result-prose"><p>
     <NoteImage key={file.id} noteId={note.id} file={file} thumbnail={file.type==='image/jpeg'&&file.size>=1024*1024}/>
   </p></div>:<ResultMarkdown documentBody note={note} text={markdown(b)}/>}
 </div>;
}

// Blocks are replaced immutably. Other paragraphs keep the same object,
// text nodes, selection and media state while this one is being edited.
// Only event handlers read the current callbacks, never render-time data.
export const PaperRow=memo(function PaperRow({b,index,note,caption,actions,typing,locked,menu,review,follow,log,
 revision,discussion,toolbar,trial,updating}:Props){
 const structure=paperStructure(b);
 const line=structure?undefined:paperLine(b)??(typing?plainLine(b.text):undefined);
 const heading=b.type==='h';
 const numbered=heading&&/^(?:[一二三四五六七八九十百]+、|第[一二三四五六七八九十百0-9]+[章节]|[0-9]{1,2}[.、 ]\s*)/u.test(b.text);
 const source=(links:WorkLink[])=>actions.current.source(links);
 const format=()=>actions.current.format(index);
 const cls=structure?'element':heading?'heading':b.type==='p'?'plain':'element';
 return <div className={'paragraph '+cls} id={'b'+b.id} data-type={b.type} data-lead={index===0&&b.type==='p'&&!!b.text||undefined}
   data-level={heading?b.level||2:undefined}
   data-numbered={numbered||undefined} data-updating={updating||undefined} data-trial={trial?.visible||undefined} data-tools={!!(toolbar||menu||review||revision||discussion)||undefined}
   onFocus={()=>actions.current.focus(b)}>
   <div className="blockGrip" data-pop="">
     <Btn i="grip" size={15} label={'段落操作 '+(index+1)} cls="xs" run={()=>actions.current.menu(b.id)}/>
     {menu}
   </div>
   {revision||(caption?<PhotoCaption caption={caption} focusId={b.id} edit={locked?undefined:format}/>:
   structure?<Result markdown data={structure} source={source}
     change={(next,label,resize)=>actions.current.change(writeStructure(b,next,resize),label)}/>:
   line?<><PaperText b={b} index={index} line={line} start={()=>actions.current.type(b.id)} done={()=>actions.current.type('')}
     write={(text,action)=>actions.current.write({...b,text},action)}
     keyboard={e=>actions.current.keyboard(e,b,index)}/>{trial?.element}</>:
   b.type==='p'||heading?<div className="paperSpecial">
     <DocumentText b={b} note={note}/>
     <button type="button" disabled={locked} title="更多排版" aria-label={'编辑已排版的第 '+(index+1)+' 段'} onClick={format}><I n="pencil" size={14}/></button>
   </div>:
   <Result data={b} review={review} source={source} change={(next,label)=>actions.current.change(next,label)}
     follow={follow===undefined?undefined:{disabled:!follow,start:()=>actions.current.follow(b.id)}} log={log} openLog={()=>actions.current.log(b.turn)}/>)}
   {discussion}{toolbar}
 </div>;
});
