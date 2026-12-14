import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceResearch,createPlaceGuide,googlePlaceGuide,matchGooglePlace} from './app/note-place-guide.mjs';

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
  const requests=[];
  const load=createPlaceGuide(async(raw,o)=>{
    requests.push(new URL(raw).hostname);
    const url=new URL(raw);
    if(url.hostname==='places.googleapis.com'){
      assert.equal(url.pathname,'/v1/places/test_id');assert.equal(o.headers['X-Goog-Api-Key'],'test');
      return {ok:true,json:async()=>({displayName:{text:'日出旅馆'},websiteUri:'https://example.org/',regularOpeningHours:{weekdayDescriptions:['星期一 09:00–18:00']}})};
    }
    return {ok:true,json:async()=>({query:{pages:[]}})};
  },async()=>'test');
  const p=await load({label:'旅馆',placeId:'test_id'});
  assert.deepEqual(requests,['places.googleapis.com']);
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

test('an encyclopedia fallback never queries Google twice or reopens the keychain', async () => {
  let keyReads=0;
  const load=createPlaceGuide(async url=>{
    assert.notEqual(new URL(url).hostname,'places.googleapis.com');
    return Response.json({query:{pages:[]}});
  },async()=>{keyReads++;return 'test';});
  await assert.rejects(load({label:'测试旅馆',placeId:'test_id',wikiOnly:true}),/暂未找到/);
  assert.equal(keyReads,0);
});

test('a rebranded hotel needs a distinctive full-word prefix plus unambiguous position or street address', async () => {
  const saved = {label:'Alder The Grove, a Sunrise Boutique Hotel, Westport',lat:24,lon:54,address:'21 Willow Lane Westport'};
  const venue = (id, title, longitude=54.0002) => ({
    id,displayName:{text:title},location:{latitude:24,longitude},formattedAddress:'21 Willow Lane, Westport',
  });
  const renamed = venue('rebranded','Alder The Grove Westport Hotel');
  const neighbour = venue('other','Alder The Grove Marina Hotel');
  assert.equal(matchGooglePlace(saved,[neighbour,renamed])?.id,'rebranded');
  assert.equal(matchGooglePlace(saved,[neighbour]),undefined);
  assert.equal(matchGooglePlace(saved,[venue('wrong','Alder The Grovewood Hotel')]),undefined);
  assert.equal(matchGooglePlace(saved,[venue('remote',renamed.displayName.text,54.01)]),undefined);
  assert.equal(matchGooglePlace(saved,[renamed,venue('ambiguous','Alder The Grove Hotel')]),undefined);
  assert.equal(matchGooglePlace({...saved,label:'The Grand Hotel, Westport'},[venue('generic','The Grand Hotel Westport')]),undefined);
  const nameOnly = {label:saved.label};
  assert.equal(matchGooglePlace(nameOnly,[renamed]),undefined);
  assert.equal(matchGooglePlace({...nameOnly,address:'Westport'},[renamed]),undefined);
  assert.equal(matchGooglePlace({...nameOnly,address:saved.address},[renamed])?.id,'rebranded');
  const guide = await googlePlaceGuide(saved, async (url,mask,body) => {
    assert.ok(url.endsWith('/places:searchText'));
    assert.equal(body.languageCode,'en');
    return {places:[neighbour,renamed]};
  });
  assert.equal(guide?.title,renamed.displayName.text);
  const byId = await googlePlaceGuide({...saved,placeId:'rebranded'}, async url => {
    assert.match(url,/\/places\/rebranded\?/);
    return {...renamed,displayName:{text:'全新品牌'}};
  });
  assert.equal(byId?.title,'全新品牌');
});

