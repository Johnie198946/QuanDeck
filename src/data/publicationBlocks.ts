import {paperStructure} from './workStructures';
import {inlineLine} from './workInline';
import type {PhotoFrame,WorkBlock,WorkLink} from './workNote';
import {chartNames,chartSvg} from './workChart';
import {readDrawing} from './workNote';
import type {CardPicture} from './agentCard';
import {publicImageLink} from './publicImageLink';

import {escapeText,sourceLink,publishedSentence,publishedPhoto,type PublicationOptions} from './sentencePublication';
export {escapeText,sourceLink,type PublicationOptions} from './sentencePublication';
export function picturesIn(blocks:WorkBlock[]){
 return Array.from(new Set(blocks.flatMap(b=>[...b.images?.map(x=>x.photo)||[],...b.card?.media?.pictures||[]])
   .map(p=>p&&publicImageLink(p.url)).filter((url):url is string=>!!url)));
}

function figure(p:CardPicture,caption:string,o:PublicationOptions,frame?:PhotoFrame){
 const url=publicImageLink(p.url),src=publishedPhoto(p,o);
 const title=caption||p.caption||p.subject;
 const captionText=[title,p.credit].filter(Boolean).join(' · ');
 return '<figure class="story"'+(frame?' data-photo-frame="'+escapeText(frame)+'"':'')+'>'+(src?'<img referrerpolicy="no-referrer" src="'+escapeText(src)+'" alt="'+escapeText(title)+'">':
     sourceLink('查看原图',p.page||url))+'<figcaption>'+sourceLink(captionText,p.page)+
     (p.license?' · '+sourceLink(p.lic||'许可',p.license):'')+'</figcaption></figure>';
}
function illustration(b:WorkBlock){
 const image=b.images?.[0],art=readDrawing(image?.drawing);
 if(!art)return '<p>'+escapeText(b.text)+'</p>';
 return '<figure class="story"><svg role="img" aria-label="'+escapeText(b.text)+'" viewBox="0 0 640 '+(art.labels?.length?410:360)+'"><rect width="640" height="360" fill="'+art.background+'"/>'+
     art.paths.map(([path,fill,stroke,width])=>'<path d="'+escapeText(path)+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"/>').join('')+
     (art.labels?.length?'<rect y="360" width="640" height="50" fill="#faf9f6"/>'+art.labels.map((t,i,a)=>
       '<text x="'+(i+.5)*640/a.length+'" y="391" fill="#243747" font-size="'+(a.length===4?16:18)+'" font-weight="600" text-anchor="middle">'+escapeText(t)+'</text>').join(''):'')+
     '</svg><figcaption>'+escapeText(image?.caption||b.text)+'</figcaption></figure>';
}

type Render=(s:string)=>string;
// Only allow the same typed marks as the right-hand paper. Citations are
// resolved on text nodes, never inside URLs, tags or code.
export function printedText(raw:string,cite:Render=escapeText){
 const line=inlineLine(raw);
 if(!line||line.prefix)return cite(raw).replace(/\*\*([^\n*]{1,600})\*\*/g,'<strong>$1</strong>');
 return line.runs.map(({value,wraps})=>{
   let text=wraps.some(w=>w.kind==='a'||w.kind==='code')?escapeText(value):cite(value);
   for(const {kind,href} of [...wraps].reverse()){
     if(kind==='a')text=sourceLink(value,href);
     else if(kind!=='escape')text='<'+kind+'>'+text+'</'+kind+'>';
   }
   return text;
 }).join('');
}
export function printedParagraph(text:string,pretty:Render=printedText){
 if(!text.trim())return '';
 // Shared link previews are still useful without the app or network. The
 // export never tries to fetch a pasted thumbnail or a private attachment.
 const link=/^\[([^\n]*)\]\(<(https?:\/\/[^\s<>]+)> "预览卡片"\)$/i.exec(text);
 if(link){
   const url=publicImageLink(link[2]),title=link[1].replace(/\\([\[\]\\])/g,'$1');
   return '<div class="written-link">'+(url?'<small>'+escapeText(new URL(url).hostname)+'</small>':'')+
     sourceLink(title||url||'网页',url)+'</div>';
 }
 const file=/^!\[([^\n]*)\]\(attachment:[\w-]+\)$/.exec(text);
 if(file)return '<p class="written-file">本机附件 · '+escapeText(file[1]||'图片')+'</p>';
 const structure=paperStructure({id:'',text,type:'p'});
 if(structure?.cells)return matrix(structure.cells[0],structure.cells.slice(1),pretty);
 if(structure?.items)return checks(structure.items,structure.ticks||[],pretty);
 const line=inlineLine(text);
 if(line?.prefix==='> ')return '<blockquote class="quote">'+pretty(text.slice(2))+'</blockquote>';
 if(line?.prefix.includes('[')){
   const done=/\[[xX]\]/.test(line.prefix);
   return '<p class="written-task" data-done="'+done+'">'+(done?'☑　':'☐　')+pretty(text.slice(line.prefix.length))+'</p>';
 }
 return '<p>'+pretty(text)+'</p>';
}
export const writtenStyle='.written-link{border:1px solid #dbdfdf;border-radius:12px;margin:16px 0;padding:12px 16px;break-inside:avoid;overflow-wrap:anywhere}.written-link small,.written-file{display:block;color:#57666a;font-size:13px}.written-link a{font-size:16px;font-weight:600}.story[data-photo-frame] img{width:100%;max-height:none;object-fit:cover}.story[data-photo-frame=wide] img{aspect-ratio:2.1}.story[data-photo-frame=square] img{aspect-ratio:1;width:min(100%,490px)}.story[data-photo-frame=natural] img{aspect-ratio:auto;height:auto}mark{color:inherit;background:#fff0b9;border-radius:.15em}.written-task[data-done=true]{text-decoration:line-through;color:#777}';
function matrix(columns:string[],rows:string[][],pretty:Render){
 return '<div class="scroll" tabindex="0"><table><thead><tr>'+columns.map(c=>'<th scope="col">'+pretty(c)+'</th>').join('')+
   '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+pretty(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
const partTitle=(name:string)=>name?'<h4 class="part">'+escapeText(name)+'</h4>':'';
function checks(items:string[],ticks:boolean[],pretty:Render){
 return '<ul class="checks">'+items.map((t,i)=>'<li class="'+(ticks[i]?'checked':'')+'"><b aria-label="'+(ticks[i]?'已完成':'待办')+'">'+(ticks[i]?'✓':'○')+'</b><span>'+pretty(t)+'</span></li>').join('')+'</ul>';
}
function track(items:string[],pretty:Render){
 return '<ol class="track">'+items.map(t=>'<li><div>'+pretty(t)+'</div></li>').join('')+'</ol>';
}
export function publicationBlock(b:WorkBlock,pretty:Render,o:PublicationOptions,refs:WorkLink[]){
 const {type,text}=b;
 if(type==='h'){
   const level=Math.max(3,Math.min(6,Math.round(b.level||3)));
   return '<h'+level+'>'+pretty(text)+'</h'+level+'>';
 }
 if(type==='quote')return '<blockquote class="quote">'+pretty(text)+'</blockquote>';
 if(type==='matrix'&&b.cells?.length){
   const table=matrix(b.cells[0],b.cells.slice(1),pretty);
   const spec=b.chart,svg=spec&&chartSvg(b.cells,spec,text);
   if(!spec)return partTitle(text)+table;
   if(!svg)return partTitle(text+(spec.unit?'（'+spec.unit+'）':''))+table+
     (spec.caption?'<p class="caption">'+pretty(spec.caption)+'</p>':'')+
     (spec.source?'<p class="caption">来源 · '+pretty(spec.source)+'</p>':'');
   return '<figure class="chart"><header><h4>'+pretty(text)+'</h4><span>'+chartNames[spec.kind]+(spec.unit?' · '+escapeText(spec.unit):'')+'</span></header>'+
     '<div class="plot" role="group" aria-label="图表绘图区" tabindex="0">'+svg+'</div><figcaption>'+(spec.caption?'<b>'+pretty(spec.caption)+'</b>':'')+
     (spec.source?'<small>来源 · '+pretty(spec.source)+'</small>':'')+'</figcaption>'+
     '<details><summary>查看数据表</summary>'+table+'</details></figure>';
 }
 if(type==='flow')return partTitle(text)+track(b.items||[],pretty);
 if(type==='checklist')return partTitle(text)+checks(b.items||[],b.ticks||[],pretty);
 if(type==='photo'&&b.images?.length)return b.images.map(i=>i.photo?figure(i.photo,i.caption,o,i.frame):'').join('');
 if(type==='illustration')return illustration(b);
 if(type==='card'&&b.card){
   const {design}=b.card;
   const sources=design?.references.map(s=>{
     const i=refs.findIndex(r=>s.url===r.url)+1;
     return i?'<a href="#ref-'+i+'">['+i+']</a>':sourceLink(s.title||s.url,s.url);
   });
   return publishedSentence(b.card,pretty,o,sources);
 }
 if(b.code)return '<pre class="code">'+escapeText(text)+'</pre>';
 return printedParagraph(text,pretty);
}
