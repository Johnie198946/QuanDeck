import { useEffect, useRef, useState } from 'react';
import { NODE_CAPABILITIES, NODE_CAPABILITY_LABELS, type NodeCapability } from '../../data/inspirationCanvas';
import { Icon, type IconName } from '../ui/Icon';

export const capabilityIcons: Record<NodeCapability,IconName> = {
  hotel:'home', research:'search', plan:'calendar', filter:'sliders', book:'inbox', check:'check-square', custom:'bulb',
};

export function CanvasNodeGroup({add,close}:{add:(kind:NodeCapability,title?:string)=>void;close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title,setTitle] = useState('');
  useEffect(() => { dialog.current?.showModal(); },[]);
  function choose(kind:NodeCapability) {
    add(kind,kind==='custom' ? title.trim() : undefined);
    close();
  }
  return <dialog className="qd-method-dialog qd-node-palette" ref={dialog} aria-label="添加节点"
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h3>添加节点</h3><button data-qd-dismiss type="button" aria-label="关闭窗口" onClick={close}><Icon name="close" size={17}/></button></header>
    <div className="qd-node-presets">{NODE_CAPABILITIES.filter(kind => kind!=='custom').map(kind =>
      <button type="button" key={kind} onClick={() => choose(kind)}><Icon name={capabilityIcons[kind]} size={17}/>{NODE_CAPABILITY_LABELS[kind]}</button>
    )}</div>
    <form onSubmit={event => { event.preventDefault(); if(title.trim())choose('custom'); }}>
      <label>自定义节点<input aria-label="自定义节点名称" placeholder="节点名称" maxLength={240} value={title} onChange={event=>setTitle(event.target.value)}/></label>
      <footer><button type="submit" disabled={!title.trim()}>添加自定义节点</button></footer>
    </form>
  </dialog>;
}