test('one failed photo does not hide the remaining Google gallery or its individual credits', async()=>{
  const media=[];
  const references=Array.from({length:12},(_,i)=>({name:'places/Site_id/photos/photo_'+i,
    authorAttributions:[{displayName:'Photographer '+i}],googleMapsUri:'https://maps.google.com/?photo='+i}));
  const guide=await googlePlaceGuide({label:'Gallery',placeId:'Site_id'},async url=>{
    if(!url.includes('/media?'))return {displayName:{text:'Gallery'},photos:[null,references[0],...references]};
    const id=/photo_(\d+)\/media/.exec(url)[1];media.push(id);
    if(id==='0')throw Error('Photo expired');
    if(id==='1')return {photoUri:'https://untrusted.example/redirect'};
    return {photoUri:'https://lh3.googleusercontent.com/fixture'+id};
  });
  assert.equal(media.length,10);
  assert.deepEqual(guide.photos.map(p=>p.credit),Array.from({length:8},(_,i)=>'Photographer '+(i+2)));
  assert.equal(guide.photos[0].source,'https://maps.google.com/?photo=2');
  assert.equal(matchGooglePlace({label:'Valdur Grove 湖畔公园'},[{id:'park',displayName:{text:'Valdur Grove'}}])?.id,'park');
  assert.equal(matchGooglePlace({label:'Grand Hotel 迎宾酒店'},[{id:'bad',displayName:{text:'Grand Hotel'}}]),undefined);
});
test('additional Commons pictures are explicitly tagged with the matched place and have individual credits', async()=>{
  const load=createPlaceGuide(async raw=>{
    const u=new URL(raw);
    if(u.hostname==='zh.wikipedia.org')return Response.json({query:{pages:[{title:'测试园',extract:'这是测试园。',pageprops:{wikibase_item:'Q123'}}]}});
    if(u.hostname==='commons.wikimedia.org'){
      assert.equal(u.searchParams.get('gsrsearch'),'haswbstatement:P180=Q123 filetype:bitmap');
      const file={mime:'image/jpeg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Site.jpg',thumburl:'https://thumb.wikimedia.org/wikipedia/commons/test.jpg',
        extmetadata:{Artist:{value:'<a>Example Artist</a>'},LicenseShortName:{value:'CC BY 4.0'}}};
      return Response.json({query:{pages:[{imageinfo:[file]},{imageinfo:[{...file,thumburl:'https://unrelated.example/wrong.jpg'}]}]}});
    }
    return Response.json({});
  });
  const guide=await load({label:'测试园',wikiOnly:true});
  assert.deepEqual(guide.photos,[{url:'https://thumb.wikimedia.org/wikipedia/commons/test.jpg',source:'https://commons.wikimedia.org/wiki/File:Site.jpg',credit:'Example Artist · CC BY 4.0'}]);
});

test('a directions endpoint qualifier cannot borrow coordinates from a different city',async()=>{
  const load=createPlaceGuide(async raw=>{
    const url=new URL(raw);
    if(url.hostname.endsWith('wikipedia.org')){
      const english=url.hostname==='en.wikipedia.org';
      return Response.json({query:{pages:english?[{title:'Harbour Museum',extract:'Harbour Museum is located in Westport.',coordinates:[{lat:40,lon:50}]}]:[]}});
    }
    return Response.json({});
  });
  await assert.rejects(load({label:'Harbour Museum, Eastport',wikiOnly:true}),/暂未找到/);
  const guide=await load({label:'Harbour Museum, Westport',wikiOnly:true});
  assert.deepEqual([guide.lat,guide.lon],[40,50]);
});

test('location evidence reads browser destinations, rejects unrelated pages and reuses in-flight work', async()=>{
  const searches=[];
  const reads=[];
  const research=createPlaceResearch(async()=>'/browser',{
    search:async(binary,query)=>{
      searches.push([binary,query]);
      return ['https://www.google.com/maps/place/Example','https://other.example/inn','https://example.org/visit'];
    },
    read:async url=>{
      reads.push(url);
      if(url.includes('other'))return {url,title:'Other Inn',text:'Private bath with mountain views and included breakfast.'};
      return {url,title:'Sample Inn',text:'A private bath looks out over the valley.\nThe parking area is beside the south entrance.'};
    },
  });
  const place={label:'Sample Inn',address:'Sample valley'};
  const [first,second]=await Promise.all([research(place),research(place)]);
  assert.equal(first,second);
  assert.deepEqual(searches,[['/browser','Sample Inn Sample valley']]);
  assert.deepEqual(reads,['https://other.example/inn','https://example.org/visit']);
  assert.deepEqual(first.map(item=>[item.kind,item.url,item.highlight]),[
    ['experience','https://example.org/visit','private bath'],
    ['access','https://example.org/visit','parking'],
  ]);
});

test('an unavailable browser or a failed match cannot produce verified details', async()=>{
  await assert.rejects(createPlaceResearch(async()=>undefined)({label:'Sample Inn'}),/未找到 Ego Lite/);
  const research=createPlaceResearch(async()=>'/browser',{
    search:async()=>['https://example.org/inn'],
    read:async url=>({url,title:'Different Inn',text:'Private bath and admission information from another property.'}),
  });
  assert.deepEqual(await research({label:'Sample Inn'}),[]);
});
