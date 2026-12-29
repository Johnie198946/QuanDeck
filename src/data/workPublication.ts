import {inlineLine} from './workInline';
import type {KnowledgeNote} from './knowledgeNotes';
import {chapterLabel} from './researchOutline';
import {workCitations} from './workCitations';
import type {WorkBlock} from './workNote';
import {editionNames,studyModes} from './workEditions';
import {readPaper} from './workPaper';
import {escapeText as esc,sourceLink,publicationBlock,printedParagraph,printedText,writtenStyle,type PublicationOptions} from './publicationBlocks';
import {sentencePrintStyle} from './sentencePrintStyle';
import {publicationArt,publicationStyle} from './publicationArt';

type Chapter={title:string;blocks:WorkBlock[]};

function chapters(blocks:WorkBlock[]){
 const rows:Chapter[]=[];
 const meaningful=blocks.filter(b=>b.type!=='p'||b.text.trim());
 const lead=meaningful[0]?.type==='p'&&!meaningful[0].code&&meaningful[0].text.length<=310&&
   !/\n|^!\[|^>|^[-+*] \[| "预览卡片"\)$/.test(meaningful[0].text)?meaningful.shift():undefined;
 const rank=Math.min(2,...meaningful.filter(b=>b.type==='h').map(b=>b.level||2));
 for(const b of meaningful){
   if(b.type==='h'&&(b.level||2)<=rank)rows.push({title:b.text,blocks:[]});
   else {
     if(!rows.length)rows.push({title:'',blocks:[]});
     rows.at(-1)!.blocks.push(b);
   }
 }
 return {lead,rows};
}

// Each turn numbers its own citations. Renumber only those attached to content
// actually accepted in the paper. Neither conversation nor rejected drafts leak.
export function workPublication(note:KnowledgeNote,options:PublicationOptions={}){
 const paper=readPaper(note),{edition,title,blocks}=paper;
 const mode=edition?.kind||'note',name=edition?editionNames[edition.kind]:'工作笔记';
 const lens=edition?.kind==='study'?studyModes[edition.lens||'insight']?.name:'';
 const {sources,numbering}=workCitations(note,paper);
 const {lead,rows}=chapters(blocks);
 const pretty=(b:WorkBlock)=>(raw:string)=>printedText(raw,value=>esc(value)
   .replace(/\[(?:s)?(\d{1,3})\]/gi,(str,k)=>{
      const n=numbering.get(b.id)?.[Number(k)-1];
      return n?'<sup><a href="#ref-'+n+'" aria-label="来源 '+n+'">['+n+']</a></sup>':str;
   }));
 const titleText=title||name;
 const twoLines=titleText.match(/^(.{2,20}：)(.{3,24})$/u);
 const coverTitle=twoLines?esc(twoLines[1])+'<br>'+esc(twoLines[2]):esc(titleText);
 const study=mode==='study';
 const top=[options.project,study?'':name,lens].filter(Boolean).join(' · ');
 const intro=lead?printedParagraph(lead.text,pretty(lead)):'';
 const chapterCount=rows.filter(c=>c.title).length;
 const date=Number.isFinite(Date.parse(note.updatedAt))?new Date(note.updatedAt).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'}):'';
 let count=0;
 const labels=rows.map((c,i)=>c.title?'<a href="#ch-'+i+'">'+esc(inlineLine(c.title)?.visible??c.title)+'</a>':'').join('');
 const content=rows.map((c,i)=>{
   const label=chapterLabel(c.title);
   const heading=c.title?'<h2><span>'+String(++count).padStart(2,'0')+'</span>'+printedText(label)+'</h2>':'';
   return '<section class="chapter" id="ch-'+i+'">'+heading+c.blocks.map(b=>publicationBlock(b,pretty(b),options,sources)).join('')+'</section>';
 }).join('');
 const sites=sources.length?'<section class="chapter" id="sources"><h2>资料来源</h2><ol class="sources">'+sources.map((l,i)=>
    '<li id="ref-'+(i+1)+'"><div>'+sourceLink(l.title||new URL(l.url).hostname,l.url)+
    (l.detail?'<small>'+esc(l.detail)+'</small>':'')+'</div></li>').join('')+'</ol></section>':'';
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
   '<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:'+(options.offline?'':' https:')+'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
   '<title>'+esc(title||name)+'</title><style>'+publicationStyle+writtenStyle+(blocks.some(b=>b.card)?sentencePrintStyle:'')+'</style></head><body class="'+esc(mode)+'" id="top">'+
   '<nav aria-label="目录"><div><a href="#top">'+esc(name)+'</a>'+labels+(sites?'<a href="#sources">资料来源</a>':'')+'</div></nav>'+
   '<main><header class="cover"><div><span class="kicker">'+esc(top)+'</span><h1>'+coverTitle+'</h1>'+
   (study?'':intro)+'<time>'+esc(date)+'</time>'+(study&&chapterCount?'<small>·　'+chapterCount+' 个章节</small>':'')+
   '</div><figure>'+publicationArt(mode)+'</figure></header>'+
   (study&&intro?'<div class="abstract"><strong>摘要</strong>'+intro+'</div>':'')+
   content+sites+'</main><footer class="end"><span>'+esc(options.project||title||name)+'</span><a href="#top">回到开头 ↑</a></footer></body></html>';
}
