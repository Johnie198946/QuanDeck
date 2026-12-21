import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceGuide,googlePlaceGuide,matchGooglePlace} from './app/note-place-guide.mjs';
import {noteMapRequest} from './app/note-google-map.mjs';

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

test('the list fallback requests one thumbnail without triggering a full Google guide',async()=>{
  const req={from:{label:'Gallery',placeId:'Site_id'},mode:'walking',purpose:'guide',coverOnly:true};
  const query=noteMapRequest(req);
  assert.equal(query.coverOnly,true);
  assert.equal(noteMapRequest({...req,purpose:'search'}).coverOnly,undefined);
  assert.equal(noteMapRequest({...req,coverOnly:'true'}).coverOnly,undefined);
  const media=[];
  const guide=await googlePlaceGuide(query.from,async (url,fields)=>{
    if(!url.includes('/media?')){
      assert.doesNotMatch(fields,/rating|editorialSummary|regularOpeningHours/);
      return {displayName:{text:'Gallery'},photos:[null,...[1,2,3].map(i=>({name:'places/Site_id/photos/photo_'+i,
        authorAttributions:[{displayName:'Photographer '+i}],googleMapsUri:'https://maps.google.com/?photo='+i}))]};
    }
    media.push(url);return {photoUri:'https://lh3.googleusercontent.com/fixture1'};
  },matchGooglePlace,query.coverOnly);
  assert.equal(media.length,1);
  assert.match(media[0],/photo_1\/media\?maxWidthPx=600/);
  assert.deepEqual(guide.photos.map(p=>p.credit),['Photographer 1']);
});
test('existing ideas retry one expired reference and keep every contributor on the matched Thai place',async()=>{
  const from={label:'ร้านตัวอย่าง',address:'เมืองตัวอย่าง',matchNames:['示例小馆','https://unused.example','x']};
  const query=noteMapRequest({mode:'walking',from,purpose:'guide',coverOnly:true});
  assert.deepEqual(query.from.matchNames,['示例小馆']);
  const entry={displayName:{text:'示例小馆'},photos:[1,2,3].map(i=>({name:'places/store/photos/p'+i,
    authorAttributions:[{displayName:'A'},{displayName:'B'}]}))};
  const media=[];
  const guide=await googlePlaceGuide(query.from,async (url,fields,body)=>{
    if(body){
      assert.equal(body.languageCode,'th');
      assert.equal(body.textQuery,from.label+' '+from.address);
      return {places:[entry]};
    }
    media.push(url);
    if(media.length===1)throw Error('expired');
    return {photoUri:'https://lh3.googleusercontent.com/cover'};
  },matchGooglePlace,true);
  assert.equal(media.length,2);
  assert.deepEqual(guide.photos.map(p=>p.credit),['A、B']);
  assert.equal(matchGooglePlace(query.from,[entry,entry]),undefined);
  assert.equal(matchGooglePlace(query.from,[{displayName:{text:'示例小馆机场分店'}}]),undefined);
  assert.equal(matchGooglePlace(query.from,[{displayName:{text:from.label.replace('้','')}}]),undefined);
  assert.equal(matchGooglePlace({...query.from,lat:15,lon:100},[{...entry,location:{latitude:17,longitude:100}}]),undefined);
});
test('public covers require a geotag and a matching lead for abbreviated temple names, never a branch redirect',async()=>{
  const label='Wat Sample Ratchawararam Ratchawaramahawihan';
  const place={label,wikiOnly:true,coverOnly:true,lat:15,lon:100};
  const page={title:'Wat Sample',pageimage:'Example.jpg',extract:label+' is a temple.',
    thumbnail:{source:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg'},coordinates:[{lat:15.0001,lon:100}]};
  const guide=(input,overrides={})=>createPlaceGuide(async raw=>{
    assert.equal(new URL(raw).hostname,'en.wikipedia.org');
    const record={...page,...overrides};
    return Response.json({query:{redirects:[{from:input.label,to:record.title}],pages:[record]}});
  })(input);
  const hit=await guide(place);
  assert.equal(hit.photos[0].url,page.thumbnail.source);
  assert.match(hit.photos[0].source,/commons\.wikimedia\.org\/wiki\/File%3AExample.jpg/);
  for(const bad of [{coordinates:[]},{coordinates:[{lat:15.1,lon:100}]},{extract:'A different branch.'},
    {thumbnail:{source:'https://photos.example.org/photo.jpg'}}])await assert.rejects(guide(place,bad));
  await assert.rejects(guide({...place,label:'Blue Store Central'},{title:'Blue Store',extract:'Blue Store Central is a branch.'}));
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

test('a cover requires a decodable image, tries at most three real references and keeps the correct credits',async()=>{
  const names=['broken','tiny','good','extra'],opened=[];
  const request=async url=>url.includes('/media?')?{photoUri:'https://lh3.googleusercontent.com/'+url.split('/').at(-2)}:{
    places:[{displayName:{text:'Cedar Inn'},photos:names.map(displayName=>({
      name:'places/site/photos/'+displayName,authorAttributions:[{displayName}]}))}]};
  const get=accept=>googlePlaceGuide({label:'Cedar Inn'},request,matchGooglePlace,true,async url=>{
    opened.push(new URL(url).pathname);return url.endsWith(accept);
  });
  assert.equal((await get('good')).photos[0].credit,'good');
  assert.deepEqual(opened,['/broken','/tiny','/good']);
  opened.length=0;
  assert.equal((await get('extra')).photosUnavailable,true);
  assert.deepEqual(opened,['/broken','/tiny','/good']);
  let attempts=0;
  await assert.rejects(googlePlaceGuide({label:'Cedar Inn'},async url=>{
    if(url.includes('/media?')){attempts++;throw Error('Google 地点详情查询额度已用完。')}
    return request(url);
  },matchGooglePlace,true),/额度已用完/);
  assert.equal(attempts,1);
});

test('a lodging suffix must be an independently confirmed exact city, never a partial venue or branch',async()=>{
  const place={label:'The Cedar Hotel Portbury',address:'海湾 The Cedar Hotel Portbury'};
  const entry={displayName:{text:'The Cedar'},primaryType:'hotel',
    addressComponents:[{longText:'Portbury',types:['locality']}]};
  const guide=await googlePlaceGuide(place,async (url,fields)=>{
    assert.match(fields,/places.primaryType,places.addressComponents/);
    return {places:[entry]};
  },matchGooglePlace,true);
  assert.equal(guide.title,'The Cedar');
  const local={...entry,displayName:{text:'Cedar Hotel'}};
  assert.equal(matchGooglePlace(place,[local]),local);
  assert.equal(matchGooglePlace(place,[entry,local]),undefined);
  assert.equal(matchGooglePlace({...place,label:'The Cedar Hotel Riverside Portbury'},[entry]),undefined);
  assert.equal(matchGooglePlace({...place,label:'The Grand Hotel Portbury'},[{...entry,displayName:{text:'The Grand'}}]),undefined);
  assert.equal(matchGooglePlace(place,[entry,entry]),undefined);
  assert.equal(matchGooglePlace(place,[{...entry,primaryType:'restaurant'}]),undefined);
  assert.equal(matchGooglePlace(place,[{...entry,addressComponents:[{longText:'Portbury',types:['route']}]}]),undefined);
  assert.equal(matchGooglePlace(place,[{...entry,addressComponents:[{longText:'Woodbury',types:['locality']}]}]),undefined);
  assert.equal(matchGooglePlace({...place,lat:15,lon:100},[{...entry,location:{latitude:17,longitude:100}}]),undefined);
});

test('a missed local spelling tries one translated exact name in the same region, never an ambiguous match',async()=>{
  const place={label:'Sunrise Suites',address:'海湾区 Sunrise Suites',matchNames:['晨光旅馆','其他名称']};
  const requests=[];
  const entry={displayName:{text:'晨光旅馆'}};
  const guide=await googlePlaceGuide(place,async (url,fields,body)=>{
    requests.push([body.textQuery,body.languageCode]);
    return {places:[body.languageCode==='en'?{displayName:{text:'Sunrise Suites Airport'}}:entry]};
  },matchGooglePlace,true);
  assert.deepEqual(requests,[['海湾区 Sunrise Suites','en'],['海湾区 晨光旅馆','zh-CN']]);
  assert.equal(guide.title,'晨光旅馆');
  let count=0;
  assert.equal(await googlePlaceGuide(place,async()=>{count++;return {places:[entry,entry]}},matchGooglePlace,true),undefined);
  assert.equal(count,1);
});
