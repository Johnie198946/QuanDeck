import assert from 'node:assert/strict';
import test from 'node:test';
import {atlasPlace,searchCatalog} from '../src/data/tripCatalog';
import {cardImageFile,bundledCardPhotos,cardPhotoSubject,guideSourceMatches,photoSubjectPlace,withCatalogPhotos} from '../src/data/tripBundledPhotos';
import {createCardCovers} from '../src/data/tripCardCovers';
import {placeSubject} from '../src/data/tripSubjects';
import {byName} from './fixtures/atlas/ui';
import refs from '../src/data/atlasPhotoRefs.json';
import guides from '../desktop/app/travel-guide-photos.json';
import {atlasCredit,atlasBadge} from '../src/data/atlasCredit';
import changes from '../src/data/atlasCreditChanges.json';

const sample=byName('清水寺');

test('the dated historic storefront is labelled on its own exact file and source page',()=>{
  const {photo}=guides.find(r=>r.name==='堀商店')!;
  assert.equal(atlasBadge(photo),'历史影像');
  assert.equal(atlasBadge({...photo,url:photo.url+'.jpg'}),undefined);
  assert.equal(atlasBadge({...photo,page:photo.page+'2'}),undefined);
  assert.match(photo.caption,/2014.*非营业现况/);
  assert.equal(atlasCredit(photo),photo);
});

