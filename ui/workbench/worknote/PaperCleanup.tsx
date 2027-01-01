import {ClearFormatGlyph} from '../../../src/components/knowledge/NoteFormatChoice';
import {clearBlockStyle,clearLineStyle} from '../../../src/data/workInline';
import {formattedBlock,type Paper} from '../../../src/data/workPaper';
import type {Block} from './model';
import {NoteMenu} from './NoteMenu';
import {flashFormat,paperLine} from './PaperFormat';
import {selectText} from './PaperText';
import type {ChangePaper} from './PaperPaste';

type Props={
 paper:Paper;cursor:string;locked:boolean;change:ChangePaper;clear:()=>void;message:(s:string)=>void;
 selection?:{id:string;before:string;start:number;end:number};
};

export function PaperCleanup({paper,cursor,locked,change,clear,message,selection}:Props){
 return <NoteMenu name="整理格式" label={<><ClearFormatGlyph/><span>清格式</span></>}
   hint="清除选中文字或整篇笔记的样式" className="paperCleanup">
   {choose=>{
     const {blocks}=paper;
     const active=blocks.find(b=>b.id===(selection?.id||cursor));
     const line=active&&paperLine(active);
     const span=line&&selection&&active?.text===selection.before?selection:undefined;
     const partial=span&&line&&(span.start>0||span.end<line.visible.length);
     const current=active&&line&&clearBlockStyle(active,line,span?.start??0,span?.end??line.visible.length);
     // Calculate only while the menu is open. Leave components, complex
     // Markdown, links, code, checklist state and paragraph IDs in place.
     const emphasis=new Map<string,Block>(),all=new Map<string,Block>();
     for(const b of blocks){
       if(b.type!=='h'&&!formattedBlock(b))continue;
       const original=paperLine(b);if(!original)continue;
       const cleaned=clearBlockStyle(b,original,0,original.visible.length);
       if(!cleaned)continue;
       all.set(b.id,cleaned);
       const text=original.prefix+clearLineStyle(original);
       if(text!==b.text&&paperLine({...b,text})?.visible===original.visible)emphasis.set(b.id,{...b,text});
     }
     function run(changes:Map<string,Block>,label:string,single=false){
       if(!changes.size||locked)return;
       choose(()=>{
         try{
           clear();change(paper,{...paper,blocks:blocks.map(b=>changes.get(b.id)??b)},label);
           requestAnimationFrame(()=>{
             for(const id of changes.keys()){
               const row=document.getElementById('b'+id);
               if(!row)continue;
               if(single){
                 const el=row.querySelector<HTMLElement>('.editable[data-focus]');
                 if(el){el.focus({preventScroll:true});selectText(el,span?.end??line?.visible.length??0)}
               }
               if(row.getBoundingClientRect().top<window.innerHeight&&row.getBoundingClientRect().bottom>0)flashFormat(id);
             }
           });
           if(!single)message('已整理 '+changes.size+' 段，可撤销。');
         }catch(error){message(error instanceof Error?error.message:'请重新选择段落。')}
       });
     }
     return <>
       <button type="button" disabled={locked||!current} onClick={()=>current&&run(new Map([[current.id,current]]),'清除格式',true)}>
         <ClearFormatGlyph/>{partial?'清除选中格式':'清除本段格式'}<kbd>⌘ \</kbd>
       </button>
       <small>整篇笔记 · 可一步撤销</small>
       <button type="button" disabled={locked||!emphasis.size} onClick={()=>run(emphasis,'清除文字强调')}>
         仅清除文字强调<span>{emphasis.size} 段</span>
       </button>
       <button type="button" disabled={locked||!all.size} onClick={()=>run(all,'统一为正文')}>
         标题和引用也转正文<span>{all.size} 段</span>
       </button>
     </>;
   }}
 </NoteMenu>;
}
