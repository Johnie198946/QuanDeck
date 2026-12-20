import {channelNames,type ChatChannel} from '../../../src/data/chat/channels';
import {Icon} from '../../../src/components/ui/Icon';

/** An override belongs to the draft only. The normal send action owns submission. */
export function ChannelPicker({selected,suggested,pick}:{
  selected?:ChatChannel;suggested?:ChatChannel;pick:(value?:ChatChannel)=>void;
}){
  const channel=selected||suggested;
  const automatic=suggested?'自动识别 · '+channelNames[suggested]:'自动识别';
  return <label className="qds-text qds-channel" title={selected?'本轮使用'+channelNames[selected]:automatic}>
    <span aria-hidden="true">{channel?channelNames[channel]:'自动'}</span><Icon name="chevron-down" size={12}/>
    <select aria-label="本轮频道" value={selected||''} onChange={e=>pick(e.target.value as ChatChannel||undefined)}>
      <option value="">{automatic}</option>
      {Object.entries(channelNames).map(([value,name])=><option key={value} value={value}>{name}</option>)}
    </select>
  </label>;
}
