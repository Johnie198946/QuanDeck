import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AnimatePresence, motion, useIsPresent} from 'motion/react';
import {useWorkdeck} from '../../state/WorkdeckContext';
import {Icon} from './Icon';
import {useReducedEffects} from './useReducedEffects';
import {keepPromptsClear} from './toastPlacement';

type Notice = {id: number; tone: 'error' | 'info'; message: string};

export function Toasts({projectSpace=false}:{projectSpace?:boolean}) {
  const {toasts} = useWorkdeck();
  return <ToastStack items={toasts} corner={projectSpace}/>;
}

export function CornerToast({message}:{message:string}) {
  const [visible,setVisible]=useState(true);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setVisible(false),6500);
    return ()=>window.clearTimeout(timer);
  },[]);
  return <ToastStack items={visible ? [{id: 0, tone:'info', message}] : []} corner/>;
}

function ToastStack({items, corner}: {items: Notice[]; corner: boolean}) {
  const reduced = useReducedEffects();
  const [dismissed, setDismissed] = useState<number[]>([]);
  const visible = items.filter(item => !dismissed.includes(item.id));
  const stack = useRef<HTMLDivElement>(null);
  const active = visible.length > 0;
  useLayoutEffect(() => {
    if (active && stack.current) return keepPromptsClear(stack.current);
  }, [active, corner]);
  return <div ref={stack} className={'qd-toasts'+(corner?' is-project-space':'')} role="status" aria-live="polite">
    <AnimatePresence>
      {visible.map(item => <ToastLine key={item.id} item={item} reduced={reduced}
        close={corner ? () => setDismissed(ids => [...ids.filter(id => items.some(t => t.id === id)), item.id]) : undefined}/>)}
    </AnimatePresence>
  </div>;
}

function ToastLine({item, reduced, close}: {item: Notice; reduced: boolean; close?: () => void}) {
  const present = useIsPresent();
  return <motion.div className={'qd-toast tone-'+item.tone}
    inert={!present} aria-hidden={!present || undefined}
    layout={reduced ? false : 'position'}
    initial={reduced ? false : {opacity:0, y:9, scale:.98}}
    animate={{opacity:1, y:0, scale:1}}
    exit={{opacity:0, y:reduced ? 0 : -5, transition:{duration:reduced ? 0 : .13}}}
    transition={{duration:reduced ? 0 : .22, ease:[.18,.8,.27,1]}}>
    <Icon name={item.tone==='error'?'alert':'check'} size={16}/><span>{item.message}</span>
    {close && <button data-qd-dismiss type="button" aria-label="关闭提示" onClick={close}><Icon name="close" size={14}/></button>}
  </motion.div>;
}
