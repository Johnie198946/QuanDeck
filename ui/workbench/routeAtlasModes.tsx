import { createElement } from 'react';
import { transportShapes } from '../../src/data/maps/transportShapes';
import type { AtlasMode } from '../../src/data/maps/confirmedRoute';

export { atlasModeNames as modeLabels } from '../../src/data/maps/confirmedRoute';

export function AtlasModeIcon({mode,size=16}:{mode:AtlasMode;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true" data-transport-icon={mode}>
    {transportShapes[mode].map(({tag,attrs},i)=>createElement(tag,{...attrs,key:i}))}
  </svg>;
}
