import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useReadingDetail} from './ReadingDetailContext';
import {Icon} from '../../src/components/ui/Icon';
import {makeSelection,type NoteSelection} from '../../src/data/knowledgeNotes';
import {workPassages,writingGuides} from '../../src/data/noteWorkWriting';

export interface WorkActions {
  onWrite:(labels?:string[])=>void;
  renderDiscussion:(selection:NoteSelection,question:string,open:(id:string)=>void)=>ReactNode;
  onDispatch:(selection:NoteSelection)=>void;
  onRecall:(selection?:NoteSelection)=>void;
}

export function NoteWorkStart({body,onWrite,onDispatch,onRecall,renderDiscussion}:WorkActions&{body:string}){
  const [panel,show]=useState<'guide'|'send'|'discuss'|'closed'>(body.trim()?'closed':'guide');
  const reading=useReadingDetail();
  const target=reading?.work.target;
  useEffect(()=>{if(target){show('closed');pick(undefined);}},[target]);
  const guideButton=useRef<HTMLButtonElement>(null);
  const [scene,choose]=useState(0);
  const guide=writingGuides[scene];
  const discussing=panel==='discuss';
  const passages=useMemo(()=>panel==='send'||discussing?workPassages(body):[],[body,panel,discussing]);
  const [picked,pick]=useState<NoteSelection>();
  const list=useRef<HTMLDivElement>(null);
  const first=picked?passages.findIndex(item=>item.start===picked.offset):-1;
  const last=picked&&first>=0&&body.startsWith(picked.quote,picked.offset)
    ?passages.findIndex(item=>item.end===picked.offset+picked.quote.length):-1;
  const chosen=first>=0&&last>=first;
  const next=chosen&&passages[last+1]&&!body.slice(passages[last].end,passages[last+1].start).trim();
  function chooseRange(start:number,end:number){
    const source=makeSelection(body,passages[start].start,passages[end].end);
    pick(source);onRecall(source);
    requestAnimationFrame(()=>list.current?.children[end]?.scrollIntoView({block:'nearest'}));
  }
  function toggle(which:'guide'|'send'|'discuss'){
    reading?.work.collapse(false);
    if(panel===which){pick(undefined);show('closed');return;}
    show(which);
    const only=which==='guide'?[]:workPassages(body);
    if(only.length===1){
      const source=makeSelection(body,only[0].start,only[0].end);
      pick(source);onRecall(source);
    }else pick(undefined);
  }
  return <section className="qn-work-start" aria-label="从笔记开始">
    <div className="qn-work-tools">
      <button type="button" onClick={()=>{reading?.work.collapse(false);show('closed');onWrite();}}><Icon name="bulb" size={17}/>记灵感</button>
      <button type="button" ref={guideButton} aria-expanded={panel==='guide'||discussing} onClick={()=>toggle('guide')}><Icon name="list-bullets" size={16}/>理思路</button>
      {body.trim()&&<button type="button" aria-expanded={reading?.work.target?.id==='new'} onClick={e=>{
        show('closed');
        if(reading?.work.target?.id==='new')reading.work.collapse();
        else reading?.open({kind:'work',id:'new',selection:reading.work.selection},e.currentTarget);
      }}><Icon name="message-question" size={16}/>提问</button>}
      <button type="button" aria-expanded={panel==='send'} onClick={()=>toggle('send')}><Icon name="plane" size={16}/>发任务</button>
    </div>
    {panel==='guide'&&!reading?.work.target&&<div className="qn-work-guide">
      <div role="group" aria-label="选择写作场景">
        {writingGuides.map(({title},i)=><button type="button" key={title} aria-pressed={scene===i} onClick={()=>choose(i)}>{title}</button>)}
      </div>
      <ol>{guide.fields.map(([title,prompt])=><li key={title}><strong>{title}</strong><span>{prompt}</span></li>)}</ol>
      <footer><span>只插入小标题，内容由你写。</span>
        {body.trim()&&<button type="button" className="qn-work-discuss" onClick={()=>toggle('discuss')}>选段讨论</button>}
        <button type="button" onClick={()=>onWrite(guide.fields.map(([title])=>title))}>插入提纲<Icon name="arrow-right" size={14}/></button>
      </footer>
    </div>}
    {!reading?.work.target&&(panel==='send'||discussing)&&<div className="qn-work-guide qn-work-passages">
      <h3>{discussing?'想讨论哪段原文？':'用哪段原文发任务？'}</h3>
      {!discussing&&<p>也可以在正文选中多段文字，点纸飞机发送。</p>}
      {passages.length?<div ref={list} role="group" aria-label={discussing?'选择讨论原文':'选择任务原文'}>
        {passages.map((item,i)=><button type="button" key={item.start} aria-pressed={chosen&&i>=first&&i<=last}
          onClick={()=>chooseRange(i,i)}>
          <small>{String(i+1).padStart(2,'0')}</small><span>{item.label}</span>
        </button>)}
      </div>:<p>先写下想法。想法卡可以直接提问或派发。</p>}
      {chosen&&picked&&<footer>
        <span aria-live="polite">已选 {last-first+1} 段 · {picked.quote.length} 字</span>
        {last>first&&<button className="qn-work-range" type="button" onClick={()=>chooseRange(first,last-1)}>去掉末段</button>}
        {next&&<button className="qn-work-range" type="button" onClick={()=>chooseRange(first,last+1)}>加下一段</button>}
        {!discussing&&<button type="button" onClick={()=>onDispatch(makeSelection(body,passages[first].start,passages[last].end))}>
          选择项目与执行者<Icon name="arrow-right" size={14}/>
        </button>}
      </footer>}
      {discussing&&chosen&&picked&&renderDiscussion(picked,guide.question,id=>{
        reading?.open({kind:'work',id},guideButton.current??undefined);
        show('closed');pick(undefined);
      })}
    </div>}
  </section>;
}
