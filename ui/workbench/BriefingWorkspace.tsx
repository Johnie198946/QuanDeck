import {useEffect,useRef,useState,type ReactNode} from 'react';
import {briefingPreferences} from '../../src/data/briefingPreferences';
import {briefingAudiences,briefingSchedule,splitBriefing} from '../../src/data/leadershipBriefing';
import type {KnowledgeNote,KnowledgeLibrary} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {Icon} from '../../src/components/ui/Icon';
import {isHtmlDocument} from '../../src/components/results/OutputPreview';
import {standaloneHtml} from '../../src/components/runtime/htmlAnnotation';
import type {GuideChapter} from './projectSpaceGuideData';
import type {ProjectCollectionItem} from './projectSpaceCollectionData';
import {chapterView,saveBriefingSettings} from './projectGuideEdits';
import {ProjectGuideChapter} from './ProjectGuideChapter';
import {ProjectOutcomeContent,OutcomeMarkdown} from './ProjectOutcomeNote';
import {BriefingOptions} from './BriefingOptions';
import {BriefingStage} from './BriefingStage';
import {BriefingAgenda,BriefingSlides,briefingSlides} from './BriefingSlides';
import {BriefingEditor,briefingEntry} from './BriefingEditor';
import './briefing.css';

interface Props {
  showPresentation?:boolean;
  snapshot:Snapshot;note?:KnowledgeNote;library:KnowledgeLibrary;chapters:GuideChapter[];
  versionId?:string;title:string;controls:ReactNode;organize:ReactNode;
  materials:Map<string,ProjectCollectionItem>;id:string;
  onOpenWorkflow?:(taskId:string,itemId?:string)=>void;onOpenMaterial?:(id:string)=>void;
}

