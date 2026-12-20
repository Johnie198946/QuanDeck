import assert from 'node:assert/strict';
import {materialLabel} from '../src/data/materialLabel';

const site={title:'example.org',url:'https://example.org/story?ref=abc'};
const photo={...site,body:'摄影《冬天的铁路》 · 雪中拍车。仅供构图参考。'};
const other={...site,body:'站台换乘提示。看清车次'};
const before=JSON.stringify(photo);
assert.deepEqual(materialLabel(photo),{heading:'摄影《冬天的铁路》',host:'example.org',detail:'雪中拍车。仅供构图参考。'});
assert.equal(JSON.stringify(photo),before);
assert.equal(materialLabel(other).heading,'站台换乘提示');
assert.equal(materialLabel({...other,title:'线路说明'}).heading,'线路说明');
assert.equal(materialLabel({...site,body:''}).heading,site.title);
assert.equal(materialLabel({...site,body:site.url}).heading,site.title);
assert.equal(materialLabel({...site,body:site.url+'\n冬季机位'}).heading,'冬季机位');
assert.equal(materialLabel({title:'项目资料',body:'另一个项目',url:''}).heading,'项目资料');
const body='⛄🚝'.repeat(81);
const long=materialLabel({title:body.slice(0,22),body,url:''});
assert.equal(long.heading.slice(0,-1)+long.detail,body);
