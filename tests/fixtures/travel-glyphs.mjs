import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {travelGlyphs} from '../../desktop/app/travel-glyphs.mjs';
const symbols=JSON.parse(await readFile(new URL('../../desktop/app/travel-symbols.json',import.meta.url),'utf8'));
const {transportShapes,modeFor,labels}=travelGlyphs(symbols);

// Check actual path/rect/circle geometry, not just an icon name or CSS class.
export async function assertTravelVehicles(locator){
  const items=await locator.evaluateAll(nodes=>nodes.map(node=>{
    const svg=node.querySelector('svg[data-transport-icon]');
    return {vehicle:node.dataset.vehicle,label:node.getAttribute('aria-label'),external:!!node.querySelector('img,image'),
      mode:svg?.dataset.transportIcon,shapes:svg&&Array.from(svg.children,part=>({tag:part.localName,
        attrs:Object.fromEntries(Array.from(part.attributes,a=>[a.name,a.value]))}))};
  }));
  assert.ok(items.length>0);
  for(const {vehicle,label,mode,shapes,external} of items){
    assert.equal(external,false);
    assert.equal(label,labels[vehicle]);
    assert.equal(mode,modeFor(vehicle),vehicle);
    assert.deepEqual(shapes,transportShapes[mode].map(({tag,attrs})=>({tag,attrs:Object.fromEntries(
      Object.entries(attrs).map(([k,v])=>[k==='strokeWidth'?'stroke-width':k,String(v)]))})),vehicle);
  }
  return items.map(item=>item.mode);
}
