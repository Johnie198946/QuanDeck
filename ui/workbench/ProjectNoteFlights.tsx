import {useState} from 'react';
import {Icon} from '../../src/components/ui/Icon';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import type {Snapshot} from '../../src/data/types';
import {CheckFlightDialog,FlightItineraryCard} from './CheckFlight';
import {updateProjectFlight} from './projectGuideEdits';

type Flight=NonNullable<KnowledgeNote['projectFlights']>[number];

type OpenTask=(id:string)=>void;
export function flightSourceAction(fields:Flight['fields'],open?:OpenTask){
  if(fields.collectionStatus!=='saved' || !fields.sourceTaskId || !open)return;
  return <button type="button" className="qfc-light" onClick={()=>open(fields.sourceTaskId)}>
    <Icon name="check-square" size={14}/>查看来源任务
  </button>;
}

export function ProjectNoteFlights({project,flights=[],allowNew,onOpenWorkflow}:{project:Snapshot['project'];flights?:Flight[];allowNew:boolean;onOpenWorkflow?:OpenTask}) {
  const [editing,setEditing]=useState<{id:string;revision?:string;fields:Record<string,string>}>();
  const [removing,setRemoving]=useState<Flight>();
  const [error,setError]=useState('');
  return <section className="qsg-note-flights" aria-label="项目航班">
    {allowNew && <button type="button" className="qsg-inline-action" onClick={()=>setEditing({id:crypto.randomUUID(),fields:{}})}><Icon name="airplane" size={15}/>找航班</button>}
    {flights.map(flight=><div key={flight.id}>
      <FlightItineraryCard fields={flight.fields} actions={flightSourceAction(flight.fields,onOpenWorkflow)} onEdit={seed=>setEditing({...flight,fields:{...flight.fields,...seed}})}/>
      <button type="button" className="qsg-inline-action" aria-label="移除航班" onClick={()=>{setError('');setRemoving(flight);}}><Icon name="trash" size={14}/></button>
    </div>)}
    {editing && <CheckFlightDialog fields={editing.fields} onClose={()=>setEditing(undefined)} onSave={async fields=>{
      await updateProjectFlight(project,editing.id,editing.revision,fields);
      setEditing(undefined);
      return true;
    }}/>}
    {removing && <ConfirmDialog destructive title="移除这次航班？" text={removing.fields.title||[removing.fields.from,removing.fields.to].join(' → ')}
      confirmLabel="移除" error={error} onClose={()=>setRemoving(undefined)} onConfirm={async()=>{
        try{await updateProjectFlight(project,removing.id,removing.revision);setRemoving(undefined);}
        catch(reason){setError(reason instanceof Error?reason.message:'暂时无法移除航班。');}
      }}/>}
  </section>;
}
