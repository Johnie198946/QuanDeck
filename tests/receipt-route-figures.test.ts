import assert from 'node:assert/strict';
import type {AtlasRouteInput} from '../src/data/maps/confirmedRoute';
import {groundReceiptStops} from '../src/data/maps/receiptRoutePlaces';
import {receiptRouteFigures} from '../src/components/results/receiptRouteFigures';

type Block={type:string;tagName?:string;value?:string;properties?:Record<string,unknown>;children?:Block[]};
const text=(value:string):Block=>({type:'text',value});
const el=(tagName:string,...children:Block[]):Block=>({type:'element',tagName,children,properties:{}});
const table=(columns:string[],rows:string[][])=>el('table',
  el('thead',text('\n'),el('tr',...columns.map(s=>el('th',text(s))))),
  el('tbody',text('\n'),...rows.map(row=>el('tr',...row.map(s=>el('td',text(s)))))));
function render(children:Block[],source='旅行行程'){
  const tree={type:'root',children};
  receiptRouteFigures()(tree,{value:source});
  return tree.children.filter(b=>b.tagName==='pre').map(b=>{
    assert.deepEqual(b.properties,{});
    return JSON.parse(b.children![0].children![0].value!) as AtlasRouteInput;
  });
}
const two=render([el('h2',text('第一天')),el('p',el('strong',text('Dukes 酒店 → 亚特兰蒂斯 → West Beach → 酒店'))),
  table(['时间','地点与玩法','怎么走'],[['10:00','从酒店出发去 Atlantis, The Palm','打车'],['12:00','去 West Beach','步行'],['13:00','回 Dukes 酒店','打车']]),
  el('h2',text('第二天')),el('p',text('Dukes 酒店 → JBR → 酒店'))]);
assert.equal(two.length,2);
assert.deepEqual(two[0].legs.map(leg=>leg.mode),['taxi','walking','taxi']);
assert.equal(two[0].stops[0].label,two[0].stops.at(-1)?.label);
assert.notEqual(two[0].stops[0].id,two[0].stops.at(-1)?.id);
const link={...el('a',text('打开第一段导航：A → B → C')),properties:{href:'https://www.google.com/maps/dir/?api=1&origin=Alpha&destination=Bravo&waypoints=Charlie&travelmode=driving'}};
const daily=render([el('h2',text('一天怎么玩')),table(['时间','地点','安排'],[['11:00','Dukes 酒店出发','打车去 Atlantis'],['12:00','Atlantis, The Palm','参观'],['14:00','返回 Dukes','打车回酒店']]),el('p',link)]);
assert.equal(daily.length,1);
assert.deepEqual(daily[0].stops.map(s=>s.label),['Dukes 酒店','Atlantis, The Palm','Dukes 酒店']);
assert.deepEqual(render([el('p',link)])[0].stops.map(s=>s.label),['Alpha','Charlie','Bravo']);
assert.deepEqual(render([el('p',text('提交 → 部署'))],'代码步骤'),[]);
assert.deepEqual(render([el('p',text('Dukes 酒店 → JBR'))],'\x60\x60\x60route-atlas\n{}\n\x60\x60\x60'),[]);
const example=daily[0].stops;
assert.ok(groundReceiptStops(example,'杜拜').every(s=>s.lat!>25 && s.lat!<25.15 && s.lon!>55 && s.lon!<55.2 && s.source?.includes('openstreetmap.org')));
assert.ok(groundReceiptStops(example,'大阪').every(s=>s.lat===undefined));
