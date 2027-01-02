import assert from 'node:assert/strict';
import test from 'node:test';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {newStudio} from '../src/data/studioStore';
import {newTripDay} from '../src/data/tripPlan';
import {travelMapsUrl} from '../src/data/travelRoute';
import {directoryCover} from '../src/data/tripPictureScope';
import {placeItem,manualBody,mapCardFacts,itineraryRemark} from '../src/data/travelStudio';
import {atlasPlace} from '../src/data/tripCatalog';
import {printSketch,sketchKind} from '../src/data/tripSketch';
import {exportStudio,journalReadingCopy,linkedHandbook} from '../src/data/studioExport';
import {loadTripImages,publicationPictures,publicationResources} from '../src/data/tripPublicationPictures';
import {guideIdentity,publicationGuides,readPublicationGuides,visitGuideRequest} from '../src/data/tripPublicationGuides';
import {atlasGuideKey,type AtlasGuide} from '../src/data/atlasGuide';
import type {AtlasSearch,VisitNotes} from '../src/data/tripAtlas';
import {byName} from './fixtures/atlas/ui';
import guides from '../desktop/app/travel-guide-photos.json';

const base=byName('清水寺'),raster='data:image/jpeg;base64,/9j/2Q==';
test('name-only public entries have a sourced orientation cue without inferring an address or route',()=>{
  const {note}=saved();
  const source='https://www.openstreetmap.org/node/83',name='小路咖啡';
  const shop=atlasPlace({...base,region:'日本·京都',kind:'咖啡',name,local:name,address:'',source,photo:null,
    recorded:Date.parse('2026-12-29T00:00:00Z')/1000,point:[135.754,34.986],
    hours:'地图记录 Mo-Su 11:00-17:30，出发前请复核',reason:'京都 · 咖啡',play:name},[])!;
  note.studio!.userPlaces=[shop];
  note.studio!.favorites=[shop.key];
  const before=structuredClone(note);
  const facts=mapCardFacts(shop)!;
  assert.equal(facts.address,'');
  assert.equal(facts.position?.text,'京都站西侧，直线约 450 米');
  assert.match(facts.summary!,/京都站西侧.*每天 11:00–17:30/);
  assert.equal(facts.compactHours,'每天 11:00–17:30');
  assert.doesNotMatch(mapCardFacts({...shop,suggested:true})!.summary!,/每天/);
  for(const format of ['html','md'] as const){
    const body=exportStudio(note,format);
    assert.match(body,/京都站西侧，直线约 450 米/);
    assert.match(body,/https:\/\/kyoto\.travel\/en\//);
    assert.doesNotMatch(body,/步行约|最近车站|我的坐标/);
  }
  assert.deepEqual(note,before);
  for(const patch of [{personalPin:true},{openSource:source+'1'},{placeId:'unrelated'},{lat:40}] as const)
    assert.equal(mapCardFacts({...shop,point:{...shop.point,...patch}})?.position,undefined);
  assert.equal(mapCardFacts({...shop,region:'日本·大阪'})?.position,undefined);
  shop.profile.play='地图地址与门店信息有冲突，请按店名核对入口。';
  assert.equal(mapCardFacts(shop)?.position,undefined);
});

test('scheduled map stops keep the source and hours, a name-only hint never doubles the title',()=>{
  const {note}=saved(),name='小路咖啡',source='https://www.openstreetmap.org/node/83';
  const shop=atlasPlace({...base,region:'日本·京都',kind:'咖啡',name,local:name,address:'',source,
    recorded:Date.parse('2026-12-29T00:00Z')/1000,point:[135.754,34.986],photo:null,
    hours:'地图记录 Mo-Su 11:00-17:30，出发前请复核',reason:'京都 · 咖啡',play:name,
    tips:'© OpenStreetMap contributors · ODbL 1.0 · 2026-12-29 快照。'},[])!;
  note.studio!.userPlaces=[shop];
  note.studio!.favorites=[shop.key];
  const day=newTripDay(),stop=placeItem(shop);
  day.items=[stop];
  day.advice={food:'先看咖啡厅营业日',base:'车站一带',tip:'确认 <预约>'};
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  note.body=manualBody(note.projectTripPlan);
  Object.assign(note.studio!,{manual:false,localGuide:true,planning:false,generated:{title:note.title,body:note.body}});
  const before=structuredClone(note),md=exportStudio(note,'md');
  assert.match(note.body,/小路咖啡  京都站西侧/);
  assert.doesNotMatch(md,/小路咖啡\s+小路咖啡|还想去/);
  for(const value of [source,'## 地点指南','每天 11:00–17:30','2026-12-29 快照','© OpenStreetMap contributors'])
    assert.ok(md.includes(value),value);
  const book=exportStudio(note,'html');
  const html=book.split('<section id="day0-item0"')[1].split('</section>')[0];
  assert.doesNotMatch(book,/<div id="route0"|href="#route0"/);
  assert.ok(html.includes('打开地图 ↗')&&html.includes(source));
  assert.match(book,/<strong>餐饮<\/strong>先看咖啡厅营业日/);
  assert.match(book,/<strong>住宿<\/strong>车站一带/);
  assert.match(book,/<strong>提醒<\/strong>确认 &lt;预约&gt;/);
  assert.doesNotMatch(html,/<p>小路咖啡<\/p>/);
  assert.match(html,/京都站西侧/);
  assert.match(exportStudio(note,'csv'),/京都站西侧/);
  assert.deepEqual(before,note);
  stop.map!.from.personalPin=true;
  assert.doesNotMatch(manualBody(note.projectTripPlan),/京都站/);
  stop.journey!.customDetail=true;
  assert.match(manualBody(note.projectTripPlan),/小路咖啡  小路咖啡/);
  note.body='手写的正文';
  assert.doesNotMatch(exportStudio(note,'md'),/地点指南/);
});

test('a web edition with an empty cache still shares one local print for a linked cover, day and stop',()=>{
  const {note,city}=saved(),day=newTripDay();
  day.items=[placeItem(city)];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  note.studio!.favorites=[city.key];
  for(const html of [linkedHandbook(note,new Map()),exportStudio(note,'html'),journalReadingCopy(note)]){
    assert.match(html,/img-src data: https:;/);
    assert.equal(html.match(/<img [^>]*data-print="0"/g)?.length,3);
    assert.equal(html.match(/--place-art:url\("data:image\/svg\+xml,/g)?.length,1);
    assert.doesNotMatch(html,/<script|onerror=/);
    assert.ok(html.includes(city.profile.photos[0].credit));
  }
  city.point.personalPin=true;
  assert.doesNotMatch(linkedHandbook(note,new Map()),/data-print="0"/);
});

test('an amenity or alias can carry an orientation cue into a day without changing the public pin',()=>{
  const {note}=saved(),source='https://www.openstreetmap.org/node/83',name='巷里礼品店',local='路地小物店';
  const clue='京都站西侧，直线约 450 米';
  const shop=atlasPlace({...base,region:'日本·京都',kind:'礼品店',name,local,address:'',source,photo:null,
    recorded:Date.parse('2026-12-29T00:00Z')/1000,point:[135.754,34.986],
    reason:'京都 · 礼品店 · 轮椅可通行',play:'轮椅可通行'},[])!;
  const stop=placeItem(shop),day=newTripDay();
  day.items=[stop];
  note.studio!.userPlaces=[shop];note.studio!.favorites=[shop.key];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  const before=structuredClone(note);
  assert.equal(itineraryRemark(stop),clue+' · 轮椅可通行');
  for(const format of ['csv','html'] as const){
    const result=exportStudio(note,format);
    assert.ok(result.includes(clue+' · 轮椅可通行'));
    assert.ok(result.includes('https://kyoto.travel/en/'));
  }
  assert.match(manualBody(note.projectTripPlan),/巷里礼品店  京都站西侧，直线约 450 米 · 轮椅可通行/);
  assert.deepEqual(note,before);
  assert.equal(itineraryRemark({...stop,body:"Tiny Gift's"}),clue+" · Tiny Gift's");
  for(const patch of [{personalPin:true},{openSource:source+'8'},{label:'另一分店'},{address:'另一条街'}] as const)
    assert.equal(itineraryRemark({...stop,map:{...stop.map!,from:{...stop.map!.from,...patch}}}),stop.body);
  for(const journey of [{customDetail:true},{customTitle:true}] as const)
    assert.equal(itineraryRemark({...stop,journey:{...stop.journey!,...journey}}),stop.body);
  for(const body of [clue,'地图地址与门店信息有冲突，请按店名核对入口。','新地址 15 号，先去办事'])
    assert.equal(itineraryRemark({...stop,body}),body);
});

test('an address alone on a public map card keeps its location cue through the day and exports',()=>{
  const {note}=saved(),source='https://www.openstreetmap.org/node/84',name='巷里纸伞',local='路地の和傘';
  const clue='京都站西侧，直线约 450 米',address='下京区',caption=clue+' · '+address;
  const shop=atlasPlace({...base,region:'日本·京都',kind:'礼品店',name,local,address,source,photo:null,
    recorded:Date.parse('2026-12-29T00:00Z')/1000,point:[135.754,34.986],
    reason:'京都 · 礼品店',play:address},[])!;
  const stop=placeItem(shop),day=newTripDay();
  day.items=[stop];
  note.studio!.userPlaces=[shop];note.studio!.favorites=[shop.key];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  note.body=manualBody(note.projectTripPlan);
  Object.assign(note.studio!,{manual:false,localGuide:true,planning:false,generated:{title:note.title,body:note.body}});
  const before=structuredClone(note);
  assert.equal(mapCardFacts(shop)?.summary,caption);
  assert.equal(itineraryRemark(stop),caption);
  assert.ok(manualBody(note.projectTripPlan).includes(caption));
  for(const format of ['csv','html','md'] as const){
    const result=exportStudio(note,format);
    assert.ok(result.includes(caption),format);
    assert.ok(result.includes('https://kyoto.travel/en/'),format);
  }
  assert.deepEqual(note,before);
  for(const patch of [{personalPin:true},{openSource:source+'7'},{label:'另一个分店'},{address:'手改地址'}] as const){
    assert.equal(itineraryRemark({...stop,map:{...stop.map!,from:{...stop.map!.from,...patch}}}),address);
    assert.equal(mapCardFacts({...shop,point:{...shop.point,...patch}})?.summary,address);
  }
  for(const journey of [{customDetail:true},{customTitle:true}] as const)
    assert.equal(itineraryRemark({...stop,journey:{...stop.journey!,...journey}}),address);
  assert.equal(itineraryRemark({...stop,reviewAddress:true}),address);
  assert.equal(itineraryRemark({...stop,body:'到现场再挑一把'}),'到现场再挑一把');
  const warning='地图地址与门店信息有冲突，请按店名核对入口。';
  assert.equal(mapCardFacts({...shop,profile:{...shop.profile,play:address+' · '+warning}})?.summary,warning);
});

test('a map card, its HTML article and Markdown each keep one address, amenity, schedule and warning',()=>{
  const {note}=saved();
  const address='小路 5 号',info='有户外座位 · 可外带',name='小路咖啡',source='https://www.openstreetmap.org/node/72';
  const tips='© OpenStreetMap contributors · ODbL 1.0 · 2026-12-29 快照。';
  const shop=atlasPlace({...base,region:'日本·京都',kind:'咖啡',name,local:name,address,source,photo:null,
    recorded:Date.parse('2026-12-29T00:00:00Z')/1000,
    hours:'地图记录 Fr-We 11:00-17:30，出发前请复核',tips,reason:'京都 · 咖啡 · '+info,play:info+' · '+address},[])!;
  note.studio!.userPlaces=[shop];
  note.studio!.favorites=[shop.key];
  const before=structuredClone(note);
  const facts=mapCardFacts(shop)!;
  assert.equal(facts.details,info);
  assert.equal(facts.snapshot,'2026-12-29 快照');
  assert.equal(facts.compactHours,false);
  assert.equal(facts.summary,shop.summary);
  const html=exportStudio(note,'html'),md=exportStudio(note,'md');
  const panel=html.split('<article id="site0"')[1].split('</article>')[0];
  assert.doesNotMatch(panel,/<dt>看点|<dt>怎么玩/);
  assert.match(panel,/<dt>地图信息/);
  assert.doesNotMatch(panel,/<dt>提醒/);
  for(const text of [panel,md])for(const value of [info,'京都 · 咖啡',address,source,'© OpenStreetMap contributors · ODbL 1.0','2026-12-29 快照','周五至次周三 11:00–17:30']){
    assert.equal(text.split(value).length,2,value);
  }
  assert.deepEqual(note,before);
  shop.profile.hours='地图记录 Mo-Su 10:00-22:00，出发前请复核';
  assert.match(mapCardFacts(shop)!.hours,/每天 10:00–22:00/);
  shop.profile.hours='地图记录 Mo-Su,PH 11:00-21:00，出发前请复核';
  assert.equal(mapCardFacts(shop)!.hours,'地图记录 每天（含公共假日）11:00–21:00，出发前请复核');
  shop.profile.hours='地图记录 Mo-Su 11:00-21:00; PH off，出发前请复核';
  assert.equal(mapCardFacts(shop)!.hours,shop.profile.hours);
  for(const raw of ['Fr-We 09:00-18:00; Jan 1 off','Tu 22:30-02:00','Mo-Su 10:00-26:00','24/7']){
    shop.profile.hours='地图记录 '+raw+'，出发前请复核';
    assert.equal(mapCardFacts(shop)!.hours,shop.profile.hours);
  }
  shop.profile.address='日本·京都 小路咖啡';
  shop.profile.play=shop.summary='地图地址与门店信息有冲突，请按店名核对入口。';
  shop.profile.fit={reason:'适合同行的长辈'};
  const next=exportStudio(note,'html');
  assert.match(next,/<dt>看点<\/dt><dd>适合同行的长辈/);
  assert.match(next,/<dt>提醒<\/dt><dd>地图地址与门店信息有冲突/);
  assert.doesNotMatch(exportStudio(note,'md'),/日本·京都 小路咖啡/);
  assert.equal(next.split(shop.summary).length,2);
});

test('a paper illustration is a local label, never a photo or evidence',()=>{
  const {note,art,city}=saved();
  const copy=structuredClone(note);
  const pictures=new Map([[city.profile.photos[0].url,raster]]);
  const html=exportStudio(note,'html',pictures);
  const panels=html.split(/<article id="site\d+"[^>]*>/).slice(1).map(s=>s.split('</article>')[0]);
  assert.equal(panels.length,2);
  const printed=panels.find(s=>s.includes(art.name))!;
  assert.match(printed,/<div class="place-print"><svg .*?<small>示意图<\/small>/);
  assert.doesNotMatch(printed,/<img /);
  assert.match(printed,/联网看原图/);
  assert.match(panels.find(s=>s.includes(city.name))!,/<img /);
  assert.equal(html.split('class="place-print"').length,2);
  assert.doesNotMatch(exportStudio(note,'md'),/示意图/);
  assert.deepEqual(note,copy);
  art.point.personalPin=true;
  assert.doesNotMatch(exportStudio(note,'html',pictures),/class="place-print"/);
});

test('campgrounds have distinct local artwork and labels do not enter SVG',()=>{
  const examples=['柚子营地','酒庄露营区','水边树林','渔村','房车营地'];
  assert.equal(new Set(examples.map(t=>printSketch('露营地',t))).size,5);
  assert.equal(sketchKind('小店','森の珈琲'),'cafe');
  assert.equal(sketchKind('旅馆','山间温泉'),'spring');
  const image=printSketch('咖啡','</svg><script>alert(1)</script>');
  assert.match(image,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(image,/script|href|url\(/i);
  assert.equal(image,printSketch('咖啡','</svg><script>alert(1)</script>'));
});
test('store, admission, food and bar covers keep the venue category on paper, including in offline copies',()=>{
  const samples=[['酒吧','bar'],['礼品店','gift'],['百货商店','market'],['餐厅','dining'],['主题乐园','ticket']];
  const prints=new Set<string>();
  for(const [kind,scene] of samples){
    const label='样本</svg><script>xxxx</script>',source='https://www.openstreetmap.org/way/33';
    assert.equal(sketchKind(kind,label),scene);
    const svg=printSketch(kind,label,source);
    assert.doesNotMatch(svg,/样本|script|href|NaN|openstreetmap|undefined|url\(/i);
    assert.equal(printSketch(kind,label,source),svg);
    prints.add(svg);
  }
  assert.equal(sketchKind('酒吧','カフェティン'),'bar');
  assert.equal(prints.size,5);
});

test('keepsakes are repeatable offline prints with a stable variation per public branch',()=>{
  const source='https://www.openstreetmap.org/node/';
  const prints=Array.from({length:10},(_,i)=>printSketch('礼品店','海边小店',source+(100+i)));
  assert.equal(new Set(prints).size,10);
  assert.ok(prints.every(svg=>!/(?:script|href|url\(|NaN|undefined|海边|openstreetmap)/i.test(svg)));
  assert.equal(prints[0],printSketch('纪念品店','海边小店',source+'100'));
  assert.equal(printSketch('礼品店','小路',source+'100?bad'),printSketch('礼品店','小路'));
});

test('café art varies by public branch while other source text cannot enter or alter the print',()=>{
  const source='https://www.openstreetmap.org/node/';
  const prints=Array.from({length:10},(_,i)=>printSketch('咖啡','山间小店',source+(i+100)));
  assert.ok(new Set(prints).size>=8);
  assert.ok(prints.every(svg=>!/(?:script|href|url\(|NaN|undefined|小店|openstreetmap)/i.test(svg)));
  assert.equal(prints[0],printSketch('咖啡','山间小店',source+'100'));
  assert.equal(printSketch('咖啡','小路',source+'100?bad'),printSketch('咖啡','小路'));
});
function saved(){
  const {name,region,kind,local,source}=guides[0];
  const art=atlasPlace({...base,name,local,source,kind,region,point:undefined,photo:null,
    reason:'展馆的看点',play:'观看展品'},[])!;
  const city=atlasPlace(base,[])!;
  const extra=atlasPlace(byName('金阁寺'),[])!;
  const at='2031-04-02T00:00:00Z';
  const note:KnowledgeNote={id:'guide',title:'两地手册',body:'散步计划',revision:1,
    createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    studio:{...newStudio('散步计划',true),userPlaces:[art,city,extra],favorites:[art.key,city.key]}};
  return {note,art,city,extra};
}
test('a historical photo is identified in the visible handbook credit, including offline',()=>{
  const {note}=saved();
  const {name,local,region,kind,source,map,photo}=guides.find(r=>r.name==='堀商店')!;
  const stop=atlasPlace({...base,name,local,region,kind,source,point:[map!.point[0],map!.point[1]],
    address:'',photo:null,reason:'东京 · 礼品店',play:name},[])!;
  note.studio!.userPlaces=[stop];note.studio!.favorites=[stop.key];
  const copy=linkedHandbook(note,new Map([[photo.url,raster]]));
  assert.ok(copy.includes('<small>历史影像 · '+photo.caption+' · '+photo.credit+'</small>'));
  assert.ok(copy.includes(photo.page)&&copy.includes(photo.license));
});
test('only this edition can embed the selected local cover, independent of public photos',()=>{
  const {note,art,extra}=saved();
  const file={id:'album-published-key',inline:true,type:'image/jpeg',size:1438,name:'private-portrait.jpeg'};
  note.attachments.push(file);
  const album={photos:[{fileId:file.id}],hidden:[]};
  art.capture={version:'first',fields:[],album};
  extra.capture={version:'unselected',fields:[],album};
  const plan=publicationResources(note);
  assert.equal(plan.covers.size,1);
  assert.equal(plan.covers.get(art.key)?.file.id,file.id);
  const key=plan.covers.get(art.key)!.key;
  const covers=new Map([[key,raster]]);
  const original=structuredClone(note);
  assert.ok(plan.urls.every(url=>!url.includes(file.id)));
  assert.ok(!exportStudio(note,'html').includes(raster));
  for(const html of [linkedHandbook(note,new Map(),undefined,covers),
    journalReadingCopy(note,undefined,undefined,undefined,covers),
    exportStudio(note,'html',new Map(),undefined,covers)]){
    assert.equal(html.split(raster).length,2);
    assert.match(html,/img-src data:/);
    assert.match(html,/我的照片/);
    assert.doesNotMatch(html,/album-published-key|private-portrait|unselected/);
  }
  for(const format of ['md','csv'] as const)assert.doesNotMatch(exportStudio(note,format,undefined,undefined,covers),/data:image|album-published-key/);
  assert.deepEqual(note,original);
  const noPrivate=()=>{
    assert.equal(publicationResources(note).covers.size,0);
    assert.ok(!linkedHandbook(note,new Map(),undefined,covers).includes(raster));
  };
  const source=structuredClone(art.capture);
  for(const bad of [
    {photos:[{fileId:file.id,source:'https://example.com/venue'}],hidden:[]},
    {photos:[{fileId:file.id,shared:true}],hidden:[]},
    {photos:[{fileId:file.id,credit:'来源'}],hidden:[]},
    {...album,hidden:[file.id]},{...album,cover:'https://example.com/other.jpg'},
  ]){
    art.capture.album=bad;
    noPrivate();
  }
  art.capture=source;
  for(const change of [{inline:false},{size:0},{type:'image/svg+xml'},{pictureSourceId:'original'},{projectRelativePath:'elsewhere'}]){
    note.attachments=[{...file,...change}];
    noPrivate();
  }
  note.attachments=[file];
  art.point.personalPin=true;noPrivate();delete art.point.personalPin;
  note.studio!.favorites=[];noPrivate();
  for(const modified of [{...original,id:'different'}, {...original,revision:original.revision+1}]){
    assert.ok(!linkedHandbook(modified,new Map(),undefined,covers).includes(raster));
  }
  const changed=structuredClone(original);
  changed.studio!.userPlaces![0].capture!.version='replaced';
  assert.ok(!linkedHandbook(changed,new Map(),undefined,covers).includes(raster));
});

test('a Tokyo map marker gets a sourced bearing and an entrance reminder without inventing a street address',()=>{
  const {note}=saved(),name='街角的小馆',source='https://www.openstreetmap.org/node/853';
  const shop=atlasPlace({...base,region:'日本·东京',kind:'酒吧',name,local:name,address:'',source,
    recorded:Date.parse('2026-12-29T00:00Z')/1000,point:[139.71619,35.66122],photo:null,
    hours:'',reason:'东京 · 酒吧',play:name,
    tips:'© OpenStreetMap contributors · ODbL 1.0 · 2026-12-29 快照。'},[])!;
  const day=newTripDay();
  day.items=[placeItem(shop)];
  note.studio!.userPlaces=[shop];note.studio!.favorites=[shop.key];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  note.body=manualBody(note.projectTripPlan);
  Object.assign(note.studio!,{manual:false,localGuide:true,planning:false,generated:{title:note.title,body:note.body}});
  const before=structuredClone(note);
  for(const format of ['html','md','csv'] as const){
    const text=exportStudio(note,format);
    assert.match(text,/表参道站东南侧，直线约 550 米/);
    assert.match(text,/www\.wikidata\.org\/wiki\/Q1326733/);
    assert.doesNotMatch(text,/步行约|最近车站|<dl><\/dl>/);
    if(format==='csv')assert(!text.includes('日本·东京 '+name));
    else assert.match(text,/核对入口/);
  }
  assert.deepEqual(note,before);
  shop.point.personalPin=true;
  assert.equal(mapCardFacts(shop)?.position,undefined);
});

test('a packaged subject is bound to the chosen public location and budgeted across cover, visit and gallery',async()=>{
  const {note}=saved(),name='隅田公園',source='https://www.openstreetmap.org/relation/14235095';
  const park=atlasPlace({...base,region:'日本·东京',kind:'公园',name,local:name,address:'',source,
    point:[139.8041684,35.715531],photo:null,play:name,localPicturesOnly:true},[])!;
  const day=newTripDay();
  day.items=[placeItem(park)];
  note.studio!.userPlaces=[park];note.studio!.favorites=[];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  const before=structuredClone(note),resources=publicationResources(note);
  assert.equal(resources.guides.subjects.size,1);
  assert.equal(resources.guides.requests.size,0);
  const photo={...base.photo!,credit:'公园照片作者',caption:'隅田公园',localOnly:true as const,
    url:'https://photos.example.org/park.webp',page:'https://photos.example.org/park'};
  const signal=new AbortController().signal;
  let fetched=0,remote=0;
  const pages=await readPublicationGuides(resources.guides,{signal,readPage:async()=>undefined,
    portrait:async place=>place.name===name?{photo,read:async()=>{fetched++;return raster}}:undefined});
  const plan=resources.withGuides(pages);
  assert.deepEqual(plan.urls,[photo.url,photo.url,photo.url]);
  for(const linked of [true,false]){
    const images=await loadTripImages(plan,async()=>{remote++;return ''},signal,linked);
    const html=linked?linkedHandbook(note,images,pages):exportStudio(note,'html',images,pages);
    assert.equal(html.split(raster).length-1,3);
    assert.match(html,/公园照片作者/);
    assert.ok(html.includes(photo.page));
    assert(!html.includes('src="'+photo.url));
    assert.equal(journalReadingCopy(note,undefined,images,pages).split(raster).length-1,3);
  }
  assert.deepEqual([fetched,remote],[2,0]);
  assert.deepEqual(note,before);
  for(const patch of [{point:{...park.point,lon:139.2}},{point:{...park.point,personalPin:true as const}},
    {capture:{version:'v2',title:'我改过的公园',fields:[]}}, {kind:'商店'}]){
    note.studio!.userPlaces=[{...park,...patch}];
    assert.doesNotMatch(linkedHandbook(note,new Map([[photo.url,raster]]),pages),/公园照片作者/);
  }
  note.studio!.userPlaces=[park];
  day.items[0].map!.from.personalPin=true;
  assert.equal(publicationGuides(note).subjects.size,0);
  assert.doesNotMatch(exportStudio(note,'html',new Map([[photo.url,raster]]),pages),/公园照片作者/);
  day.items=[];
  assert.equal(publicationGuides(note).subjects.size,0);
});

const supplemental:VisitNotes={
  food:'附近的食堂',activity:'傍晚的海岸散步',transit:'从西口步行',stay:'车站周边',caution:'<确认天气>',
  references:[['原文 & 资料','https://zh.wikivoyage.org/wiki/Example']],
  checked:1786896000,gallery:['核准的图文页','https://example.org/gallery'],
  location:{scope:'area',label:'海岸',xy:[136,35],system:'WGS84',source:'https://www.openstreetmap.org/way/42'},
};
test('the reader loads only matched local chapters. Extra public travel notes belong to one export',async()=>{
  const {note,art,city,extra}=saved();
  const before=structuredClone(note),selection=publicationGuides(note);
  assert.equal(selection.requests.size,2);
  assert(!selection.requests.has(guideIdentity(extra)));
  const id=atlasGuideKey(city)!;
  assert.ok(id);
  const guide:AtlasGuide={name:city.name,region:city.region,source:city.sources[0][2],checked:'2031-02-10',
    stops:[['第一站','正门集合'],['第二站','到高处看风景']],photos:[],references:[],duration:'一小时'};
  const signal=new AbortController().signal;
  const readPage=async()=>({[id]:guide});
  const local=await readPublicationGuides(selection,{readPage,signal});
  const page=journalReadingCopy(note,undefined,undefined,local);
  assert.match(page,/游览顺序.*正门集合.*到高处看风景/);
  assert.doesNotMatch(page,/傍晚的海岸散步/);
  const wrong=await readPublicationGuides(selection,{signal,readPage:async()=>({[id]:{...guide,region:'别处'}})});
  assert.equal(wrong.size,0);
  const queries:AtlasSearch[]=[];
  const result=await readPublicationGuides(selection,{readPage,signal,read:async request=>{
    queries.push(request);
    return request.question===art.name?{rows:[],guide:supplemental}:{rows:[],issue:'timeout'};
  }});
  assert.deepEqual(queries.map(v=>v.question).sort(),[city.name,art.name].sort());
  assert(queries.every(q=>q.kind==='guide'&&Object.keys(q).sort().join()==='area,center,kind,question'));
  for(const html of [exportStudio(note,'html',new Map(),result),linkedHandbook(note,new Map(),result)]){
    assert.match(html,/游览顺序/);
    assert.match(html,/吃住与出行.*傍晚的海岸散步.*海岸，仅供辨认方位，请另查入口。.*&lt;确认天气&gt;/);
    assert.match(html,/© OpenStreetMap contributors · ODbL/);
    assert.match(html,/CC BY-SA 4.0/);
    assert.match(html,/href="https:\/\/example\.org\/gallery"/);
    assert.doesNotMatch(html,/<确认天气>|src="https:\/\/example\.org\/gallery"/);
    assert.equal(html.split('附近的食堂').length,2);
  }
  assert.deepEqual(before,note);
  assert.doesNotMatch(exportStudio(note,'html'),/附近的食堂/);
});

test('an offline route, edited locations, local searches and cancelled requests never enrich another copy',async()=>{
  const {note,city,art,extra}=saved();
  const day=newTripDay();
  day.items=[placeItem(extra)];
  note.projectTripPlan={days:[day],title:'合成路线',revision:1,ideas:[]};
  assert(publicationGuides(note).requests.has(guideIdentity(extra)));
  note.projectTripPlan.mapLocalOnly=true;
  assert.equal(publicationGuides(note).requests.size,0);
  delete note.projectTripPlan.mapLocalOnly;
  city.profile.localPicturesOnly=true;
  art.point.personalPin=true;
  assert.equal(visitGuideRequest(art),undefined);
  assert.equal(visitGuideRequest(city),undefined);
  assert.equal(publicationGuides(note).requests.size,1);
  const controller=new AbortController();
  let reply!:(value:{rows:[];guide:VisitNotes})=>void;
  const result=await readPublicationGuides(publicationGuides(note),{readPage:async()=>undefined,signal:controller.signal,
    read:()=>new Promise(resolve=>{reply=resolve;controller.abort()})});
  reply({rows:[],guide:supplemental});
  await Promise.resolve();
  assert.equal(result.size,0);
  extra.capture={...extra.capture,fields:['address']} as typeof extra.capture;
  assert.equal(publicationGuides(note).requests.size,0);
});

test('reading copy and both export modes share the selected places, photo rights and original links',async()=>{
  const {note,art,city,extra}=saved();
  const before=structuredClone(note),plan=publicationPictures(note);
  const local=guides[0].photo,other=city.profile.photos[0];
  assert(plan.local.has(local.url));
  assert(!plan.local.has(other.url));
  const calls:string[]=[];
  const controller=new AbortController();
  const read=async(url:string,full?:boolean|'local')=>{calls.push(String(full)+' '+url);return raster};
  const only=await loadTripImages(plan,read,controller.signal,true);
  assert.deepEqual(calls.sort(),['local '+local.url,'local '+other.url].sort());
  assert.equal(only.size,2);
  assert.ok(plan.previews.has(other.url));
  calls.length=0;
  const all=await loadTripImages(plan,read,controller.signal);
  assert.equal(all.size,2);
  assert.equal(calls.filter(s=>s.endsWith(other.url)).length,1);
  assert.ok(calls.every(s=>s.startsWith('local ')));
  for(const html of [linkedHandbook(note,only),journalReadingCopy(note,undefined,only),exportStudio(note,'html',all)]){
    assert.ok(html.includes('src="'+raster+'"'));
    assert.ok(!html.includes('src="'+other.url+'"'));
    assert.ok(html.includes(local.credit)&&html.includes(local.license));
    assert.ok(html.includes('展馆的看点')&&html.includes('观看展品'));
    assert.match(html,/<nav class="wishlist" id="contents"><b>想去清单<\/b>/);
    assert.equal(html.match(/id="contents"/g)?.length,1);
    assert.doesNotMatch(html,/<nav[^>]*><b>地点指南<\/b>/);
    assert.ok(!html.includes(extra.name));
  }
  const text=exportStudio(note,'md');
  assert.ok(text.includes(art.name)&&text.includes(city.name)&&text.includes('想去清单'));
  assert.ok(!text.includes(extra.name));
  assert.deepEqual(note,before);
});

test('exact Commons links can resolve on disk without looking up remote shops or similarly named domains',async()=>{
  const {note,city}=saved();
  const urls=['https://upload.wikimedia.org/wikipedia/commons/1/11/Library.jpg',
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Library.jpg/500px-Library.jpg',
    'https://upload.wikimedia.org.example.org/wikipedia/commons/1/11/Library.jpg','https://example.org/cafe.jpg'];
  city.profile.photos=urls.map(url=>({...city.profile.photos[0],url}));
  note.studio!.favorites=[city.key];
  const plan=publicationPictures(note),requests:string[]=[];
  const results=await loadTripImages(plan,async (url,mode)=>{
    assert.equal(mode,'local');
    requests.push(url);
    return url===urls[0]?raster:'';
  },new AbortController().signal,true);
  assert.deepEqual(requests.sort(),urls.slice(0,2).sort());
  assert.equal(results.size,1);
  assert.equal(results.get(urls[0]),raster);
  assert.equal(plan.local.size,0);
  const html=linkedHandbook(note,results);
  assert.ok(html.includes('src="'+raster+'"'));
  assert.ok(html.includes('src="'+urls[1]+'"'));
});

test('a missing optional preview preserves the web link, without fetching until an illustrated export',async()=>{
  const {note,city}=saved();
  const plan=publicationPictures(note),url=city.profile.photos[0].url;
  const requests:string[]=[],token=new AbortController();
  const read=async(u:string,mode?:boolean|'local')=>{
    if(u!==url)return raster;
    requests.push(String(mode));
    if(mode==='local')throw Error('preview unavailable');
    return raster;
  };
  const linked=await loadTripImages(plan,read,token.signal,true);
  assert.deepEqual(requests,['local']);
  assert.ok(linkedHandbook(note,linked).includes('src="'+url+'"'));
  const full=await loadTripImages(plan,read,token.signal);
  assert.deepEqual(requests,['local','local','undefined']);
  assert.equal(full.get(url),raster);
  await loadTripImages(plan,async(u,mode)=>{
    if(u===url){assert.equal(mode,'local');token.abort()}
    return '';
  },token.signal);
});

test('the same image cannot be loaded remotely through a different chapter, and local read failure never retries online',async()=>{
  const {note,art,city}=saved();
  const url=city.profile.photos[0].url;
  art.profile.photos=[{...city.profile.photos[0],localOnly:true}];
  const plan=publicationPictures(note),calls:unknown[]=[];
  const images=await loadTripImages(plan,async(_,full)=>{calls.push(full);throw Error('missing')},new AbortController().signal);
  assert.equal(images.size,0);
  assert.deepEqual(calls,['local']);
  for(const html of [journalReadingCopy(note),exportStudio(note,'html'),linkedHandbook(note,images)]){
    assert.ok(!html.includes('src="'+url+'"')&&html.includes(url));
  }
  art.profile.photos=[];
  note.studio!.seed='仅限本机，整理散步计划';
  note.projectTripPlan={mapLocalOnly:true,days:[newTripDay()],revision:1,title:note.title,ideas:[]};
  const restricted=publicationPictures(note);
  assert(restricted.local.has(url));
  assert.doesNotMatch(journalReadingCopy(note),/<img [^>]+src="https?:/);
});

test('an offline seed covers older saved photos, both directory and publication, without changing the receipt',async()=>{
  const {directoryCover}=await import('../src/data/tripPictureScope');
  const {note,city}=saved();
  note.studio!.seed='断网，京都散步';
  const before=structuredClone(note);
  assert.ok(directoryCover(note.studio!)?.local);
  const plan=publicationPictures(note);
  assert(plan.offline&&plan.local.has(city.profile.photos[0].url));
  assert.equal(publicationGuides(note).requests.size,0);
  const images=await loadTripImages(plan,async(_url,mode)=>{
    assert.equal(mode,'local');
    return raster;
  },new AbortController().signal);
  assert(images.size>0);
  const html=linkedHandbook(note,images);
  assert(html.includes(raster));
  assert.doesNotMatch(html,/<img[^>]*src="https?:/);
  assert.deepEqual(note,before);
});

test('a scheduled stop leads the handbook, while only saved alternatives appear in the wish list',()=>{
  const {note,art,city,extra}=saved();
  const day=newTripDay();
  day.items=[placeItem(city)];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  note.studio!.seed=art.name+' 和 '+extra.name;
  note.body=manualBody(note.projectTripPlan);
  const before=structuredClone(note);
  const lead=city.profile.photos[0];
  assert.equal(directoryCover(note.studio!,note.projectTripPlan)?.name,city.name);
  assert.equal(publicationPictures(note).urls[0],lead.url);
  const md=exportStudio(note,'md');
  const wishes=md.split('## 还想去\n')[1];
  assert.ok(wishes?.includes('### '+art.name)&&wishes.includes(art.sources[0][2]));
  assert.ok(!wishes.includes(city.name)&&!md.includes(extra.name));
  assert.ok(md.includes(city.name));
  for(const html of [journalReadingCopy(note),exportStudio(note,'html')]){
    assert.ok(html.includes(city.name+' ↗'));
    assert.ok(html.includes('还想去')&&html.includes(art.name)&&!html.includes(extra.name));
    const directory=html.split('<nav id="places"><b>地点指南</b>')[1].split('</nav>')[0];
    assert(directory.includes(city.name)&&!directory.includes(art.name));
  }
  assert.deepEqual(note,before);
});

test('an atlas search string is not printed as a verified address in a guide',()=>{
  const {note,art,city}=saved();
  const locator=art.region+' '+(art.local||art.name);
  assert.equal(art.profile.address,locator);
  const before=structuredClone(note);
  for(const html of [journalReadingCopy(note),exportStudio(note,'html')]){
    assert.ok(html.includes('按名称搜索地图，出发前请确认入口'));
    assert.ok(html.includes('在地图查看位置'));
    assert.ok(!html.includes('>'+locator+' ↗'));
  }
  assert.deepEqual(note,before);
  city.profile.address='仓前街 56 号';
  assert.match(exportStudio(note,'html'),/仓前街 56 号 ↗/);
});

test('name-only routes do not repeat the full place label or drop its district',()=>{
  const road={label:'Enning Road',address:'中国·广东·广州 Enning Road'};
  const pier={label:'天字码头',address:'天字码头 广州'};
  const url=new URL(travelMapsUrl(road,pier));
  assert.equal(url.searchParams.get('origin'),road.address);
  assert.equal(url.searchParams.get('destination'),pier.address);
  const query=(label:string,address:string)=>new URL(travelMapsUrl({label,address})).searchParams.get('query');
  assert.equal(query('晓港公园','晓港公园'),'晓港公园');
  assert.equal(query('天字码头','广州市越秀区沿江中路'),'天字码头 广州市越秀区沿江中路');
});

test('a generated local handbook prints each stop note once and keeps authored text and the appendix',()=>{
  const {note,art}=saved();
  const day=newTripDay();
  const item=placeItem(art);
  item.travelerNote='带上速写本';
  day.items=[item];
  note.projectTripPlan={days:[day],revision:1,title:note.title,ideas:[]};
  const appendix='离馆后去寄明信片';
  note.body=manualBody(note.projectTripPlan)+'\n\n'+appendix;
  assert.match(note.body,/带上速写本/);
  Object.assign(note.studio!,{localGuide:true,manual:false,planning:false,
    generated:{title:note.title,body:note.body,appendixSize:appendix.length}});
  for(const html of [journalReadingCopy(note),exportStudio(note,'html')]){
    assert.equal(html.split('带上速写本').length,2);
    assert.equal(html.split(appendix).length,2);
  }
  note.body='独立写的前言';
  assert.match(journalReadingCopy(note),/独立写的前言/);
});
