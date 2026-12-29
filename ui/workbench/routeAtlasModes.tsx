import {Icon} from '../../src/components/ui/Icon';
import { modeIcon } from '../../src/data/maps/transportShapes';
import type { AtlasMode } from '../../src/data/maps/confirmedRoute';

export { atlasModeNames as modeLabels } from '../../src/data/maps/confirmedRoute';

export function AtlasModeIcon({mode,size=16}:{mode:AtlasMode;size?:number}) {
  return <Icon name={modeIcon[mode]} size={size}/>;
}
