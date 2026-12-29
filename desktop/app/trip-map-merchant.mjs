import {Parser} from 'htmlparser2';
import {createShareReader} from './shared-preview.mjs';
import {publicKnowledgeUrl} from './knowledge-source.mjs';
import {blockedPage} from './share-metadata.mjs';

const fold=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
const sections=/魅力|貸切|施設|風呂|家族湯|ギャラリー|写真|館内|相册|图集|设施|环境|gallery|photos|facilities|amenities|appeal/i;
const decoration=/logo|banner|spacer|sprite|avatar|qr.?code|tracking|pixel|button|icon|アクセス|地図|地图|案内図/i;

// Follow only a merchant link declared by the selected place, and only
// first-party gallery pages. A home page for a hotel group is not evidence
// that a picture depicts the selected branch or its individual facilities.
export function merchantSite(value){
  if(typeof value!=='string')return;
  try{
    const u=publicKnowledgeUrl(value);
    if(u.search||/login|account|admin|logout|auth|cart|bookings?|reservation/i.test(u.pathname))return;
    if(!/^(?:[\w-]+\.)+[a-z]{2,}$/i.test(u.hostname))return;
    return u;
  }catch{return}
}

function matchingPage(html,url,name){
  const words=name.normalize('NFKC').split(/[\s・]+/u).map(fold).filter(Boolean);
  const full=fold(name),brand=words[0],unit=words.at(-1);
  let title='',inTitle=false,anchor;
  const photos=[],links=new Set();
  const same=raw=>{
    if(!raw||raw.length>1500)return;
    try{
      const next=merchantSite(new URL(raw,url).href);
      if(next?.origin===url.origin)return next.href;
    }catch{return}
  };
  const parser=new Parser({
    onopentag(tag,a){
      if(tag==='title')inTitle=true;
      if(tag==='a')anchor={href:same(a.href),label:a.title||''};
      if(tag!=='img')return;
      const caption=a.alt||a.title||'';
      if(anchor)anchor.label+=caption;
      const image=same(a['data-src']||a.src);
      if(!image||decoration.test(image+' '+caption)||photos.length>=64||
        [a.width,a.height].some(s=>/^\d+$/.test(s)&&Number(s)<90))return;
      photos.push({image,caption:fold(caption)});
    },
    ontext(text){
      if(inTitle&&title.length<200)title+=text;
      if(anchor&&anchor.label.length<200)anchor.label+=text;
    },
    onclosetag(tag){
      if(tag==='title')inTitle=false;
      if(tag==='a'){
        if(anchor?.href&&anchor.href!==url.href&&sections.test(anchor.label)&&links.size<2)links.add(anchor.href);
        anchor=undefined;
      }
    },
  });
  parser.end(html);
  const page=fold(title);
  if(!brand||brand.length<2||blockedPage(title)||!page.includes(brand))return {photos:[],links:[]};
  const specific=words.length>1&&unit.length>=3&&/貸切湯|貸切風呂|家族湯|露天風呂|私人汤池/.test(unit);
  return {links:[...links],photos:photos.filter(p=>p.caption.includes(full)||
    specific&&p.caption.includes(unit)||page.includes(full)&&sections.test(p.caption)&&!/(別館|本館|分店|支店|支館)/.test(p.caption))
    .map(p=>({url:p.image,source:url.href,credit:'商家官网 · '+name}))};
}

export function createMerchantReader(options={}){
  const {load}=createShareReader(options);
  async function request(url,image,signal){
    const platform={pages:[url.hostname],images:[url.hostname],name:url.hostname};
    const answer=await load(url,platform,image,signal);
    if(answer.url.origin===url.origin)return answer.response;
  }
  return {
    async photos(site,name,signal){
      const home=merchantSite(site);
      if(!home||!name)return [];
      const page=async url=>{
        const data=await request(url,false,signal);
        return matchingPage(data?.text||'',url,name);
      };
      const first=await page(home);
      const extra=await Promise.all(first.links.map(link=>page(new URL(link)).catch(()=>({photos:[]}))));
      const distinct=new Map();
      for(const p of [first,...extra].flatMap(r=>r.photos))if(!distinct.has(p.url))distinct.set(p.url,{...p,merchant:true});
      return [...distinct.values()].slice(0,12);
    },
    async image(item,signal){
      const url=merchantSite(item.url),source=merchantSite(item.source);
      if(url&&source&&url.origin===source.origin)return (await request(url,true,signal))?.bytes;
    },
  };
}
