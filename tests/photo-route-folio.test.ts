import assert from 'node:assert/strict';
import { readPhotoRouteLabels, readPhotoRouteSvg } from '../src/components/runtime/photoRouteFolio';

const labels = [
  [10, 10, '湖区 · 摄影路线示意图'], [10, 20, '按游玩顺序排列'],
  [10, 30, '路线 A · 岸边'], [20, 40, '渡口'], [40, 40, '湖畔'],
  [10, 50, '路线 B · 山中'], [20, 60, '公园'], [40, 60, '出发地'],
  [10, 70, '可另选：码头 ｜ 小桥'],
].map(([x,y,text])=>({x:Number(x),y:Number(y),text:String(text)}));
const spread = readPhotoRouteLabels(labels)!;
assert.equal(spread.title,'湖区');
assert.equal(spread.note,'按游玩顺序排列');
assert.deepEqual(spread.routes.map(route => route.stops),[['渡口','湖畔'],['公园','出发地']]);
assert.deepEqual(spread.optional,['码头','小桥']);
assert.equal(readPhotoRouteLabels([{...labels[0],text:'项目方案'},...labels.slice(1)]),undefined);
assert.equal(readPhotoRouteLabels(labels.slice(0,5)),undefined);
assert.equal(readPhotoRouteLabels(labels.map((item,i)=>i===4 ? {...item,y:65} : item)),undefined);
assert.equal(readPhotoRouteLabels(labels.map((item,i)=>i===4 ? {...item,x:10} : item)),undefined);
assert.equal(readPhotoRouteLabels(labels.map((item,i)=>i===5 ? {...item,text:'路线 A · 山中'} : item)),undefined);
assert.equal(readPhotoRouteSvg({kind:'image',mime:'image/png',bytes:[1,2,3]}),undefined);
const english = readPhotoRouteLabels(labels.map((item,i)=>({...item,text:({
  0:'Photography routes · Lakeside',2:'Route A · West',5:'Route B · East',8:'Optional: Port | Bridge',
} as Record<number,string>)[i] ?? item.text})));
assert.equal(english?.title,'Lakeside');
assert.deepEqual(english?.optional,['Port','Bridge']);
