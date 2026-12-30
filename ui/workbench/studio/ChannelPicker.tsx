import {channelNames,type ChatChannel} from '../../../src/data/chat/channels';
import {Icon} from '../../../src/components/ui/Icon';
import {useOpenTemporary} from '../../../src/components/chat/ConversationAccess';

/** An override belongs to the draft only. The normal send action owns submission. */
export function ChannelPicker({selected,suggested,pick,direct,canDirect=true,temporary=false}:{
  temporary?:boolean;
  selected?:ChatChannel;suggested?:ChatChannel;direct?:boolean;canDirect?:boolean;pick:(value?:ChatChannel,direct?:boolean)=>void;
}){
  const open=useOpenTemporary();
  const name=(key:ChatChannel)=>temporary&&key==='research'?'洞察研究':channelNames[key];
  const automatic=suggested?'自动识别（预估'+name(suggested)+'）':'自动识别';
  const raw=canDirect&&direct;
  return <label className="qds-text qds-channel" title={raw?'只发送本轮原话，沿用这篇笔记的直接对话，不附加材料或格式要求':selected?'本轮使用'+name(selected):automatic+'，发送后按本轮意图确定'}>
    <span aria-hidden="true">{raw?'直接对话':selected?name(selected):'自动'}</span><Icon name="chevron-down" size={12}/>
    <select aria-label="本轮频道" value={raw?'direct':selected||''} onChange={e=>e.target.value==='temporary'?open?.(selected):e.target.value==='direct'?pick(undefined,true):pick(e.target.value as ChatChannel||undefined)}>
      <option value="">{automatic}</option>
      {canDirect&&<option value="direct">直接对话（只发原话）</option>}
      {(Object.keys(channelNames) as ChatChannel[]).map(value=><option key={value} value={value}>{name(value)}</option>)}
      {!temporary&&open&&<option value="temporary">临时问问（关闭后清空）</option>}
    </select>
  </label>;
}
