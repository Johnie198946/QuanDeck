import {useEffect,useState} from 'react';
import { useWorkdeck } from "../../state/WorkdeckContext";
import { Icon } from "./Icon";

export function Toasts({projectSpace=false}:{projectSpace?:boolean}) {
  const { toasts } = useWorkdeck();
  return (
    <div className={'qd-toasts'+(projectSpace?' is-project-space':'')} role="status" aria-live="polite">
      {toasts.map((t) => (
        <ToastLine key={t.id} tone={t.tone} message={t.message} dismissible={projectSpace}/>
      ))}
    </div>
  );
}

export function CornerToast({message}:{message:string}) {
  const [visible,setVisible]=useState(true);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setVisible(false),6500);
    return ()=>window.clearTimeout(timer);
  },[]);
  if(!visible)return null;
  return <div className="qd-toasts is-project-space" role="status" aria-live="polite">
    <ToastLine tone="info" message={message} dismissible/>
  </div>;
}

function ToastLine({tone,message,dismissible}:{tone:'error'|'info';message:string;dismissible:boolean}) {
  const [closed,setClosed]=useState(false);
  if(closed)return null;
  return <div className={'qd-toast tone-'+tone}>
    <Icon name={tone==='error'?'alert':'check'} size={16}/><span>{message}</span>
    {dismissible && <button data-qd-dismiss type="button" aria-label="关闭提示" onClick={()=>setClosed(true)}><Icon name="close" size={14}/></button>}
  </div>;
}