test('historical captions and credit corrections are read-only and scoped to an exact publication',()=>{
  for(const {url,page,was,change,badge} of changes){
    const photo={url,page,caption:'实景',credit:'原作者',...was};
    const before=structuredClone(photo),view=atlasCredit(photo);
    assert.deepEqual(view,{...photo,...change});
    assert.equal(atlasBadge(view),badge);
    assert.deepEqual(photo,before);
    assert.equal(atlasCredit(view),view);
    for(const other of [{...photo,page:page+'2'},{...photo,url:url+'.jpg'},
        {...photo,caption:'已更正',credit:'新署名',lic:'已更新'}]){
      assert.equal(atlasCredit(other),other);
    }
  }
});
test('guide-only cards require an unchanged source, region, venue type and label, with no precise pin',()=>{
  for(const {name,region,local,kind,source,preview,photo} of guides.filter(row=>!row.map&&!row.replaces)){
    const card=atlasPlace({...sample,name,local,region,kind,source,point:undefined,photo:undefined},[])!;
    const before=structuredClone(card);
    const [image]=bundledCardPhotos(card);
    assert.deepEqual(image,photo,name);
    assert.equal(cardImageFile(image),'travel/open-images/'+preview+'.jpg');
    assert.deepEqual(card,before);
    for(const altered of [{...card,kind:'同名分店'},{...card,region:'其他地区'},
      {...card,point:{...card.point,lon:138,lat:36}},{...card,sources:[]},
      {...card,local:'别馆'},{...card,profile:{...card.profile,photos:[sample.photo!]}}])
      assert.deepEqual(bundledCardPhotos(altered),[],name);
  }
});
test('more precise editions are read-only and tied to the exact old receipt, subject and pin',()=>{
  const editions=guides.filter(row=>row.replaces);
  assert.ok(editions.some(r=>r.name==='罗马国家博物馆'));
  const obuse=editions.find(r=>r.name==='小布施栗子街巷')!;
  assert.match(obuse.replaces!.original.page,/Ganshoin_Hondo/);
  assert.match(obuse.photo.page,/Chestnut_wood_block_pavement_at_Obuse/);
  for(const {name,region,local,kind,source,preview,photo,replaces} of editions){
    const {original,point}=replaces!;
    const card=atlasPlace({...sample,name,local,region,kind,source,photo:original,
      point:point?[point[0],point[1]]:undefined},[])!;
    const before=structuredClone(card);
    const [image]=withCatalogPhotos(card).profile.photos;
    assert.deepEqual(image,photo,name);
    assert.equal(cardImageFile(image),'travel/open-images/'+preview+'.jpg');
    assert.deepEqual(card,before);
    assert.deepEqual(bundledCardPhotos({...card,profile:{...card.profile,photos:[]}}),[]);
    for(const altered of [{...card,kind:'同名分店'},{...card,region:'其他地区'},{...card,sources:[]},
      {...card,local:'别馆'},{...card,point:{...card.point,personalPin:true as const}},
      {...card,point:{...card.point,lon:130,lat:30}},{...card,profile:{...card.profile,catalogAt:undefined}}])
      assert.deepEqual(withCatalogPhotos(altered).profile.photos,[original],name);
    for(const other of [{...original,url:original.url+'1'},{...original,page:original.page+'1'},
      {...original,caption:'已核验的新说明'},{...original,credit:'不同的署名'}])
      assert.deepEqual(withCatalogPhotos({...card,profile:{...card.profile,photos:[other]}}).profile.photos,[other],name);
    const album={photos:[],hidden:[original.url]};
    assert.deepEqual(withCatalogPhotos({...card,capture:{fields:[],album} as typeof card.capture}).profile.photos,[]);
  }
});
test('local venue photographs replace only the exact public thumbnail in an untouched album',()=>{
  const venues=guides.filter(row=>row.map?.publisher);
  assert.ok(venues.some(row=>row.name==='キッズプラザ大阪'));
  assert.ok(venues.some(row=>row.name==='大阪樂高樂園'));
  for(const {name,local,region,kind,source,preview,photo,map} of venues){
    const {point,publisher}=map!;
    const old=publisher!;
    const card=atlasPlace({...sample,name,local,region,kind,source,point:[point[0],point[1]],photo:old},[])!;
    const before=structuredClone(card);
    assert.deepEqual(card.profile.photos,[old]);
    const [visible]=withCatalogPhotos(card).profile.photos;
    assert.deepEqual(visible,photo,name);
    assert.equal(cardImageFile(visible),'travel/open-images/'+preview+'.jpg');
    assert.deepEqual(card,before);
    for(const patch of [{name:name+' 别馆'},{local:'其他分店'},{sources:[]},{region:'日本·东京'},{kind:'商店'},
      {point:{...card.point,lon:point[0]+0.01}},{point:{...card.point,openSource:source+'9'}},
      {point:{...card.point,personalPin:true as const}},{profile:{...card.profile,catalogAt:undefined}}])
      assert.deepEqual(withCatalogPhotos({...card,...patch}).profile.photos,[old],name);
    for(const other of [{...old,url:old.url+'1'},{...old,caption:old.caption+' 2'},{...old,page:old.page+'2'},
      {...old,credit:'其他来源'},{...old,license:'https://example.org/terms'}])
      assert.deepEqual(withCatalogPhotos({...card,profile:{...card.profile,photos:[other]}}).profile.photos,[other]);
    const album={photos:[],hidden:[old.url]};
    assert.deepEqual(withCatalogPhotos({...card,capture:{fields:[],album} as typeof card.capture}).profile.photos,[]);
    assert.deepEqual(withCatalogPhotos({...card,capture:{fields:[],album:{...album,hidden:[],cover:old.url}} as typeof card.capture}).profile.photos,[old]);
  }
});
test('map-only photos require the same reviewed object and centre in addition to the unedited venue',()=>{
  const venues=guides.filter(row=>row.map);
  assert(venues.some(q=>q.kind==='咖啡')&&venues.some(q=>q.kind==='购物中心'&&q.name!==q.local));
  for(const kind of ['百货商店','公园','酒吧'])assert(venues.some(q=>q.kind===kind));
  for(const {name,region,local,kind,source,preview,photo,map} of venues){
    const [lon,lat]=map!.point;
    const card=atlasPlace({...sample,name,local,region,kind,source,point:[lon,lat],photo:undefined},[])!;
    const [image]=bundledCardPhotos(card);
    assert.deepEqual(image,photo,name);
    assert.deepEqual(bundledCardPhotos({...card,profile:{...card.profile,localPicturesOnly:true}}),[photo]);
    assert.equal(cardImageFile(image),'travel/open-images/'+preview+'.jpg');
    for(const patch of [{point:{...card.point,openSource:source+'1'}},{point:{...card.point,lon:lon+.001}},
      {point:{...card.point,personalPin:true as const}},{point:{...card.point,placeId:'mine'}},{region:region+'·别区'},
      {profile:{...card.profile,photoLinks:[sample.photo!]}},{profile:{...card.profile,catalogAt:undefined}},
      {local:'同名分店'},{name:name+' 别馆'},{point:{...card.point,label:'同名分店'}},
      {kind:'店铺'},{sources:[]},{profile:{...card.profile,photos:[sample.photo!]}}])
      assert.deepEqual(bundledCardPhotos({...card,...patch}),[],name);
  }
});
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

test('a decoded detail only wakes the exact failed card in the same trip and only while mounted',()=>{
  const p=atlasPlace(sample,[])!;
  const old=structuredClone(p);
  const view=createCardCovers();
  const seen:string[]=[];
  const stop=view.watchFailure(p,s=>seen.push(s));
  const url=sample.photo!.url;
  const local:typeof p={...p,profile:{...p.profile,localPicturesOnly:true}};
  const privatePin:typeof p={...p,point:{...p.point,personalPin:true}};
  for(const other of [local,privatePin,{...p,turn:'another'},{...p,region:'另一座城市'},
    {...p,point:{...p.point,openSource:'https://www.openstreetmap.org/node/431'}},
    {...p,point:{...p.point,lon:135.7}},{...p,local:'另一家分店'}])view.decoded(other,url);
  createCardCovers().decoded(p,url);
  assert.equal(view.watchFailure(local,()=>assert.fail()),undefined);
  assert.equal(view.watchFailure(privatePin,()=>assert.fail()),undefined);
  assert.deepEqual(seen,[]);
  view.decoded(old,url);
  stop!();
  view.decoded(p,url);
  assert.deepEqual(seen,[url]);
  assert.equal(view.get(p),undefined);
  assert.deepEqual(p,old);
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
