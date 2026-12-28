import {useId,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from '../../src/components/ui/Icon';
import type {Snapshot} from '../../src/data/types';
import type {ProjectStep} from '../../src/data/projections/projectDesk';
import type {ProjectFacts} from '../../src/data/projections/projectPortfolio';
import type {LogKind,ProjectLogEntry} from '../../src/data/projectLog';
import {managementAgenda,managementOverview} from '../../src/data/projections/projectManagement';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {ProjectLogDialog} from './ProjectLogDialog';

/** Only build the detailed agenda while the user is editing a risk. */
export function ProjectRiskDialog({snapshot,entry,initialKind,close}:{snapshot:Snapshot;initialKind?:LogKind;entry?:ProjectLogEntry;close:()=>void}){
  const {library}=useKnowledgeLibrary();
  const agenda=useMemo(()=>managementAgenda(managementOverview(snapshot,library),snapshot.project.timeZone||'Asia/Shanghai',Date.now()),[snapshot,library]);
  return createPortal(<ProjectLogDialog snapshot={snapshot} agenda={agenda} initialKind={initialKind} entry={entry} onClose={close}/>,document.body);
}

export function ProjectHealth({snapshot,facts,step,edit}:{snapshot:Snapshot;facts:ProjectFacts;step:(step:ProjectStep)=>void;edit:()=>void}){
  const id=useId();
  const tray=useRef<HTMLDivElement>(null);
  const [entry,open]=useState<{entry?:ProjectLogEntry}>();
  const {state,flags}=facts;
  const mark=<><i/>{state.label}</>;
  if(!flags.length&&!entry)return <span data-tone={state.tone} className="qpf-health">{mark}</span>;
  const hide=()=>tray.current?.hidePopover();
  return <>
    <button type="button" popoverTarget={id} data-tone={state.tone} className="qpf-health"
      aria-label={snapshot.project.name+' · '+state.label+'，查看原因'}>{mark}<Icon name="chevron-down" size={13}/></button>
    <div popover="auto" ref={tray} className="qpf-reasons" id={id} aria-label="项目跟进">
      <strong>{snapshot.project.name}</strong>
      {flags.map(flag=><button type="button" key={flag.log?.id??flag.step?.card.key??'project'} onClick={()=>{
        hide();
        if(flag.log)open({entry:flag.log});
        else if(flag.step)step(flag.step);
        else edit();
      }}>
        <span><small>{flag.label}</small>{flag.text}
          {flag.log&&<small>{[flag.log.owner,flag.log.due].filter(Boolean).join(' · ')}</small>}
        </span>
        <Icon name="chevron-right" size={14}/>
      </button>)}
      <button type="button" onClick={()=>{hide();open({})}}><Icon name="plus" size={14}/>登记风险</button>
    </div>
    {entry&&<ProjectRiskDialog snapshot={snapshot} entry={entry.entry} close={()=>open(undefined)}/>}
  </>;
}
