// The renderer can find one packaged album without loading every guide.
// Keep the name index independent of the reviewed, photo-only bindings.
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {articleAlias,destinationArea} from '../desktop/app/travel-query.mjs';
import {checkAtlasEditions,checkGuidePhotos,reviewedCardPhotos} from './reviewed-card-photos.mjs';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const approved=read('scripts/release-assets.json').assets;
checkGuidePhotos(read('desktop/app/travel-guide-photos.json'),approved);
checkAtlasEditions(read('public/travel/atlas-credits.json'),approved);
const subjects=[];
const registry=read('desktop/app/travel-place-links.json');
const links=registry.places;
const reviewed=read('scripts/travel-card-subjects.json');
const evidence=read('scripts/travel-card-evidence.json');
const requested=new Set(evidence.cards.map(c=>c.article).filter(Boolean)),albums=new Map();
// A historical site's photo may still depict that site. Do not turn its
// historical entity into a current venue, search alias or navigation pin.
const photoLinks=[...links,...reviewed.historicSites];
const byPage=new Map(photoLinks.map(row=>[row.source,row]));
if(byPage.size!==photoLinks.length)throw Error('Duplicate public article in place links');
for(const row of read('ui/workbench/map/landmarks/catalog.json')){
  const {label,region,aliases}=row;
  const country=destinationArea(region)?.country;
  if(!country)throw Error('Unknown landmark area: '+region);
  subjects.push([label,country+'·'+region,'',...aliases]);
}
const files=readdirSync(new URL('../src/data/atlasGuides/',import.meta.url)).sort();
for(const file of files){
  for(const guide of Object.values(read('src/data/atlasGuides/'+file))){
    if(requested.has(guide.source))albums.set(guide.source,guide);
    if(!guide.photos.some(p=>p.preview&&p.credit&&p.license&&existsSync(new URL('../public/travel/'+p.preview+'.webp',import.meta.url))))continue;
    const {name,region}=guide;
    const alias=articleAlias(new URL(guide.source));
    const link=byPage.get(guide.source);
    if(link){
      if(link.name!==name||link.region!==region||!/^Q[1-9]\d+$/.test(link.q))
        throw Error('Place link does not match the reviewed guide: '+name);
      byPage.delete(guide.source);
    }
    // A reviewed local alias (e.g. 东京铁塔 / 东京塔) already identifies
    // this subject; a second index row would make both names ambiguous.
    if(subjects.some(row=>!row[2]&&row[1]===region&&(row[0]===name||row.slice(3).includes(name))))continue;
    subjects.push([name,region,file[0],...new Set([alias,...link?.labels??[]].filter(v=>v&&v!==name))]);
  }
}
if(byPage.size)throw Error('Unreferenced place links: '+byPage.size);
// The renderer can restore an old, empty public card without re-running
// the query. Keep the attribution and the immutable local image together.
const localSubjects=new Map([
  ['Q11574990',['三年坂','京都','ja','産寧坂']],
  ['Q80622906',['二年坂','京都','en','Ninenzaka']],
  ['Q11437790',['大牧温泉','富山','ja','大牧温泉']],
  ['Q221716',['清水寺','京都','en','Kiyomizu-dera']],
  ['Q270983',['金阁寺','京都','en','Kinkaku-ji']],
  ['Q257473',['银阁寺','京都','en','Ginkaku-ji']],
]);
const images=Object.entries(read('public/travel/open-images/manifest.json')).map(([osm,row])=>{
  const [name,area,lang,title]=localSubjects.get(row.entity);
  localSubjects.delete(row.entity);
  const source='https://'+lang+'.wikipedia.org/wiki/'+encodeURIComponent(title);
  const verified=links.find(link=>link.q===row.entity);
  if(verified&&(verified.source!==source||verified.name!==name))throw Error('Conflicting preview subject '+name);
  return {name,area,source,osm,point:row.point,preview:row.preview,photo:{...row.photo,caption:name}};
});
if(localSubjects.size)throw Error('Missing reviewed local subject');
// This is the boarding building. It has no independent navigation pin.
images.push({name:'小牧港',area:'富山',source:'https://shogawa-yuran.co.jp/access/',
  preview:'da70ae425bbe6b7bf4f4ad97db3259596fa1c9429f6ee4a1c61fb273cbe76b00',
  photo:{caption:'小牧港 · 庄川峡游览船乘船处',credit:'Hirorinmasa',lic:'CC BY-SA 3.0',
    license:'https://creativecommons.org/licenses/by-sa/3.0/',
    url:'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/02/Shogawa_Yuransen_Noriba.jpg/960px-Shogawa_Yuransen_Noriba.jpg',
    page:'https://commons.wikimedia.org/wiki/File:Shogawa_Yuransen_Noriba.jpg'}});
