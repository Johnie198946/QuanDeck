import {cardPlaceIcon,type PlaceSymbol} from './maps/placeSymbol';
import {placePathMarkup,travelIcons} from './maps/transportShapes';
import {publicImageLink} from './publicImageLink';
import {isRaster} from './exportImages';
import {projectSentence} from './sentenceProjection';
import {templates,isChecklist,type TemplateId} from './sentenceTemplates';
import {compareValues,progressOf,cardSums,type SentenceFields} from './sentenceCards';
import type {CardDesign,CardPicture} from './agentCard';

export const escapeText=(s='')=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export const sourceLink=(s:string,url?:string)=>{
 const target=publicImageLink(url);
 return target?'<a href="'+escapeText(target)+'" rel="noreferrer noopener" target="_blank">'+escapeText(s)+'</a>':escapeText(s);
};
export type PublicationOptions={project?:string;images?:ReadonlyMap<string,string>;offline?:boolean;localImages?:ReadonlySet<string>};

// HTML files also open in a sandbox without the app, scripts or stylesheets.
// Only the validated projection, never the serialized note or a model's HTML,
// supplies content. Keep the image policy identical to the rest of the paper.
export function publishedPhoto(p:CardPicture,o:PublicationOptions){
 const url=publicImageLink(p.url),cached=url&&o.images?.get(url);
 return isRaster(cached)?cached:o.offline||url&&o.localImages?.has(url)?undefined:url;
}
export function photoCredit(p:CardPicture){
 return sourceLink([p.subject||p.caption,p.credit].filter(Boolean).join(' · '),p.page||p.url)+
    (p.lic||p.license?' · '+sourceLink(p.lic||'许可',p.license):'');
}
function album(pictures:CardPicture[],o:PublicationOptions){
 if(!pictures.length)return '';
 const photos=pictures.map(p=>{
   const src=publishedPhoto(p,o),title=p.subject||p.caption||'实景照片',link=publicImageLink(p.page)||publicImageLink(p.url);
   if(!src)return '';
   const content='<img alt="'+esc(p.caption||title)+'" referrerpolicy="no-referrer" src="'+esc(src)+'"><span>'+esc(title)+'</span>';
   return link?'<a target="_blank" rel="noreferrer noopener" href="'+esc(link)+'">'+content+'</a>':'<div>'+content+'</div>';
 }).filter(Boolean);
 return (photos.length?'<div class="np-album">'+photos.join('')+'</div>':'')+
   '<details class="np-credit"'+(photos.length<pictures.length?' open':'')+'><summary>图片来源 · '+pictures.length+'</summary>'+
   pictures.map((p,i)=>'<div>'+(i+1)+' · '+photoCredit(p)+'</div>').join('')+'</details>';
}
const esc=escapeText;
const iconPaths={
 calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
 check:'M4 4h16v16H4zM8 12l3 3 6-7',
 chart:'M4 3v17h17M9 15V8m5 7V4m5 11v-5',
 list:'M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2',
 route:'M6 3v7c0 4 3 5 6 5h8m-4-4 4 4-4 4M6 16v5',
 flask:'M9 3h6m-5 0v7L4 20h16l-6-10V3M7 14h10',
 sheet:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h5',
 quote:'M4 4h16v13H9l-5 4zM8 9h8m-8 4h6',
};
type CardSymbol=keyof typeof iconPaths|PlaceSymbol;
function glyph(icon:CardSymbol){
 // Paths and transformations are bundled artwork. Never serialize a name or URL from the note.
 const travel=Object.prototype.hasOwnProperty.call(travelIcons.placeShapes,icon);
 const path=travel?placePathMarkup(icon as PlaceSymbol):'<path d="'+iconPaths[icon as keyof typeof iconPaths]+'"/>';
 return '<svg '+(travel?'data-place-icon="'+icon+'" ':'')+'aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
}
const symbols:Record<TemplateId,CardSymbol>={
 visit:'map-pin',day:'calendar',ticket:'airplane',stay:'bed',food:'fork-knife',route:'route',cost:'shopping-bag',
 measure:'chart',options:'list',sample:'flask',voice:'quote',claim:'sheet',verify:'check',
 brief:'sheet',milestone:'route',change:'route',digest:'list',accept:'chart',action:'check',
 support:'quote',memo:'sheet',schedule:'calendar',todo:'check'
};
type Pretty=(s:string)=>string;
const width=(n:number)=>' style="width:'+Math.min(100,Math.max(0,Number.isFinite(n)?n:0))+'%"';
// Keep composed cards on the same visual grammar in all four editions.
// Each data part has its own static view, with the checklist cursor shared
// across parts exactly as in AgentFace.
function composedFace(design:CardDesign,checks:string,pretty:Pretty,references:string[]){
 const parts=['<div class="np-title">'+pretty(design.title)+'</div>'];
 if(design.summary)parts.push('<div>'+pretty(design.summary)+'</div>');
 let check=0;
 for(const {kind,title,rows,columns} of design.parts){
   const start='<div class="np-part" data-part="'+kind+'">'+(title?'<div class="np-section">'+pretty(title)+'</div>':'');
   const group=(cls:string,render:(row:string[],i:number)=>string)=>'<div class="np-'+cls+'">'+rows.map(render).join('')+'</div>';
   const tail=(r:string[])=>r.filter(Boolean).map(v=>'<span>'+pretty(v)+'</span>').join('');
   let content:string;
   if(kind==='matrix'){
     const sizes=Array.from({length:Math.max(columns.length,...rows.map(r=>r.length))},(_,i)=>i);
     content='<div class="np-scroll" tabindex="0"><table>'+
       (columns.length?'<thead><tr>'+sizes.map(j=>'<th scope="col">'+pretty(columns[j]||'')+'</th>').join('')+'</tr></thead>':'')+
       '<tbody>'+rows.map(r=>'<tr>'+sizes.map(j=>j?'<td>'+pretty(r[j]||'')+'</td>':'<th scope="row">'+pretty(r[0]||'')+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
   }else if(kind==='flight'){
     content=group('flights',([number,airline,from,to,depart,arrive])=>
       '<div><div class="np-air">'+pretty(airline||'')+'　<b>'+esc(number)+'</b></div><div class="np-pass">'+
       '<div><b>'+esc(depart)+'</b>'+pretty(from||'')+'</div><div>'+glyph('airplane')+'</div>'+
       '<div><b>'+esc(arrive)+'</b>'+pretty(to||'')+'</div></div></div>');
   }else if(kind==='checklist'){
     content=group('tasks',r=>{
       const done=checks[check++]==='1';
       return '<div data-done="'+done+'">'+(done?'☑　':'☐　')+pretty(r.filter(Boolean).join(' · '))+'</div>';
     });
   }else if(kind==='numbers'||kind==='columns'){
     content=group('pair',([first,second,...rest])=>'<div><strong>'+pretty(first||'')+'</strong>'+
       (second?'<b>'+pretty(second)+'</b>':'')+tail(rest)+'</div>');
   }else if(kind==='route'||kind==='timeline'){
     content=group('trail',([stop,title,...extra])=>'<div><span>'+pretty(stop||'')+
       '</span><i></i><div><strong>'+pretty(title||'')+'</strong>'+tail(extra)+'</div></div>');
   }else content=group(kind==='quote'?'quotations':'paragraphs',r=>'<div>'+tail(r)+'</div>');
   parts.push(start+content+'</div>');
 }
 if(references.length)parts.push('<div class="np-meta">资料来源　'+references.join(' · ')+'</div>');
 return parts.join('');
}
export function publishedSentence(card:SentenceFields,pretty:Pretty,o:PublicationOptions,references:string[]=[]){
 const {template:id,text,checks,design,media}=card,template=templates[id];
 const data=projectSentence(text,id),{fields:f,steps}=data;
 const symbol=cardPlaceIcon(id,f.title||'')||symbols[id];
 const label=design?design.label||'自定义卡片':template.name;
 const tone=design?media?.pictures.length?'apricot':design.parts.some(p=>p.kind==='flight'||p.kind==='matrix')?'blue':'iris':template.tone;
 const todo=!design&&isChecklist(id)&&steps.length;
 const count=todo?'<span>'+steps.filter((_,i)=>checks[i]==='1').length+' / '+steps.length+'</span>':'';
 const title=(s:string)=>s?'<div class="np-title">'+pretty(s)+'</div>':'';
 const caption=(...values:string[])=>values.some(Boolean)?'<div class="np-meta">'+pretty(values.filter(Boolean).join('　·　'))+'</div>':'';
 const group=(cls:string,fn:(s:typeof steps[number],i:number)=>string)=>'<div class="np-'+cls+'">'+steps.map(fn).join('')+'</div>';
 function face(){
   if(design)return composedFace(design,checks,pretty,references);
   const pair=compareValues(data);
   if(pair){
     const {from,to,delta,rate}=pair,limit=Math.max(Math.abs(from),Math.abs(to),1e-8);
     return title(f.title)+caption(f.sample)+[from,to].map((v,i)=>'<div class="np-bar"><span>'+(i?'现在':'原来')+
       '</span><div><i'+width(100*Math.abs(v)/limit)+'></i></div><b>'+v+' '+esc(f.unit)+'</b></div>').join('')+
       '<div class="np-accent">'+esc([delta,rate&&'约 '+rate].filter(Boolean).join(' · '))+'</div>';
   }
   if(todo)return group('tasks',({value},i)=>'<div data-done="'+(checks[i]==='1')+'">'+(checks[i]==='1'?'☑　':'☐　')+pretty(value||'')+'</div>');
   if(id==='ticket'&&f.from&&f.to)return '<div class="np-pass"><div><b>'+esc(f.depart)+'</b>'+pretty(f.from)+'</div><div>'+
     esc([f.airline,f.number].filter(Boolean).join(' '))+glyph('airplane')+'</div><div><b>'+esc(f.arrive)+'</b>'+pretty(f.to)+'</div></div>'+caption(f.dateText,f.state);
   if(['day','milestone','route'].includes(id)&&steps.length)return (id==='day'&&!f.span?title(f.dateText):'')+
     group('trail',(s,i)=>'<div><span>'+esc(s.label||String(i+1).padStart(2,'0'))+'</span><i></i><strong>'+pretty(s.title||s.value||'')+'</strong>'+
       (s.action?'<span>'+pretty(s.action)+'</span>':'')+'</div>');
   if(['visit','stay','food','schedule'].includes(id)&&f.title)return '<div class="np-place">'+glyph(symbol)+'<div>'+title(f.title)+
     caption(f.dateText,f.endText&&'至 '+f.endText,f.time,f.nights,f.meal,f.action)+(f.detail?pretty(f.detail):'')+'</div></div>';
   if(id==='voice'&&f.quote)return '<div class="np-voice">'+pretty(f.quote)+caption(f.who&&'—　'+f.who)+'</div>';
   if(id==='sample'&&f.value)return '<div class="np-sample"><b>'+esc(f.value)+' <span>'+esc(f.unit)+'</span></b><div>'+pretty(f.detail||'')+'</div></div>';
   if(id==='cost'&&steps.length)return group('prices',s=>'<div>'+pretty(s.label||'')+'<b>'+esc(s.unit)+' '+Number(s.value).toLocaleString('zh-CN')+'</b></div>')+
     cardSums(data).map(s=>'<div class="np-sum">小计<b>'+esc(s)+'</b></div>').join('');
   if(id==='accept'&&steps.length){
     const total=progressOf(data);
     return (total?title('共 '+total.total+' '+total.unit)+group('stack',s=>'<i'+width(100*Number(s.value)/total.total)+'></i>'):'')+
       group('numbers',s=>'<span>'+esc(s.label)+' <b>'+esc(s.value)+'</b> '+esc(s.unit)+'</span>');
   }
   if(id==='change'&&f.after)return '<div class="np-change">'+pretty(f.before||'')+'　→　<b>'+pretty(f.after)+'</b></div>'+caption(steps.map(s=>s.value).join('、'));
   if(id==='brief'||(['options','support','claim','digest'].includes(id)&&steps.length))return (id==='brief'?title(f.title)+pretty(f.detail||''):'')+
     group(id==='options'?'pair':'rows',s=>'<div>'+(s.label?'<strong>'+esc(s.label)+'</strong>':'')+'<span>'+pretty(s.value||'')+'</span></div>');
   return '<div class="np-memo">'+pretty(text)+'</div>';
 }
 return '<section class="note-card np-'+tone+'" data-template="'+(design?'agent':id)+'" aria-label="'+esc(label)+'">'+
    '<div class="np-head">'+glyph(design?'sheet':symbol)+'<strong>'+esc(label)+'</strong>'+count+'</div>'+
    '<div class="np-face">'+album(media?.pictures||[],o)+face()+'</div></section>';
}
