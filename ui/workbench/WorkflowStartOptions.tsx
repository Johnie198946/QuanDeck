import { Icon } from '../../src/components/ui/Icon';
import { useCoverAlbum } from './coverStore';

export function WorkflowStartOptions({onBrowseTemplates,onTravel,busy}:{onBrowseTemplates:()=>void;onTravel:()=>void;busy:boolean}) {
  const travel=useCoverAlbum()[1]?.url;
  return <div className="qi-flow-create-options">
    <button type="button" onClick={onBrowseTemplates} disabled={busy}><Icon name="folder" size={21}/><span>从方法模板开始</span></button>
    <button type="button" onClick={onTravel} disabled={busy}><img src={travel} alt=""/><span>日本行前规划</span></button>
  </div>;
}
