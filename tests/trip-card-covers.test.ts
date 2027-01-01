import assert from 'node:assert/strict';
import test from 'node:test';
import {atlasPlace,searchCatalog} from '../src/data/tripCatalog';
import {cardImageFile,bundledCardPhotos,cardPhotoSubject,guideSourceMatches,photoSubjectPlace} from '../src/data/tripBundledPhotos';
import {createCardCovers} from '../src/data/tripCardCovers';
import {placeSubject} from '../src/data/tripSubjects';
import {byName} from './fixtures/atlas/ui';
import refs from '../src/data/atlasPhotoRefs.json';

const sample=byName('清水寺');
const place=(name:string,region='日本·京都')=>{
  const p=atlasPlace({...sample,name,local:name,region,photo:undefined},[])!;
  p.point={label:name};
  p.sources=[];
  return p;
};
test('empty card covers use verified, separate local subjects without creating pins or album entries',()=>{
  const photos=(name:string,city?:string)=>bundledCardPhotos(place(name,city)).map(p=>p.caption);
  for(const n of ['三寧坂','三宁坂','産寧坂','Sannen-zaka','さんねいざか']){
    assert.deepEqual(photos(n,'日本·京都府京都市'),['三年坂'],n);
  }
  for(const n of ['三年二坂','三年二坂、三宁坂','三年二坂（三宁坂）','二年坂与三年坂']){
    assert.deepEqual(photos(n),['三年坂','二年坂'],n);
  }
  const pier='小牧港 · 庄川峡游览船乘船处';
  assert.deepEqual(photos('庄川峡游览小牧港','日本·富山'),[pier]);
  assert.deepEqual(photos('大牧温泉和庄川峡游览小牧港','日本·富山'),[pier,'大牧温泉']);
  assert.deepEqual(photos('大牧温泉','日本·富山县南砺市'),['大牧温泉']);
  assert.deepEqual(photos('小牧港','富山県砺波市'),[pier]);
  assert.deepEqual(photos('三年坂','日本·京都府宇治市'),[]);
  assert.deepEqual(photos('大牧温泉','日本·富山市'),[]);
  assert.deepEqual(photos('小牧港','日本·爱知'),[]);
  for(const n of ['三宁坂茶屋','三年二坂和清水寺','三年坂东店','三年版','三年坂 2 号店'])assert.deepEqual(photos(n),[]);
  const p=place('三宁坂'),before=structuredClone(p);
  const [first]=bundledCardPhotos(p);
  assert.match(cardImageFile(first)!,/^travel\/open-images\/[a-f0-9]{64}\.jpg$/);
  assert.equal(cardImageFile({...first}),undefined);
  assert.deepEqual(p,before);
  assert.deepEqual(bundledCardPhotos({...p,kind:'咖啡店'}),[]);
  assert.deepEqual(bundledCardPhotos({...p,local:'二年坂'}),[]);
  for(const point of [{personalPin:true as const},{placeId:'example'},{lat:34.96,lon:135.7},{openSource:'https://www.openstreetmap.org/way/1'}])
    assert.deepEqual(bundledCardPhotos({...p,point:{...p.point,...point}}),[]);
  for(const capture of [{fields:['address']},{fields:[],album:{hidden:['hidden'],photos:[]}},{fields:[],album:{hidden:[],photos:[{fileId:'mine'}]}}])
    assert.deepEqual(bundledCardPhotos({...p,capture:capture as typeof p.capture}),[]);
});

test('a legacy map source can select its own bundled guide only at the reviewed point',()=>{
  const p=place('京都铁道博物馆');
  const source='https://www.openstreetmap.org/way/290375264';
  const article='https://en.wikipedia.org/wiki/Kyoto_Railway_Museum';
  p.point={...p.point,lon:135.7425,lat:34.9872222};
  p.sources=[['map','公共地图',source]];
  const mapped=photoSubjectPlace(p);
  assert.equal(p.point.openSource,undefined);
  assert.equal(placeSubject(mapped)?.name,p.name);
  assert(guideSourceMatches(mapped,article));
  assert(!guideSourceMatches(mapped,'https://en.wikipedia.org/wiki/Kiyomizu-dera'));
  assert(!guideSourceMatches({...mapped,point:{...mapped.point,lat:35}},article));
  p.sources.push(['other','另一处','https://www.openstreetmap.org/way/1']);
  assert.equal(photoSubjectPlace(p),p);
});

