import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {guideRoute,publicKey,venueIdentity} from '../desktop/app/travel-place-keys.mjs';
import publications from '../desktop/app/travel-publications.json' with {type:'json'};
import publishedCards from '../tests/fixtures/atlas/travel-recommendations.json' with {type:'json'};

// Bind the exact reviewed card and attribution to the bytes. A valid file
// must not silently move to another destination, branch or license.
const recordHash=row=>createHash('sha256').update(JSON.stringify(row)).digest('hex');

// The published digest names the WebP. Its bytes have a separate digest
// because the local edition is transcoded, without cropping or metadata.
export function checkAtlasEditions(rows,assets){
  const approved=new Map(assets.filter(a=>a.category==='travel-photograph').map(a=>[a.path,a]));
  const seen=new Set();
  for(const row of rows){
    const {name,region,source,photo:p,revision,sha256}=row;
    const id=/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/([a-f0-9]{64})\.(?:jpg|webp|png)$/.exec(p?.url)?.[1];
    const path='public/travel/'+id+'.webp';
    const terms={'CC0':'publicdomain/zero/1.0','Public domain':'publicdomain/mark/1.0',
      'CC BY 2.1 JP':'licenses/by/2.1/jp','CC BY-SA 1.0':'licenses/by-sa/1.0'};
    const m=/^CC (BY(?:-SA)?) (2\.[05]|3\.0|4\.0)$/.exec(p?.lic);
    const license=m?'licenses/'+m[1].toLowerCase()+'/'+m[2]:Object.hasOwn(terms,p?.lic)&&terms[p.lic];
    if(!id||!name||!region||!/^https:\/\/[^?#]+$/.test(source)||!Number.isSafeInteger(revision)||revision<1||
       !p.credit||!p.caption||!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#]+$/.test(p.page)||
       !license||p.license?.replace(/\/$/,'')!=='https://creativecommons.org/'+license||
       !sha256||approved.get(path)?.sha256!==sha256||approved.get(path)?.recordSha256!==recordHash(row)||
       seen.has(id))throw Error('Invalid Atlas preview for '+name);
    const data=readFileSync(new URL('../'+path,import.meta.url));
    if(data.subarray(0,4).toString()!=='RIFF'||data.subarray(8,12).toString()!=='WEBP'||data.length>1024*1024||
       createHash('sha256').update(data).digest('hex')!==sha256)throw Error('Invalid Atlas bytes for '+name);
    seen.add(id);
  }
}

// No inference from a shared hotel site or a nearby map pin. For guide-only
// records the key authenticates the exact public name, region and source.
const mallAuthorities=new Set([
  'osaka-info.jp','mitsui-shopping-park.com','www.aeon.jp','www.kaiyukan.com','big-step.co.jp',
  'qs-mall.jp','www.est-sc.com','www.diamor.jp','www.herbis.jp','www.breeze-breeze.jp',
  'whity.osaka-chikagai.jp','miraiza.jp','www.jcsc.or.jp'
]);
const cafeAuthorities=new Set(['arabica.com','store.starbucks.co.jp','www.stumptowncoffee.com']);
// These pages describe individual buildings or parks. Approval of one of
// them does not permit all the other locations on the same site or chain.
const venueReferences=new Map([
  ['node/4470590302','https://www.ichizawa.co.jp/shop/'],
  ['node/4427095390','https://www.opa-club.com/kawaramachi/access'],
  ['way/319185024','https://commons.wikimedia.org/wiki/File:Sh%C5%8Dry%C5%ABen,_Arashiyama,_Ky%C5%8Dto_-_Nov_27,_2018.jpg'],
  ['node/2398123196','https://patisserie-gokan.co.jp/shop/kitahama/'],
  ['way/432843532','Q11472816'],['way/189663878','Q11374817'],
  ['node/5111884542','https://www.kyoto-station-building.co.jp/shops/'],
  ['way/205748651','https://www.daimaru.co.jp/kyoto/access.html'],
  ['relation/15447686','Q7903271'],['way/170693374','Q5364342'],['relation/7175826','Q11537741'],
  ['way/493551154','Q11440090'],['way/223084058','Q116733984'],
  ['way/621235316','Q65665536'],['way/47072154','Q11346098'],['way/55895868','Q685328'],
  ['relation/7967788','Q11235194'],['way/47127856','Q5363328'],['way/87148124','Q11189135'],
  ['way/139043545','Q1770607'],['relation/5413419','Q746216'],['relation/5415394','Q6631907'],
  ['way/4848909','Q3266874'],['node/1138633140','Q11590836'],['node/3556759294','Q4929580'],
  ['node/12279564166','Q136919861'],
  ['node/1906505143','https://www.kidsplaza.or.jp/'],
  ['node/5824777961','https://www.legolanddiscoverycenter.com/osaka/']
]);
function reviewedVenue(row){
  const {point,authority,municipality}=row.map;
  if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite))return false;
  const [x,y]=point;
  const host=/^https:\/\/([a-z0-9.-]+)\/[^?#]*$/.exec(authority)?.[1];
  const reference=venueReferences.get(row.source.slice('https://www.openstreetmap.org/'.length));
  if(row.kind==='礼品店'){
    if(row.region!=='日本·东京'||row.map.publisher!==undefined||row.name!==row.local)return false;
    // Individual buildings, including the dated exterior of the registered
    // property. Neither a street address nor another branch may reuse it.
    if(row.source==='https://www.openstreetmap.org/node/4879948722')
      return row.local==='亀戸梅屋敷'&&municipality==='江東区'&&x===139.8255702&&y===35.7016038&&
        authority==='https://kameido-umeyashiki.com/about';
    return row.source==='https://www.openstreetmap.org/node/1385607854'&&row.local==='堀商店'&&
      municipality==='港区'&&x===139.7562394&&y===35.6679288&&
      authority==='https://kunishitei.bunka.go.jp/heritage/detail/101/00000525';
  }
  if(row.map.publisher!==undefined||row.kind==='主题乐园'){
    const original=row.map.publisher;
    return reference===authority&&host&&original?.page===reference&&original.caption===row.name&&
      original.credit?.trim()&&original.url?.startsWith(reference)&&/^[^?#]+\.jpg$/.test(original.url)&&
      !original.license&&!original.lic&&row.region==='日本·大阪'&&municipality==='大阪市'&&
      row.kind==='主题乐园'&&x>=135.3&&x<=135.7&&y>=34.5&&y<=34.9;
  }
  if(reference){
    if(authority!==(reference[0]==='Q'?'https://www.wikidata.org/wiki/'+reference:reference))return false;
    if(row.region==='日本·京都'&&municipality==='京都市'&&['公园','购物中心','百货商店'].includes(row.kind))
      return x>=135.6&&x<=135.9&&y>=34.9&&y<=35.15;
    if(row.region==='日本·大阪'&&municipality==='大阪市'&&['公园','咖啡'].includes(row.kind))
      return x>=135.3&&x<=135.7&&y>=34.5&&y<=34.9;
    return row.region==='日本·东京'&&['目黒区','千代田区','渋谷区','墨田区','台東区','港区','中央区'].includes(municipality)&&
      ['公园','购物中心','咖啡','酒吧'].includes(row.kind)&&x>=139.6&&x<=139.9&&y>=35.6&&y<=35.8;
  }
  if(row.region==='日本·京都'&&municipality==='京都市'&&row.kind==='咖啡')
    return x>=135.6&&x<=135.9&&y>=34.9&&y<=35.15&&cafeAuthorities.has(host);
  return row.region==='日本·大阪'&&municipality==='大阪市'&&row.kind==='购物中心'&&
    x>=135.3&&x<=135.7&&y>=34.5&&y<=34.9&&
    (mallAuthorities.has(host)||/^https:\/\/www\.wikidata\.org\/wiki\/Q[1-9]\d*$/.test(authority));
}

// Restaurant directory records have a distinct signed-off publication
// and listing, even when several branches share an official domain.
function reviewedDining(row){
  if(row.kind!=='餐厅'||row.map||row.replaces||!/^https:\/\/[^#]+$/.test(row.source))return false;
  const card=publishedCards.find(c=>['source','name','local','region','kind'].every(k=>c[k]===row[k]));
  if(!card||!card.listing||!publications.checks.some(([id,,listing])=>
    id===row.publication&&listing===card.listing))return false;
  const {name,local,region,kind,reason,play,source}=card;
  return publications.keys.some(key=>
    recordHash([key,name,local,region,kind,reason,play,source])===row.publication);
}

export function checkGuidePhotos(rows,assets){
  const files=new Map(assets.filter(r=>r.category==='travel-photograph'&&
    r.path==='public/travel/open-images/'+r.sha256+'.jpg').map(r=>[r.sha256,r.recordSha256]));
  const names=new Set(),pages=new Set(),pins=new Set(),prior=new Set();
  for(const row of rows){
    const {name,local,region,kind,source,preview,revision,photo:p}=row;
    const reject=()=>{throw Error('Unverified guide photo for '+name)};
    if(!name||!local||!region||!kind||names.has(name))reject();
    if(row.publication!==undefined){
      if(!reviewedDining(row))reject();
    }else if(!/^https:\/\/[^?#]+$/.test(source))reject();
    else if(row.replaces){
      const {original,point}=row.replaces;
      if(row.map||!/^https:\/\/(?:en|ja|zh)\.wikipedia\.org\/wiki\/[^?#]+$/.test(source)||
        !/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(original?.url)||
        !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#]+$/.test(original?.page)||
        !original.credit||!original.caption||!original.license||!original.lic||original.page===p?.page||prior.has(original.url)||
        point!==undefined&&(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite)))reject();
      prior.add(original.url);
    }else if(row.map){
      // Both the local label and the translated display name are bound to
      // the exact photo record. A chain or a neighbouring shop cannot inherit it.
      const {checked}=row.map;
      if(!/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9]\d*$/.test(source)||pins.has(source)||
        !reviewedVenue(row)||
        !/^\d{4}-\d{2}-\d{2}$/.test(checked)||!Number.isFinite(Date.parse(checked)))reject();
      pins.add(source);
      if(row.map.publisher){
        if(prior.has(row.map.publisher.url))reject();
        prior.add(row.map.publisher.url);
      }
    }else if(region.startsWith('日本·')){
      const route=guideRoute(row);
      if(!route||route.kind!==kind||route.guide!==publicKey('guide',venueIdentity(row)))reject();
    }
    if(!Number.isSafeInteger(revision)||revision<=0||!p?.credit?.trim()||!p.caption?.startsWith(name)||
      !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^?#]+$/.test(p.page)||pages.has(p.page)||
      !/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/[^?#]+$/.test(p.url))reject();
    const grant=/^CC (BY(?:-SA)?) ([234]\.[05])$/.exec(p.lic);
    const terms=grant?'licenses/'+grant[1].toLowerCase()+'/'+grant[2]:
      p.lic==='CC0'?'publicdomain/zero/1.0':p.lic==='Public domain'?'publicdomain/mark/1.0':null;
    if(!terms||p.license?.replace(/\/$/,'')!=='https://creativecommons.org/'+terms)reject();
    if(!/^[a-f0-9]{64}$/.test(preview)||files.get(preview)!==recordHash(row)||!files.delete(preview))reject();
    const data=readFileSync(new URL('../public/travel/open-images/'+preview+'.jpg',import.meta.url));
    if(data.length>1024*1024||data.subarray(0,3).toString('hex')!=='ffd8ff'||
      createHash('sha256').update(data).digest('hex')!==preview)reject();
    names.add(name);
    pages.add(p.page);
  }
}

// Independent from map matching. One reviewed file can illustrate one precisely
// identified public card. It must never introduce a venue, alias, or location.
export function reviewedCardPhotos(proof,registry,guides,views,pins){
  for(const key of ['version','names','map','license','snapshot']){
    if(proof[key]!==registry[key])throw Error('Unreviewed map snapshot for photos');
  }
  const seen=new Set(),rows=[];
  for(const binding of proof.cards){
    const {ref,label,local,area,kind,municipality,point,entity,mapEntity,scope,article,authority,
      page,caption,jpeg,preview,digest,camera,revision,checked}=binding;
    const reject=()=>{throw Error('Invalid reviewed card photo '+ref)};
    const link=registry.places.find(l=>l.q===entity);
    const valid=p=>p?.length===2&&p.every(Number.isFinite)&&p[0]>122&&p[0]<155&&p[1]>20&&p[1]<47;
    if(!/^(node|way|relation)\/[1-9]\d*$/.test(ref)||seen.has(ref)||views.has(ref)||!valid(point)||
      !area.startsWith('日本·')||!label||!local||!kind||!municipality||!caption||
      !Number.isSafeInteger(checked)||!page.startsWith('https://commons.wikimedia.org/wiki/File:')||
      !(mapEntity&&mapEntity===entity||authority?.startsWith('https://'))||
      pins[ref]&&pins[ref][0]!==article||registry.places.some(l=>l.related?.ref===ref))reject();
    if(scope==='historic'){
      // An obsolete bath inside the complex needs its own historical
      // photograph. It cannot use any photo belonging to the racecourse.
      if(!jpeg||article||entity||!valid(camera)||!caption.includes('2011')||
        Math.hypot((point[0]-camera[0])*Math.cos(point[1]*Math.PI/180),point[1]-camera[1])*111320>45)reject();
    }else if(!link||link.source!==article||!Number.isSafeInteger(revision)||
        link.region.split('·').at(-1)!==area.split('·').at(-1)||
        !['site','overlook','grounds','entrance','main-shop'].includes(scope)||
        /店|购物/.test(kind)&&(!authority||!['entrance','main-shop'].includes(scope)))reject();
    const guide=guides.get(article);
    const source=jpeg?binding.photo:guide?.photos.find(p=>p.page===page&&p.preview===preview);
    if(!jpeg&&(guide?.name!==link.name||guide?.region!==link.region)||
      !source?.credit||!source.lic||!source.license.startsWith('https://creativecommons.org/')||
      !/^https:\/\/(thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(source.url))reject();
    const key=jpeg||preview;
    if(!/^[a-f0-9]{64}$/.test(key)||!!jpeg===!!preview)reject();
    const path=jpeg?'open-images/'+key+'.jpg':key+'.webp';
    const data=readFileSync(new URL('../public/travel/'+path,import.meta.url));
    if(createHash('sha256').update(data).digest('hex')!==(jpeg||digest))reject();
    const photo={...source,page,caption,packagedOnly:true};
    rows.push({ref,label,local,area,kind,point,photo,jpeg:jpeg??''});
    seen.add(ref);
  }
  return rows;
}
