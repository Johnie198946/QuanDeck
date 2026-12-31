import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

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