export function BriefingWorkspace({showPresentation,snapshot,note,library,chapters,versionId,title,controls,organize,materials,id,onOpenWorkflow,onOpenMaterial}:Props) {
  const {project}=snapshot;
  const [pending,setPending]=useState<Parameters<typeof saveBriefingSettings>[2]>();
  const [error,setError]=useState('');
  const [page,setPage]=useState(0);
  const [selected,select]=useState<string|undefined>(showPresentation?'upload':undefined);
  const stage=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!showPresentation||!note?.projectBriefing?.presentation)return;
    select('upload');
    const frame=requestAnimationFrame(()=>{
      const picker=stage.current?.querySelector('select');
      picker?.focus({preventScroll:true});
      picker?.scrollIntoView({block:'nearest'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[showPresentation,!!note?.projectBriefing?.presentation]);
  const left=useRef<HTMLDivElement>(null);
  const settings=versionId?undefined:note?.projectBriefing;
  const {audience,innovation}={...briefingPreferences(project,settings),...pending};
  const schedule=briefingSchedule(innovation);
  const documents:GuideChapter[]=[],other:GuideChapter[]=[];
  const organized=chapters.find(chapter=>chapter.outcome?.template==='briefing');
  const original=organized && chapterView(note,versionId,organized);
  const generatedFor=organized?.outcome?.briefingPreferences;
  const stale=generatedFor && (generatedFor.audience!==audience || generatedFor.innovation!==innovation);
  const content=splitBriefing(original?.text??'');
  for(const chapter of chapters) {
    if(chapter===organized)continue;
    const text=chapterView(note,versionId,chapter).text;
    const html=standaloneHtml(text);
    const files=chapter.attachments?.filter(isHtmlDocument)??[];
    if(html||files.length||chapter.confirmedBriefing){
      documents.push({...chapter,attachments:files,links:[],text:html??(chapter.confirmedBriefing?text:'')});
      const attachments=chapter.attachments?.filter(file=>!isHtmlDocument(file));
      if(!html || attachments?.length || chapter.links?.length)
        other.push({...chapter,confirmedBriefing:undefined,attachments,text:html?'':chapter.text});
    } else other.push(chapter);
  }
  const entries=schedule.map((section,i)=>briefingEntry(note,versionId,section.title,content.sections[i]));
  const slides=briefingSlides(entries);
  const index=Math.min(page,slides.length-1);
  const current=slides[index].section;
  const turn=(step:number)=>setPage(Math.max(0,Math.min(slides.length-1,index+step)));
  const choose=(section:number)=>{
    setPage(slides.findIndex(slide=>slide.section===section));
    select('slides');
  };
  const shared={project,library,materials,onMaterial:onOpenMaterial};
  const live=!versionId;
  const populated=entries.some(({entry})=>entry.text || entry.displayFigure);
  const showSections=live || populated;
  async function save(patch:Parameters<typeof saveBriefingSettings>[2]) {
    setPending(patch);setError('');
    try {await saveBriefingSettings(project,settings?.revision,patch);}
    catch(cause){setError(cause instanceof Error?cause.message:'汇报设置保存失败。');}
    finally{setPending(undefined);}
  }
  return <>
    <div className="qbr-bar">
      {controls}
      {live && <BriefingOptions audience={audience} innovation={innovation} disabled={!!pending} save={save}/>}
      {organize}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="qbr-columns">
      <div ref={left} className="qbr-text">
        <header>
          <h2>{original?.title || (live?'阶段性业务汇报':title)}</h2>
          {live && <p>{briefingAudiences[audience].label}重点关注{briefingAudiences[audience].focus}</p>}
          {live && stale && <p role="status">汇报设置已更改。重新整理后，正文会按新设置生成，手动编辑的章节会保留。</p>}
        </header>
        {content.intro && <OutcomeMarkdown text={content.intro}/>}
        {original?.displayFigure && <figure><img src={original.displayFigure.url} alt={original.displayFigure.caption}/></figure>}
        {showSections && entries.map((item,i)=><BriefingEditor {...shared} key={item.chapter.id} item={item} active={current===i} number={i+1}
          reader={live&&onOpenWorkflow?{snapshot,onTask:onOpenWorkflow,section:item.entry.title,report:original?.title||title,
            edition:organized?.outcome?.id,sources:original?.edit?.sourceEdition?.sources??organized?.outcome?.sources}:undefined}
          question={schedule[i].question} guidance={schedule[i].guidance} onSelect={()=>choose(i)}/>)}
        {showSections && <details className="qbr-extra"><summary>附录与来源</summary>
          <BriefingEditor {...shared} item={briefingEntry(note,versionId,'附录',content.appendix)} guidance="技术原理、原始数据、测试报告和任务台账可放在这里。"/>
          {organized?.outcome && <ProjectOutcomeContent sources={original?.edit?.sourceEdition?.sources??organized.outcome.sources} text="" onTask={onOpenWorkflow} onMaterial={onOpenMaterial}/>}
        </details>}
        {other.length>0 && <div className="qbr-sources"><h3>{live?'项目原文与交付':'汇报原文'}</h3>
          {other.map((chapter,i)=><ProjectGuideChapter key={chapter.id} index={i} headingId={id+'-report-'+i} template="briefing"
            snapshot={snapshot} library={library} note={note} chapter={chapter} materialById={materials} versionId={versionId}
            onOpenWorkflow={onOpenWorkflow} onOpenMaterial={onOpenMaterial}/>)}</div>}
        {live && <details className="qbr-extra"><summary>会前核对</summary>
          <ul><li>结论能否一句话讲清目标达成情况？</li><li>每个重要判断能否找到数据或事实依据？</li>
            <li>是否解释了偏差的原因，区分假设与验证结果？</li><li>每个关键问题是否都有责任人和期限？</li>
            <li>哪些由团队解决，哪些需要领导拍板？</li></ul>
        </details>}
      </div>
      <aside ref={stage} className="qbr-right" aria-label="演示与节奏">
        <BriefingStage selected={selected} select={select} project={snapshot} chapters={documents} uploaded={settings?.presentation} preferSlides={populated}
          onSave={live?presentation=>saveBriefingSettings(project,settings?.revision,{presentation}).then(()=>undefined):undefined}
          slides={<BriefingSlides sources={original?.edit?.sourceEdition?.sources??organized?.outcome?.sources??[]} title={title} pages={slides} index={index} schedule={schedule} onTurn={turn}/>} onTurn={turn}/>
        {showSections && <BriefingAgenda schedule={schedule} current={current} onChoose={section=>{
          choose(section);
          left.current?.querySelector('[data-part="'+(section+1)+'"]')?.scrollIntoView({block:'nearest'});
        }}/>}
        {!live && !other.length && <p className="qbr-hint"><Icon name="attachment" size={14}/> 已发布的 HTML 汇报</p>}
      </aside>
    </div>
  </>;
}
