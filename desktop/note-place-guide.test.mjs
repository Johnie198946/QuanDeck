import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceGuide} from './app/note-place-guide.mjs';

test('mixed-script saved stop uses the matched article and only its own travel listing',async()=>{
  const requests=[];
  const load=createPlaceGuide(async raw=>{
    const url=new URL(raw);requests.push(url);
    let data={};
    if(url.hostname==='zh.wikipedia.org'){
      assert.equal(url.searchParams.get('titles'),'测试山 Sample Peak|测试山');
      data={query:{pages:[{missing:true},{title:'测试山',extract:'测试山位于山谷。可以沿步道游览。',pageprops:{wikibase_item:'Q123'},coordinates:[{lat:35,lon:135}]}]}};
    } else if(url.hostname==='en.wikivoyage.org')data={query:{pages:[{title:'Example region',revisions:[{slots:{main:{content:'{{see|wikidata=Q999|content=Another mountain}}\n{{see|name=Sample Peak|wikidata=Q123|directions=Take the east path|content=Summit trail}}'}}}]}]}};
    else if(url.hostname==='www.wikidata.org') data={entities:{Q123:{claims:{P856:[{mainsnak:{datavalue:{value:'https://example.org/visit'}}}]}}}};
    return {ok:true,json:async()=>data};
  });
  const place={label:'测试山 Sample Peak',lat:35,lon:135};
  const [a,b]=await Promise.all([load(place),load(place)]);
  assert.equal(requests.filter(u=>u.hostname==='zh.wikipedia.org').length,1);
  assert.deepEqual(a,b);
  assert.equal(a.official,'https://example.org/visit');
  assert.equal(a.access,'Take the east path');
  assert.deepEqual(a.items.map(item=>item.text),['可以沿步道游览。','Summit trail']);
});
test('empty or ambiguous articles never show an unrelated or stale place',async()=>{
  const load=createPlaceGuide(async()=>({ok:true,json:async()=>({query:{pages:[{title:'同名山',extract:'',pageprops:{disambiguation:''}}]}})}));
  await assert.rejects(load({label:'同名山'}),/暂未找到/);
  await assert.rejects(load({label:'一|二'}),/无效/);
});
test('a saved Places ID can return opening hours and its official link without a wiki article',async()=>{
  const load=createPlaceGuide(async(raw,o)=>{
    const url=new URL(raw);
    if(url.hostname==='places.googleapis.com'){
      assert.equal(url.pathname,'/v1/places/test_id');assert.equal(o.headers['X-Goog-Api-Key'],'test');
      return {ok:true,json:async()=>({displayName:{text:'日出旅馆'},websiteUri:'https://example.org/',regularOpeningHours:{weekdayDescriptions:['星期一 09:00–18:00']}})};
    }
    return {ok:true,json:async()=>({query:{pages:[]}})};
  },async()=>'test');
  const p=await load({label:'旅馆',placeId:'test_id'});
  assert.equal(p.title,'日出旅馆');assert.equal(p.hours.length,1);assert.equal(p.official,'https://example.org/');
});

test('a namesake in another city does not inherit photos, the website, or visit advice',async()=>{
  const load=createPlaceGuide(async(raw)=>{
    const host=new URL(raw).hostname;
    return {ok:true,json:async()=>host==='zh.wikipedia.org'?{query:{pages:[{title:'山间神社',extract:'秋天有红叶。',pageprops:{wikibase_item:'Q123'}}]}}:
      {entities:{Q123:{claims:{P625:[{mainsnak:{datavalue:{value:{latitude:35,longitude:133}}}}]}}}}};
  });
  await assert.rejects(load({label:'山间神社',lat:38,lon:133}),/暂未找到/);
});
