import type {WorkBlock} from './workNote';

// A single rendered paragraph owns one Markdown source. Retain delimiters
// verbatim, including alternate spellings, URLs and escapes outside the edit.
export type InlineStyle='strong'|'em'|'mark';
export type LineStyle='heading'|'quote'|'todo';
export type PaperStyle=InlineStyle|LineStyle;
type Wrap={kind:InlineStyle|'del'|'code'|'a'|'escape';open:string;close:string;href?:string};
export type Run={value:string;wraps:Wrap[]};
export type InlineLine={prefix:string;runs:Run[];visible:string};
const marks:Record<string,InlineStyle|'del'>={'**':'strong','__':'strong','*':'em',_:'em','==':'mark','~~':'del'};
const markers={strong:'**',em:'*',mark:'=='};
const reserved=/[\\*~[`_=\]]/g;
const isLeaf=(w:Wrap)=>w.kind==='code'||w.kind==='a'||w.kind==='escape';
function href(value:string){
 try{
   const url=new URL(value);
   if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url.href;
 }catch{/* Keep unsupported links in the full document renderer. */}
}
export function plainLine(value:string):InlineLine{
 return {prefix:'',visible:value,runs:value?[{value,wraps:[]}]:[]};
}
export function inlineLine(raw:string):InlineLine|undefined{
 if(/[\r\n]|^\s*(?:[-+*]\s(?!\[[ xX]\] )|\d+[.)]\s|---+\s*$|#{1,6}\s)|!\[|<!--|<[^>\s]+>|&(?:#\d+|\w+);/u.test(raw.replace(/\]\(<https?:\/\/[^\s<>]+>\)/g,']()')))return;
 const prefix=raw.match(/^(?:> |[-*+] \[[ xX]\] )/)?.[0]||'';
 if(!prefix&&/^\s*>/.test(raw))return;
 const text=raw.slice(prefix.length);
 const runs:Run[]=[],stack:Wrap[]=[];
 const token=/\\[\\*~[\]<>|_&#+=.)`-]|\[([^[\]\n]+)\]\((?:<(https?:\/\/[^<>\s]+)>|(https?:\/\/[^()\s]+))\)|https?:\/\/[^\s<>，。；！？、（）「」【】]+|`([^`]+)`|\*{1,3}|_{1,3}|==|~~|`/gi;
 let pos=0;
 const add=(value:string,leaf?:Wrap)=>{
   if(value)runs.push({value,wraps:leaf?[...stack,leaf]:stack.slice()});
 };
 for(let m=token.exec(text);m;m=token.exec(text)){
   let [part,label,bracket,usual,code]=m;
   add(text.slice(pos,m.index));
   if(part[0]==='\\')add(part.slice(1),{kind:'escape',open:'\\',close:''});
   else if(label){
     const url=href(bracket||usual);
     if(!url||/[*`]|~~|==/.test(label))return;
     add(label,{kind:'a',open:'[',close:part.slice(1+label.length),href:url});
   }else if(/^https?:/i.test(part)){
     part=part.replace(/[.,;:!?)\]*]+$/,'');
     const url=href(part);
     if(!url)return;
     add(part,{kind:'a',open:'',close:'',href:url});
   }else if(code)add(code,{kind:'code',open:'`',close:'`'});
   else if(part==='`')return;
   else if(part[0]==='_'&&/[a-z0-9]/i.test(text[m.index-1]||'')&&/[a-z0-9]/i.test(text[token.lastIndex]||''))add(part);
   else{
     // Close the innermost mark first in ***bold italic***.
     const top=stack.at(-1);
     if(top&&part.startsWith(top.close)){
       part=top.close;
       if(/\s/.test(text[m.index-1]||''))return;
       stack.pop();
     }else{
       part=part.slice(0,2);
       const kind=marks[part];
       if(stack.length>=5||stack.some(w=>w.kind===kind)||/\s/.test(text[m.index+part.length]||''))return;
       stack.push({kind,open:part,close:part});
     }
   }
   pos=token.lastIndex=m.index+part.length;
 }
 if(stack.length)return;
 add(text.slice(pos));
 const line={prefix,runs,visible:runs.map(r=>r.value).join('')};
 // Do not silently turn a figure, a special link or a nested list into text.
 if(line.visible.includes('](')||serialize(runs)!==text)return;
 return line;
}
function serialize(runs:Run[]){
 let result='',active:Wrap[]=[];
 for(const {value,wraps} of runs){
   if(!value)continue;
   let shared=0;
   while(shared<active.length&&active[shared]===wraps[shared])shared++;
   for(let j=active.length-1;j>=shared;j--)result+=active[j].close;
   for(let j=shared;j<wraps.length;j++)result+=wraps[j].open;
   active=wraps;
   result+=value;
 }
 for(let j=active.length-1;j>=0;j--)result+=active[j].close;
 return result;
}
export function portion(line:InlineLine,start:number,end:number){
 let pos=0;
 const runs:Run[]=[];
 for(const {value,wraps} of line.runs){
   const from=Math.max(0,start-pos),to=Math.min(value.length,end-pos);
   if(to>from)runs.push({value:value.slice(from,to),wraps});
   pos+=value.length;
   if(pos>=end)break;
 }
 return runs;
}
// Visible offsets cannot be searched in Markdown. A label may be repeated
// inside its own URL. Count the delimiters while walking each run instead.
function offsets(line:InlineLine){
 let raw=line.prefix.length,visible=0,open:Wrap[]=[];
 return line.runs.map(run=>{
   let shared=0;
   while(shared<open.length&&open[shared]===run.wraps[shared])shared++;
   for(let i=shared;i<open.length;i++)raw+=open[i].close.length;
   for(let i=shared;i<run.wraps.length;i++)raw+=run.wraps[i].open.length;
   const at={raw,visible,size:run.value.length,wraps:run.wraps};
   raw+=at.size;visible+=at.size;open=run.wraps;
   return at;
 });
}
export function sourceSpan(line:InlineLine,raw:string,start:number,end:number){
 if(start<0||start>=end||end>line.visible.length)return;
 const runs=offsets(line);
 const a=runs.find(r=>start<r.visible+r.size)!,b=runs.find(r=>end<=r.visible+r.size)!;
 const common=a.wraps.filter((w,i)=>w.kind!=='escape'&&b.wraps[i]===w).length;
 const first=a.raw+start-a.visible-a.wraps.slice(common).reduce((n,w)=>n+w.open.length,0);
 const last=b.raw+end-b.visible+b.wraps.slice(common).reduce((n,w)=>n+w.close.length,0);
 const range=serialize(portion(line,start,end).map(r=>({...r,wraps:r.wraps.slice(common)})));
 // Never cut through only one delimiter of a word or a link.
 if(raw.slice(first,last)===range)return {start:first,end:last,range};
}
export function visibleSpan(line:InlineLine,raw:string,first:number,last:number){
 const runs=offsets(line);
 const a=runs.find(r=>r.raw+r.size>first),b=runs.slice().reverse().find(r=>r.raw<last);
 if(!a||!b)return;
 const start=a.visible+Math.max(0,first-a.raw),end=b.visible+Math.min(b.size,last-b.raw);
 const span=sourceSpan(line,raw,start,end);
 if(span?.start===first&&span.end===last)return {start,end};
}
export function cutLine(line:InlineLine,start:number,end:number){
 const left=serialize(portion(line,0,start)),right=serialize(portion(line,end,line.visible.length));
 return {left:left?line.prefix+left:'',right:right?(left&&line.prefix.includes('[')?'- [ ] ':line.prefix)+right:''};
}
export function rewriteLine(line:InlineLine,value:string,at?:{start:number;end:number}){
 const before=line.visible;
 let start=0,end=before.length,stop=value.length;
 if(at&&value.startsWith(before.slice(0,at.start))&&value.endsWith(before.slice(at.end))&&
    value.length>=before.length-at.end+at.start){
   start=at.start;end=at.end;stop=value.length-before.length+end;
 }else{
   while(start<end&&start<stop&&before[start]===value[start])start++;
   while(end>start&&stop>start&&before[end-1]===value[stop-1]){end--;stop--}
 }
 const a=portion(line,0,start),b=portion(line,end,before.length);
 const replaced=portion(line,start,end),first=replaced[0]||a.at(-1)||b[0];
 const wraps=first?.wraps.filter(w=>w.kind!=='escape'&&(!replaced.length||replaced.every(r=>r.wraps.includes(w))))||[];
 const inserted=value.slice(start,stop);
 const body=serialize([...a,{value:inserted,wraps},...b]);
 if(!body)return '';
 const raw=line.prefix+body;
 if(!inserted||!line.runs.some(r=>r.wraps.length)||inlineLine(raw)?.visible===value)return raw;
 // Typed punctuation inside formatted words must stay literal.
 return line.prefix+serialize([...a,{value:inserted.replace(reserved,'\\$&'),wraps},...b]);
}
export function styleOn(b:WorkBlock,line:InlineLine,key:PaperStyle,start:number,end:number){
 if(key==='heading')return b.type==='h';
 if(key==='quote')return line.prefix==='> ';
 if(key==='todo')return line.prefix.includes('[');
 const runs=portion(line,start,end);
 return !!runs.length&&runs.every(r=>r.wraps.some(w=>w.kind===key));
}
export function styledBlock(b:WorkBlock,line:InlineLine,key:PaperStyle,start:number,end:number):WorkBlock|undefined{
 const enabled=styleOn(b,line,key,start,end);
 if(key==='heading'||key==='quote'||key==='todo'){
   const heading=key==='heading'&&!enabled;
   const prefix=!enabled&&key==='quote'?'> ':!enabled&&key==='todo'?'- [ ] ':'';
   return {...b,type:heading?'h':'p',level:heading?2:undefined,prefix:undefined,text:prefix+b.text.slice(line.prefix.length)};
 }
 const selection=line.visible.slice(start,end);
 if(!selection.trim())return;
 start+=selection.length-selection.trimStart().length;
 end-=selection.length-selection.trimEnd().length;
 const mark:Wrap={kind:key,open:markers[key],close:markers[key]};
 const selected=portion(line,start,end).map(r=>{
   const wraps=r.wraps.filter(w=>w.kind!==key);
   if(!enabled){
     const leaf=wraps.findIndex(isLeaf);
     wraps.splice(leaf<0?wraps.length:leaf,0,mark);
   }
   return {...r,wraps};
 });
 const text=line.prefix+serialize([...portion(line,0,start),...selected,...portion(line,end,line.visible.length)]);
 const next=inlineLine(text);
 if(!next||next.visible!==line.visible||styleOn(b,next,key,start,end)===enabled)return;
 return {...b,text};
}

// Inline paste must keep the paragraph prefix only once. When pasting
// inside one link or code run, insert its label as text in that run.
export function insertInline(line:InlineLine,value:string,start:number,end:number){
 const left=portion(line,0,start),right=portion(line,end,line.visible.length);
 const pasted=inlineLine(value)??plainLine(value);
 const leaf=left.at(-1)?.wraps.find(w=>isLeaf(w)&&w.kind!=='escape'&&right[0]?.wraps.includes(w));
 const visible=line.visible.slice(0,start)+pasted.visible+line.visible.slice(end);
 if(leaf)return rewriteLine(line,visible,{start,end});
 const source=line.prefix+serialize([...left,...pasted.runs,...right]);
 return inlineLine(source)?.visible===visible?source:rewriteLine(line,visible,{start,end});
}

// Split only the decoration around the selected glyphs. Link targets, escapes
// and inline code are semantic, and both sides of the edit remain balanced.
export function clearLineStyle(line:InlineLine,start=0,end=line.visible.length){
 const middle=portion(line,start,end).map(run=>({...run,wraps:run.wraps.filter(isLeaf)}));
 return serialize([...portion(line,0,start),...middle,...portion(line,end,line.visible.length)]);
}

export function clearBlockStyle(b:WorkBlock,line:InlineLine,start:number,end:number):WorkBlock|undefined{
 if(start<0||end<start||end>line.visible.length||b.code||b.type!=='p'&&b.type!=='h')return;
 const whole=start===0&&end===line.visible.length;
 const prefix=whole&&line.prefix==='> '?'':line.prefix;
 const text=prefix+clearLineStyle(line,start,end);
 const heading=whole&&b.type==='h';
 if(!heading&&text===b.text)return;
 // Removing part of a mark cannot change the visible sentence.
 if(inlineLine(text)?.visible!==line.visible)return;
 return {...b,text,...heading&&{type:'p',prefix:undefined,level:undefined}};
}
