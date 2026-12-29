import {publicName} from './travel-locations.mjs';
import {publicMenuPage,publicVenuePage,selection} from './travel-catalog.mjs';
import {freshPlace} from './travel-query.mjs';

const key=s=>s.normalize('NFKC').toLowerCase().replace(/[\s·･・(),._–—-]/gu,'');
const publicLabel=s=>publicName(s)&&!/[\p{Cc}\p{Cf}=]|www\.|家庭住址|我家|公司地址|民宿地址|手机号|酒店房号|邮箱|密码|门禁|私人住址|联系人|护照|门牌号/iu.test(s.normalize('NFKC'));
const point=p=>Array.isArray(p)&&p.length===2&&p.every((v,i)=>Number.isFinite(v)&&Math.abs(v)<=(i?90:180));
const near=(a,b)=>{
  if(!point(a)||!point(b))return false;
  const r=Math.PI/180;
  const h=Math.sin((a[1]-b[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((a[0]-b[0])*r/2)**2;
  return 12742000*Math.asin(Math.sqrt(h))<=180;
};
export function stopLabels({question,area,anchor}){
  if(!publicLabel(question)||!publicLabel(area)||anchor!==undefined&&!point(anchor))return;
  const city=area.split('·').at(-1).trim();
  if(!publicLabel(city)||!/^[\p{L}\p{M} .-]+$/u.test(city))return;
  return [key(city),key(question)];
}

function menuFor(item,row,labels){
  const d=item.dining;
  if(!d||!['branch','shared','description'].includes(d.scope)||!publicLabel(d.branch)||
    !/^\d{4}-\d\d-\d\d$/.test(d.checked)||!Number.isFinite(Date.parse(d.checked))||
    Date.parse(d.checked)>Date.now()+86400000||key(row.name)!==labels[1]||
    !row.region.split('·').some(c=>key(c)===labels[0]))return;
  const site=publicVenuePage(row.source),menu=publicMenuPage(d.menu);
  if(!site||!menu||new URL(menu).origin!==new URL(site).origin)return;
  return {site,menu,name:row.name,branch:d.branch,city:labels[0],scope:d.scope,description:row.reason,checked:d.checked};
}

// Only the editorial database can set atlas=1. A city-and-name membership
// explicitly attests an alias. Ordinary results need a full literal match.
export function visitCard(items,request,approved){
  const labels=stopLabels(request);
  if(!labels||!Array.isArray(items))return;
  const matches=[];
  for(const item of items){
    if(item?.atlas!==1||!freshPlace(item)||typeof item.region!=='string'||approved&&item.key!==approved)continue;
    const [row]=selection([item],[{city:item.region.split('·')[0],key:item.key}],1);
    if(!row)continue;
    const exact=[row.name,row.local].some(n=>n&&key(n)===labels[1]);
    const regional=row.region.split('·').some(c=>key(c)===labels[0]);
    const food=/餐饮|餐厅|咖啡|美食/.test(row.kind);
    if(request.food&&!food||food&&(!exact||!regional))continue;
    if(!approved&&(!exact||!regional&&!request.anchor))continue;
    if(request.anchor&&(!food||row.point)&&!near(request.anchor,row.point))continue;
    if(food){
      const dining=approved&&menuFor(item,row,labels);
      if(dining)matches.push({dining,catalog:row.source});
      continue;
    }
    if(!row.point)continue;
    const intro={text:row.reason,source:row.source,credit:'地点库 · '+row.name};
    if(/^https:\/\/(?:zh|ja|en|th)\.wikipedia\.org\/wiki\//.test(row.source)){
      intro.credit+=' · 维基百科贡献者';
      intro.license='https://creativecommons.org/licenses/by-sa/4.0/';
      intro.adapted=true;
    }
    matches.push({intro,catalog:row.source,...row.photo&&{photo:row.photo}});
  }
  return matches.length===1?matches[0]:undefined;
}