for(const {preview,photo} of images){
  if(!/^[a-f0-9]{64}$/.test(preview)||!photo.credit||!photo.lic||!photo.license.startsWith('https://creativecommons.org/')||
    !photo.page.startsWith('https://commons.wikimedia.org/wiki/File:'))throw Error('Incomplete preview rights');
  const file=readFileSync(new URL('../public/travel/open-images/'+preview+'.jpg',import.meta.url));
  if(createHash('sha256').update(file).digest('hex')!==preview)throw Error('Changed preview '+preview);
}
const pins=Object.fromEntries(links.filter(l=>l.osm&&l.point).map(l=>[l.osm.ref,[l.source,...l.point]]));
// These are exact public card labels from one snapshot. They can identify a
// packaged photo, but never create a search alias, change a pin or merge rows.
for(const field of ['version','map','license','snapshot','names'])
  if(reviewed[field]!==registry[field])throw Error('Photo map metadata differs: '+field);
const byId=new Map(photoLinks.map(l=>[l.q,l]));
if(byId.size!==photoLinks.length)throw Error('Multiple guides for one photo subject');
const related=new Set(links.flatMap(l=>l.related?[l.related.ref]:[]));
const views=new Map();
const valid=xy=>Array.isArray(xy)&&xy.length===2&&xy.every(Number.isFinite)&&
  xy[0]>122&&xy[0]<154.5&&xy[1]>20&&xy[1]<46.5;
const distance=([a,b],[x,y])=>111320*Math.hypot((x-a)*Math.cos(y*Math.PI/180),y-b);
for(const binding of reviewed.subjects){
  const {ref,local,label,area,kind,point,entity,anchor,article,municipality,verifiedPoint,verifiedLabel}=binding;
  const link=byId.get(entity);
  if(!link||views.has(ref)||related.has(ref)||!/^(node|way|relation)\/[1-9]\d+$/.test(ref)||
    !valid(point)||!valid(anchor)||distance(point,anchor)>(article||municipality?130:350)||
    municipality&&(!valid(verifiedPoint)||distance(point,verifiedPoint)>130||verifiedLabel!==local)||
    reviewed.historicSites.includes(link)&&!(article&&municipality)||
    !area.startsWith('日本·')||link.region.split('·').at(-1)!==area.split('·').at(-1)||
    !local||!label||!kind||/店|购物|咖啡|酒吧|住宿|餐厅|商户|旅馆/.test(kind)||
    article&&article!=='ja:'+local||
    link.osm&&(link.osm.ref!==ref||link.osm.name!==local||distance(point,link.point)>130)||
    pins[ref]&&pins[ref][0]!==link.source||
    !subjects.some(([name,region,bucket])=>bucket&&link.name===name&&link.region===region))
    throw Error('Invalid public photo binding: '+ref);
  views.set(ref,{local,label,area,kind,point,name:link.name,region:link.region,source:link.source});
}
const indexFile=new URL('../src/data/atlasPhotoRefs.json',import.meta.url);
const covers=reviewedCardPhotos(evidence,registry,albums,views,pins);
const indexText='{"images":[\n'+images.map(x=>JSON.stringify(x)).join(',\n')+
  '\n],"covers":[\n'+covers.map(x=>JSON.stringify(x)).join(',\n')+
  '\n],"views":{\n'+[...views].map(([key,v])=>JSON.stringify(key)+':'+JSON.stringify(v)).join(',\n')+
  '\n},"pins":{\n'+Object.entries(pins).map(([key,v])=>JSON.stringify(key)+':'+JSON.stringify(v)).join(',\n')+'\n}}\n';
const dest=new URL('../src/data/atlasSubjects.json',import.meta.url);
const data='[\n'+subjects.map(entry=>'  '+JSON.stringify(entry)).join(',\n')+'\n]\n';
// Git may check out a text file with CRLF on Windows. Preserve every
// other byte of the generated index, including row order and final newline.
export function checkSubjectIndex(text){
  if(text.replaceAll('\r\n','\n')!==data)throw Error('Refresh subject index with node scripts/build-atlas-subjects.mjs');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--check')){
    checkSubjectIndex(readFileSync(dest,'utf8'));
    if(readFileSync(indexFile,'utf8').replaceAll('\r\n','\n')!==indexText)throw Error('Refresh photo references');
  }else{
    writeFileSync(dest,data);
    writeFileSync(indexFile,indexText);
  }
  console.log('Packaged photo subjects:',subjects.length);
}
