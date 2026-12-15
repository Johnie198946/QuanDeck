import type {briefingSections} from '../../src/data/leadershipBriefing';
import {Icon} from '../../src/components/ui/Icon';
import {isGuidePhoto} from './projectGuideEdits';
import {OutcomeMarkdown} from './ProjectOutcomeNote';
import type {BriefingEntry} from './BriefingEditor';

// Keep tables, lists and code together. Only author-defined topic headings start slides.
function topics(text:string) {
  const parts:string[][]=[[]];
  let fence='';
  for(const line of text.split('\n')){
    const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(marker){
      if(!fence)fence=marker[1];
      else if(marker[1].startsWith(fence)&&!marker[2].trim())fence='';
    }
    if(!fence && /^###\s+\S/.test(line) && parts[parts.length-1].some(line=>line.trim()))parts.push([]);
    parts[parts.length-1].push(line);
  }
  return parts.map(lines=>lines.join('\n').trim());
}

export function briefingSlides(entries:BriefingEntry[]) {
  return entries.flatMap(({entry},section)=>topics(entry.text).map((body,part)=>({
    section,part,body,photo:part?undefined:entry.displayFigure,
  })));
}

export function BriefingSlides({title,schedule,pages,index,onTurn,sources}:{
  sources:{id:string;title:string}[];title:string;schedule:typeof briefingSections;pages:ReturnType<typeof briefingSlides>;index:number;onTurn:(step:number)=>void;
}) {
  const {section,body,photo,part}=pages[index];
  const item=schedule[section];
  const cited=sources.filter(source=>body.includes('['+source.id+']'));
  const sourceText=cited.map(row=>row.id+' · '+row.title).join('　');
  const copy=body.replace(/[ \t]*\[(S\d+)\](?!\()/g,(token,id:string)=>cited.some(row=>row.id===id)?'':token);
  const hasPhoto=photo && isGuidePhoto(photo.url);
  return <>
    <div className="qbr-screen" data-section={section} tabIndex={0} aria-label="演示页，按左右方向键翻页">
      <div className="qbr-slide" data-has-lead={section===0||undefined} aria-live="polite" key={index}>
        <header><span>{title}</span><b>0{section+1}　{item.title}</b></header>
        <div className="qbr-slide-content">
          {body?<OutcomeMarkdown text={copy}/>:!hasPhoto && <><h3>{item.question}</h3><p>{item.guidance}</p></>}
          {hasPhoto && <figure><img src={photo.url} alt={photo.caption||item.title}/>{photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>}
        </div>
        <footer><span title={sourceText}>{body||hasPhoto?sourceText||item.title:'撰写提示'}</span><small>{String(index+1).padStart(2,'0')} / {String(pages.length).padStart(2,'0')}</small></footer>
      </div>
    </div>
    <div className="qbr-steps">
      <button className="qbr-round" type="button" disabled={!index} aria-label="上一页" onClick={()=>onTurn(-1)}><Icon name="chevron-left" size={14}/></button>
      <div>{pages.map((page,n)=><button type="button" aria-current={n===index?'page':undefined}
        key={n} aria-label={schedule[page.section].title+'，第 '+(n+1)+' 页'} onClick={()=>onTurn(n-index)}/>)}</div>
      <button className="qbr-round" type="button" disabled={index===pages.length-1} aria-label="下一页" onClick={()=>onTurn(1)}><Icon name="chevron-right" size={14}/></button>
      <span>{item.title}{part?' · '+(part+1):''}</span>
    </div>
  </>;
}

export function BriefingAgenda({schedule,current,onChoose}:{schedule:typeof briefingSections;current:number;onChoose:(section:number)=>void}) {
  return <nav aria-label="汇报节奏" className="qbr-agenda">
    <header><strong><Icon name="clock" size={15}/>20 分钟汇报</strong><span>建议篇幅</span></header>
    {schedule.map((part,i)=><button type="button" key={part.title} aria-current={i===current?'step':undefined} onClick={()=>onChoose(i)}>
      <small>0{i+1}</small><b>{part.title}</b><i><span style={{width:(part.weight/30*100)+'%'}}/></i>
      <span>{part.weight}%</span><span>{part.weight/5} 分钟</span><span>{part.pages}</span>
    </button>)}
  </nav>;
}
