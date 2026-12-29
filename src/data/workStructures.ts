import {markdownRows} from './notePaste';
import type {WorkBlock} from './workNote';

// The right-hand paper shares its controls with existing Markdown tables and
// tasks. Keep the original paragraph, id, separator row and line breaks.
export type Resize={axis:'row'|'col';at:number;remove:boolean};
const task=/^([-+*] \[)([ xX])(\] )(.*)$/;
const split=(text:string)=>text.split(/\r?\n/);
const joiner=(text:string)=>text.includes('\r\n')?'\r\n':'\n';

export function paperStructure(b:WorkBlock):WorkBlock|undefined{
 if(b.type!=='p'||b.code||!b.text.includes('\n'))return;
 const lines=split(b.text);
 if(lines.every(s=>task.test(s))){
   const entries=lines.map(s=>s.match(task)!);
   return {id:b.id,type:'checklist',text:'',items:entries.map(m=>m[4]),ticks:entries.map(m=>m[2]!==' ')};
 }
 const cells=markdownRows(b.text);
 if(!cells||cells.length<2||cells.length+1!==lines.length||cells[0].length<2||
    cells.some(row=>row.length!==cells[0].length)||cells.some(row=>row.some(s=>/!\[|<[^>]+>/.test(s))))return;
 return {id:b.id,type:'matrix',text:'',cells};
}

function gridLine(line:string,values?:string[],resize?:Resize){
 const left=/^\s*\|/.test(line),right=/(?<!\\)\|\s*$/.test(line);
 const fields=line.split(/(?<!\\)\|/);
 const start=left?fields.shift()+'|':'',end=right?'|'+fields.pop():'';
 if(resize?.axis==='col'){
   const {at,remove}=resize;
   fields.splice(at,remove?1:0,...remove?[]:[values?'  ':' --- ']);
 }
 if(!values)return start+fields.join('|')+end;
 const result=fields.map((raw,j)=>{
   const value=values[j].replace(/[\r\n]+/g,' ').replace(/\|/g,'\\|');
   if(value===raw.trim())return raw;
   const pad=raw.match(/^\s*/)?.[0]||'';
   const tail=raw.slice(pad.length).match(/\s*$/)?.[0]||'';
   // Don't let a trailing literal backslash escape the column separator.
   return pad+value+(tail||(/\\$/.test(value)?' ':''));
 });
 // In unframed GFM tables an empty edge cell needs an extra pipe.
 return (start||(!result[0].trim()?'|':''))+result.join('|')+(end||(!result.at(-1)!.trim()?'|':''));
}
export function writeStructure(b:WorkBlock,view:WorkBlock,resize?:Resize):WorkBlock{
 const lines=split(b.text),separator=joiner(b.text);
 if(view.type==='checklist'&&view.items){
   if(resize)lines.splice(resize.at,resize.remove?1:0,...resize.remove?[]:['- [ ] ']);
   const next=view.items.map((s,i)=>{
     const [,before,state,after]=lines[i].match(task)!;
     return before+(view.ticks?.[i]?state===' '?'x':state:' ')+after+s.replace(/[\r\n]+/g,' ');
   });
   return {...b,text:next.join(separator)};
 }
 if(view.type!=='matrix'||!view.cells)return b;
 const cells=view.cells;
 if(resize?.axis==='row'){
   lines.splice(resize.at+1,resize.remove?1:0,...resize.remove?[]:['|'+cells[0].map(()=>'  ').join('|')+'|']);
 }
 const next=lines.map((line,i)=>gridLine(line,i===1?undefined:cells[i?i-1:0],resize));
 return {...b,text:next.join(separator)};
}
