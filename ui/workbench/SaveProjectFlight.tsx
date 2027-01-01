import { readProjectById } from '../../src/data/projectUpdates';
import {createContext,useContext,useState,type ReactNode} from 'react';
import {useKnowledgeLibrary} from '../../src/components/knowledge/useKnowledgeLibrary';
import {Icon} from '../../src/components/ui/Icon';
import {useWorkdeck} from '../../src/state/WorkdeckContext';
import {collectedFlight} from '../../src/data/receiptFlightCollection';
import {projectTripNote} from '../../src/data/projections/projectSpaceCollection';
import {receiptChoiceId,saveReceiptChoice,type ReceiptChoice} from './receiptFlightStore';

const SavedContext=createContext<ReturnType<typeof useKnowledgeLibrary>|null>(null);

// Subscribe once per list rather than re-reading the library for every quote.
export function SaveProjectFlightScope({children}:{children:ReactNode}) {
  const value=useKnowledgeLibrary();
  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

type Props=ReceiptChoice & {className?:string;compact?:boolean};
export function SaveProjectFlight(props:Props){
  const scope=useContext(SavedContext);
  if(!props.receipt?.projectId || !props.receipt.taskId)return null;
  const id=receiptChoiceId(props);
  if(!id)return null;
  if(!scope)return <SaveProjectFlightScope><SaveProjectFlight {...props}/></SaveProjectFlightScope>;
  const owner=projectTripNote(scope.library,props.receipt.projectId);
  return <CollectButton key={id} input={props} saved={collectedFlight(owner,id)}/>;
}

function CollectButton({input,saved}:{input:Props;saved?:string}) {
  const {api}=useWorkdeck();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function save(){
    setBusy(true);
    setError('');
    try{
      const snapshot=await readProjectById(api, input.receipt.projectId);
      if(!snapshot)throw Error('原项目已移除，请重新打开。');
      await saveReceiptChoice(snapshot,input);
    }catch(reason){setError(reason instanceof Error?reason.message:'收藏失败，请重试。');}
    finally{setBusy(false);}
  }
  const label=input.material?'收藏到资料':'收藏到成果笔记';
  const destination=input.material?'资料收藏':'资料收藏与'+(saved || '成果笔记');
  return <>
    <button type="button" className={input.className??'qfc-light'} disabled={busy||!!saved}
      aria-label={input.compact && !busy && !saved?label:undefined}
      title={saved?'已保存到项目 · '+destination:'收藏到项目 · '+destination+'，不会预订或锁价'}
      onClick={event=>{event.stopPropagation();void save();}}>
      <Icon name={saved?'check':'bookmark'} size={14}/>{busy?'收藏中…':saved?'已收藏':input.compact?'收藏':label}
    </button>
    {error && <small role="alert">{error}</small>}
  </>;
}
