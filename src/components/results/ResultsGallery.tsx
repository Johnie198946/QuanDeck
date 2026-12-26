import { useRef, useState } from 'react';
import { ProjectRecordHeader } from '../projects/ProjectRecordHeader';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { Icon } from '../ui/Icon';
import { ResultsIntegration } from './ResultsIntegration';
import { TaskMemoryLookup } from './TaskMemoryLookup';
import { DeliveryMap } from './DeliveryMap';
import './results-focus.css';
import './delivery-map.css';

export function ResultsGallery({back,backLabel}:{back:()=>void;backLabel:string}) {
  const { snap } = useWorkdeck();
  const [searching,setSearching]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const [history, setHistory] = useState(false);
  const hasHistory = !!(snap.integration?.versions.length || snap.integration?.revisions.length);
  return <main className="qd-results-library qd-map-page qd-project-record" aria-label="项目成果地图">
    <ProjectRecordHeader title="项目成果地图" project={snap.project.name} back={back} backLabel={backLabel}>
      <button type="button" aria-expanded={searching} aria-label="查找历史" title="查找历史" ref={trigger}
        onClick={()=>setSearching(!searching)}><Icon name="search" size={16}/><span>查找历史</span></button>
    </ProjectRecordHeader>
    <div className="qd-gallery-inner">
      {searching && <div onKeyDown={event=>{
        if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing) {
          event.preventDefault();setSearching(false);trigger.current?.focus();
        }
      }}><TaskMemoryLookup key={snap.project.id}/></div>}
      {hasHistory && <nav className="qd-header-controls" aria-label="成果内容">
        <button type="button" aria-pressed={!history} onClick={()=>setHistory(false)}>当前交付地图</button>
        <button type="button" aria-pressed={history} onClick={()=>setHistory(true)}>完整成果 · 历史</button>
      </nav>}
      {history && hasHistory ? <ResultsIntegration key={snap.project.id}/> : <DeliveryMap key={snap.project.id}/>}
    </div>
  </main>;
}
