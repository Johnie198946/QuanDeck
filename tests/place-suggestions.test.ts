import {byName,springs} from './fixtures/atlas/ui';
import assert from 'node:assert/strict';
import {directPlace,localChoices,placeMatches,type PlaceChoice} from '../ui/workbench/placeSuggestions';

const stops=[{label:'海湾站东门'},{label:'云海市 海湾站'},{label:'海湾站',address:'云海市东路'},
  {label:'海湾站'},{label:'海边很远的高山站'},{label:'山城'},{label:'Café ABC'}];
const online=(label:string,address:string,placeId?:string):PlaceChoice=>({place:{label,address,placeId},origin:'online',detail:address});
const station=online('海湾站','云海市东路','stop');
const names=(q:string,remote:PlaceChoice[]=[])=>placeMatches(q,remote,localChoices(q,stops)).map(x=>x.place.label);
assert.deepEqual(localChoices(' \t',stops),[]);
assert.deepEqual(names('',[station]),[]);
assert.deepEqual(names('海湾站',[station,station]),['海湾站','海湾站东门']);
assert.deepEqual(names('海站'),['海湾站东门','海湾站']);
assert.deepEqual(names('东路 海湾'),['海湾站']);
assert.deepEqual(names('CAFE ＡＢＣ'),['Café ABC']);
assert.deepEqual(names('陌生地方'),[]);
assert.deepEqual(placeMatches('海湾',[station],localChoices('海湾',stops))[0],station);
assert.equal(placeMatches('客栈',[online('客栈','北路'),online('客栈','南路')],[]).length,2);
assert.equal(placeMatches('客栈',[online('客栈','东路','inn1'),online('客栈','东路','inn2')],[]).length,2);
assert.equal(placeMatches('车站',[],localChoices('车站',[{label:'云海市 云海车站'},{label:'云海车站'}]))[0].place.label,'云海车站');
assert.equal(localChoices('东门',[{label:'东门餐馆',lat:35,lon:135},{label:'东门广场',lat:35,lon:135}]).length,2);
assert.equal(directPlace('35，135').choice?.place.lat,35);
assert.ok(directPlace('180,255').error);
assert.equal(placeMatches('海湾站',[online('海湾站','','stop')],[station])[0].detail,'云海市东路');

const kobe=names('神户三宫站',[online('三之宫站','JR'),online('神户三宫（阪神）','阪神'),online('神户三宫（阪急）','阪急')]);
assert.deepEqual(kobe,['神户三宫（阪神）','神户三宫（阪急）','三之宫站']);

import {exactAtlasChoices} from '../ui/workbench/placeSuggestions';
{
  const hot=placeMatches('小众温泉',[],exactAtlasChoices('小众温泉',[],springs));
  assert.equal(hot[0].place.label,'福地温泉');
  assert.equal(hot.length,6);
  assert(hot.every(p=>!!p.place.openSource&&p.origin==='atlas'&&p.photo?.credit&&p.photo.source&&p.place.lat&&p.place.lon));
  assert.equal(exactAtlasChoices('平湯温泉',[],[byName('平汤温泉')])[0].place.label,'平汤温泉');
  assert.equal(exactAtlasChoices('今天营业的温泉',[]).length,0);
  assert.equal(exactAtlasChoices('小众温泉',[]).length,0);
  assert.equal(exactAtlasChoices('福地温泉酒店前台',[]).length,0);
  assert(!directPlace('35.2, 136.5').error);
}
