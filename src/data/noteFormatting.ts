import {documentSpans} from './documentText';
import {clearLineStyle,inlineLine} from './workInline';
import {markdownRows} from './notePaste';

export type NoteFormat='body'|'source'|'text';
export const noteFormats={
 body:{label:'匹配正文',hint:'去掉标题、引用和强调样式，保留列表、表格、链接与代码'},
 source:{label:'保留格式',hint:'保留原有的标题层级、强调和段落结构'},
 text:{label:'纯文本',hint:'列表和表格转为普通文字，链接保留网址'},
} as const;

function prose(raw:string,plain:boolean){
 // Some replies put a space just inside the closing emphasis marker.
 const line=inlineLine(raw)??inlineLine(raw.replace(/(?<![\\*])\*\*([^*\n]+?) +\*\*(?!\*)/gu,'**$1**'));
 if(!line)return raw;
 if(!plain)return line.prefix+clearLineStyle(line);
 return line.runs.map(({value,wraps})=>{
   const link=wraps.find(w=>w.kind==='a'&&w.open);
   if(wraps.some(w=>w.kind==='escape'))return '\\'+value;
   if(wraps.some(w=>w.kind==='code'))return value.replace(/[\\*\x60_~[\]#>=|]/g,'\\$&');
   return link&&link.href&&link.href!==value?value+'（'+link.href+'）':value;
 }).join('');
}

function cleanLine(raw:string,plain:boolean){
 const row=raw.replace(/^ {0,3}(?:>[ \t])+(?![ \t]*[=+\d.-])/, '').replace(/^ {0,3}#{1,6}[ \t]+/,'');
 const bullet=row.match(/^(\s*)([-+*]|\d+[.)])([ \t]+)(?:\[([ xX])\]([ \t]+))?/);
 if(!bullet)return prose(row,plain);
 const marker=bullet[4]!==undefined?bullet[4]===' '?'☐':'☑':bullet[2].length===1?'•':bullet[2].slice(0,-1)+'、';
 return (plain?bullet[1]+marker+' ':bullet[0])+prose(row.slice(bullet[0].length),plain);
}

// This is a local projection. Never use the projected string to identify a
// source or validate a receipt. Code and stored editor objects are opaque.
export function formatNoteText(raw:string,format:NoteFormat){
 if(format==='source'||!raw)return raw;
 const plain=format==='text';
 return documentSpans(raw).map(span=>{
   const part=raw.slice(span.start,span.end);
   if(span.card||span.code||span.unclosed)return part;
   const rows=part.split('\n');
   const output:string[]=[];
   for(let i=0;i<rows.length;i++){
     const row=rows[i];
     if(row.includes('|')&&/^\s*\|?\s*:?-+:?\s*\|/.test(rows[i+1]||'')){
       let end=i+2;
       while(end<rows.length&&rows[end].includes('|'))end++;
       const source=rows.slice(i,end),cells=markdownRows(source.join('\n'));
       if(cells){
         if(plain)output.push(...cells.map(r=>r.map(value=>prose(value,true)).join('　│　')));
         else output.push(...source.map(r=>prose(r,false)));
         i=end-1;
         continue;
       }
     }
     output.push(cleanLine(row,plain));
   }
   return output.join('\n');
 }).join('');
}

// Preserve adjacent list items as one list. An omitted paragraph must not
// bridge two lists just because they happen to use the same marker.
export function excerptSeparator(previous:string|undefined,next:string,adjacent:boolean){
 const list=/^(?:[-*+]|\d+[.)、])\s/;
 return previous&&adjacent&&list.test(previous)&&list.test(next)?'\n':'\n\n';
}

export function joinExcerpts(source:string,parts:{offset:number;text:string}[],format:NoteFormat){
 let result='';
 for(const [i,part] of parts.entries()){
   const previous=parts[i-1];
   if(previous)result+=excerptSeparator(previous.text,part.text,
     source.slice(previous.offset,part.offset).replace(/\r\n?/g,'\n')===previous.text+'\n');
   result+=part.text;
 }
 return formatNoteText(result,format);
}
