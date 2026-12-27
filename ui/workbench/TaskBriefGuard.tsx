import {createContext,useCallback,useContext,useLayoutEffect,useState} from 'react';
import {ConfirmDialog} from '../../src/components/ui/ConfirmDialog';

type Change='editing'|'saving';
type Leave=()=>void;
type Guard={mark:(section:string,change?:Change)=>void;leave:(next:Leave)=>void};
export const BriefChanges=createContext<Guard|undefined>(undefined);

// Several cards can be edited at once. Keep text, files and the version in
// their own editor. The drawer only needs to know which cards are pending.
export function useBriefChange(section:string,dirty:boolean,saving:boolean) {
  const guard=useContext(BriefChanges);
  const mark=guard?.mark;
  useLayoutEffect(()=>{
    if(!mark || !(dirty||saving))return;
    mark(section,saving?'saving':'editing');
    return ()=>mark(section);
  },[mark,section,dirty,saving]);
  return (cancel:Leave)=>dirty&&guard?guard.leave(cancel):cancel();
}

export function useBriefGuard(){
  const [changes,setChanges]=useState<Record<string,Change>>({});
  const [discard,setDiscard]=useState<Leave>();
  const mark=useCallback<Guard['mark']>((section,state)=>setChanges(old=>{
    const copy={...old};
    if(state)copy[section]=state;
    else delete copy[section];
    return copy;
  }),[]);
  const pending=Object.keys(changes);
  const busy=Object.values(changes).includes('saving');
  const blocked=!!pending.length;
  const leave=(next:Leave)=>{
    if(busy)return;
    if(blocked)setDiscard(()=>next);
    else next();
  };
  const notice=blocked&&<p role="status" className="qps-task-issue">
    {busy?'正在保存任务要求…':pending.join('、')+'有未保存的修改，请先保存或取消编辑。'}
  </p>;
  const confirmation=discard&&<ConfirmDialog destructive="discard" title="放弃任务修改？"
    text="未保存的修改会丢失。已保存的任务要求和素材会保留。" confirmLabel="放弃修改"
    onClose={()=>setDiscard(undefined)} onConfirm={()=>{setDiscard(undefined);discard()}}/>;
  return {blocked,leave,notice,confirmation,context:{mark,leave}};
}