test('translated card labels require the precise public map object, location, kind and original name',()=>{
  const p=place('鐵道博物館','日本·埼玉');
  const article='https://en.wikipedia.org/wiki/Railway_Museum_(Saitama)';
  const id='https://www.openstreetmap.org/way/30614323';
  p.local='鉄道博物館';
  p.kind='博物馆';
  p.point={...p.point,openSource:id,lon:139.6181358,lat:35.9213825};
  const old=structuredClone(p);
  assert.equal(cardPhotoSubject(p)?.name,'铁道博物馆');
  assert(guideSourceMatches(p,article));
  assert(!guideSourceMatches(p,'https://en.wikipedia.org/wiki/Kyoto_Railway_Museum'));
  assert.deepEqual(old,p);
  for(const change of [{region:'日本·京都'},{local:'鉄道博物館別館'},{kind:'咖啡店'},{name:'餐厅'},
    {point:{...p.point,lat:35.9222}},{point:{...p.point,openSource:id+'9'}},{point:{...p.point,personalPin:true as const}},
    {profile:{...p.profile,catalogAt:undefined}}]){
    assert(!guideSourceMatches({...p,...change},article));
  }
  delete p.point.openSource;
  p.sources=[['old','地图',id]];
  const restored=photoSubjectPlace(p);
  assert(guideSourceMatches(restored,article));
  assert.equal(cardPhotoSubject(restored)?.name,'铁道博物馆');
});

test('each additional public cover is bound to one immutable map label, kind and position',()=>{
  const seen=new Set<string>();
  for(const r of refs.covers){
    const p=place(r.label,r.area);
    p.kind=r.kind;
    p.local=r.local;
    const source='https://www.openstreetmap.org/'+r.ref;
    p.point={...p.point,openSource:source,lon:r.point[0],lat:r.point[1]};
    const saved=structuredClone(p);
    const [cover]=bundledCardPhotos(p);
    assert.equal(cover,r.photo,r.ref);
    assert(cover.packagedOnly&&cover.credit&&cover.license&&cover.page);
    assert(!seen.has(cover.page));
    seen.add(cover.page);
    if(r.jpeg)assert.equal(cardImageFile(cover),'travel/open-images/'+r.jpeg+'.jpg');
    assert.equal(cardImageFile({...cover}),undefined);
    if(r.ref==='way/465595143')assert.match(cover.caption,/クアガーデン.*2011/);
    for(const change of [{name:'同名分店'},{region:'日本·其他'},{local:r.local+'支店'},{kind:'咖啡店'},
      {point:{...p.point,lon:r.point[0]+0.001}},{point:{...p.point,openSource:source+'1'}},
      {point:{...p.point,personalPin:true as const}},{profile:{...p.profile,catalogAt:undefined}}]){
      assert.deepEqual(bundledCardPhotos({...p,...change}),[],r.ref);
    }
    for(const capture of [{title:'手写标题'},{album:{hidden:[cover.url],photos:[]}},{album:{hidden:[],photos:[],cover:'my-photo'}}])
      assert.deepEqual(bundledCardPhotos({...p,capture:{version:'v1',fields:[],...capture}}),[]);
    assert.deepEqual(bundledCardPhotos({...p,capture:{version:'v1',fields:['address']}}),[]);
    assert.deepEqual(p,saved);
  }
});

test('same-source search results temporarily fill an empty card across tabs without changing the original',async()=>{
  const p=atlasPlace({...sample,photo:undefined},[])!;
  const old=structuredClone(p);
  const read=async (row:typeof sample)=>searchCatalog('清水寺','京都',[p],async()=>({rows:[row]}),()=>true);
  const batch=await read(sample);
  assert.equal(batch.known[0],p);
  const view=createCardCovers();
  view.include(batch.knownCovers);
  assert.equal(view.get(p)?.url,sample.photo?.url);
  assert.equal(createCardCovers().get(p),undefined);
  assert.deepEqual(p,old);
  assert.equal(view.get({...p,profile:{...p.profile,localPicturesOnly:true}}),undefined);
  assert.equal(view.get({...p,point:{...p.point,personalPin:true}}),undefined);
  assert.equal(view.get({...p,turn:'other'}),undefined);
  for(const row of [{...sample,point:[135.75,35] as [number,number]},{...sample,region:'日本·大阪'},
    {...sample,local:'别的分店',name:'别的分店'},{...sample,photo:{...sample.photo!,url:'https://example.org/test.jpg'}}])
    assert.equal((await read(row)).knownCovers,undefined);
});
