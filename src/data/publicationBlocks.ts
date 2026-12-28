import type {WorkBlock,WorkLink} from './workNote';
import {chartNames,chartSvg} from './workChart';
import {readDrawing} from './workNote';
import type {CardPart,CardPicture} from './agentCard';
import {publicImageLink} from './publicImageLink';

export const escapeText=(s='')=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export const sourceLink=(s:string,url?:string)=>{
 const target=publicImageLink(url);
 return target?'<a href="'+escapeText(target)+'" rel="noreferrer noopener" target="_blank">'+escapeText(s)+'</a>':escapeText(s);
};
export type PublicationOptions={project?:string;images?:ReadonlyMap<string,string>;offline?:boolean};
export function picturesIn(blocks:WorkBlock[]){
 return Array.from(new Set(blocks.flatMap(b=>[...b.images?.map(x=>x.photo)||[],...b.card?.media?.pictures||[]])
   .map(p=>p&&publicImageLink(p.url)).filter((url):url is string=>!!url)));
}

function figure(p:CardPicture,caption:string,o:PublicationOptions){
 const url=publicImageLink(p.url),cached=url&&o.images?.get(url);
 const embedded=cached&&/^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z\d+/]+=*$/.test(cached);
 const src=embedded?cached:o.offline?undefined:url;
 const title=caption||p.caption||p.subject;
 const captionText=[title,p.credit].filter(Boolean).join(' · ');
 return '<figure class="story">'+(src?'<img referrerpolicy="no-referrer" src="'+escapeText(src)+'" alt="'+escapeText(title)+'">':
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
function cardBody(p:CardPart,pretty:Render,ticks:boolean[]){
 if(p.kind==='matrix')return matrix(p.columns,p.rows,pretty);
 const items=p.rows.map(r=>r.join(' · '));
 if(p.kind==='timeline'||p.kind==='route'||p.kind==='flight')return track(items,pretty);
 if(p.kind==='checklist')return checks(items,ticks.splice(0,items.length),pretty);
 if(p.kind==='numbers'||p.kind==='columns')return '<ul class="cues">'+p.rows.map(r=>
   '<li><strong>'+pretty(r[0]||'')+'</strong>'+pretty(r.slice(1).join(' · '))+'</li>').join('')+'</ul>';
 return items.map(t=>p.kind==='quote'?'<blockquote class="quote">'+pretty(t)+'</blockquote>':'<p>'+pretty(t)+'</p>').join('');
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
 if(type==='photo'&&b.images?.length)return b.images.map(i=>i.photo?figure(i.photo,i.caption,o):'').join('');
 if(type==='illustration')return illustration(b);
 if(type==='card'&&b.card?.design){
   const {design,media,checks}=b.card,ticks=Array.from(checks,v=>v==='1');
   const sources=design.references.map(s=>refs.findIndex(r=>s.url===r.url)+1).filter(Boolean);
   return partTitle(design.title)+(design.summary?'<p>'+pretty(design.summary)+'</p>':'')+
    design.parts.map(p=>partTitle(p.title)+cardBody(p,pretty,ticks)).join('')+
    (media?.pictures.map(p=>figure(p,p.caption||p.subject,o)).join('')||'')+
    (sources.length?'<div class="caption">资料来源 '+sources.map(i=>'<a href="#ref-'+i+'">['+i+']</a>').join(' ')+'</div>':'');
 }
 if(b.code)return '<pre class="code">'+escapeText(text)+'</pre>';
 return text.trim()?'<p>'+pretty(text)+'</p>':'';
}
