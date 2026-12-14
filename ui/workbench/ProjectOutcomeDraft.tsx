import {useRef,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {desktopHost} from '../../src/integration/desktop';
import type {Snapshot} from '../../src/data/types';
import type {OutcomeGuideDraft} from '../../src/data/outcomeGuide';
import {saveProjectOutcomeDraft} from './projectGuideEdits';
import './project-space-guide.css';

export function ProjectOutcomeDraft({project,draft,onTask,onMaterial}:{
  project:Snapshot['project'];draft?:OutcomeGuideDraft;
  onTask:(id:string,itemId?:string)=>void;onMaterial:(id:string)=>void;
}) {
  const running=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [visible,setVisible]=useState<OutcomeGuideDraft>();
  const current=visible?.id===draft?.id || !draft ? visible ?? draft : draft;
  async function generate() {
    if(running.current)return;
    const host=desktopHost();
    if(!host?.generateOutcomeGuide){setError('请在 QuanDeck 桌面端整理成果笔记。');return;}
    running.current=true;
    setBusy(true);setError('');
    try {
      const next=await host.generateOutcomeGuide(project.id,crypto.randomUUID());
      await saveProjectOutcomeDraft(project,current?.id,next);
      setVisible(next);
    } catch(failure) {
      setError(failure instanceof Error ? failure.message : '整理失败，请重试。');
    } finally {
      running.current=false;
      setBusy(false);
    }
  }
  return <section className="qsg-outcome-draft" aria-label="成果笔记草稿">
    <header>
      <h3>成果笔记草稿</h3>
      <button className="qr-primary-action" type="button" disabled={busy} onClick={()=>void generate()}>
        {busy?'正在整理…':current?'重新整理':'整理成果笔记'}
      </button>
    </header>
    {error && <p role="alert">{error}</p>}
    {current ? <details key={current.id} open>
      <summary>{current.title}</summary>
      <div className="qd-answer-content"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{img:()=>null}}>{current.body}</ReactMarkdown></div>
      <footer className="qsg-sources" aria-label="草稿来源">
        {current.sources.map(source=><button type="button" key={source.id} className="qsg-chip"
          onClick={()=>{if(source.taskId)onTask(source.taskId,source.itemId);else if(source.materialId)onMaterial(source.materialId);}}>
          {source.id} · {source.title} · {source.status}
        </button>)}
      </footer>
    </details> : <p>根据项目里最近收藏的资料和任务结果整理。</p>}
  </section>;
}
