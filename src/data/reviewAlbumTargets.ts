import {itemCitations,reviewCitations} from './reviewCitations';
import type {StudioPlace,StudioResult} from './travelStudio';
import type {TripPlan} from './tripPlan';

// A district or a lunch slot cannot identify one building. Keep explicit
// user searches possible without offering these as photo batch targets.
export function albumVenue(p:StudioPlace){
  return !/(?:周边|周辺|附近|一带|一帯)(?:住宿|酒店|旅馆|旅館|餐厅|餐廳|商店|用餐|日归温泉|吃饭|午餐|晚餐|散步)?$|待定|未定|自选|^酒店$|^住宿$/.test(p.name.trim());
}

// Compare only two designations of the very same numbered terminal. This
// never matches a whole airport, railway station, exit or adjacent terminal.
export function numberedTerminal(text:string){
  const m=text.normalize('NFKC').replace(/\s/g,'').match(/^([\p{Script=Han}]{2,16}?)(?:国际)?机场第?([1-9一二三四五六七八九])航站楼$/u);
  if(m)return m[1]+'#'+(Number(m[2])||'一二三四五六七八九'.indexOf(m[2])+1);
}

// A corrected day in an older segmented plan can identify a public venue
// with sources but no place ID. Never send free text, private pins or the
// current title. The same approved event must still occupy this visit.
export function reviewAlbumTargets(plan:TripPlan,base:StudioResult){
  const extra=new Map<string,StudioPlace>();
  const repairs=reviewCitations(base);
  plan.days.forEach(({items},i)=>{
    for(const t of items){
      const j=t.journey,p=t.map?.from;
      if(!j?.original||j.mode!=='visit'||j.placeKey||j.turn!==base.requestId||j.original[0]!==i||
        t.confirmedBooking||t.timeLocked||t.routeDraft||t.routeAtlas||!p||p.personalPin||p.openSource||p.placeId||
        p.lat!=null||p.lon!=null||p.address||!j.to||p.label!==j.to||j.customTitle||j.customDetail)continue;
      const row=base.shape.days[i]?.events[j.original[1]];
      if(!row||row[2]!=='visit'||row[3]!==t.title||row[4]!==j.from||row[5]!==j.to||row[7])continue;
      const name=row[5];
      if(!/^[\p{L}ー・ ]{3,42}$/u.test(name)||
        /(?:酒店|旅馆|民宿|站|駅|站口|用餐|午餐|晚餐|候车|休息|住宿|住所|住处|附近|一带|周边|周辺)$|自宅|我的|私人|亲友|未定|待定/.test(name)||
        base.shape.places.some(r=>r[1]===name||r[6]===name))continue;
      const {citations}=itemCitations(t,i,base,repairs);
      if(!citations.some(r=>/^https:\/\/[^/]+\/[^/?#]+/i.test(r[2])))continue;
      const label=/^(?:JR *)?[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}ー・]{1,26}(?:站|駅)$/iu.test(row[4])?row[4]:'';
      const id='visit-'+t.id;
      const target:StudioPlace={key:id,name,local:name,region:label||base.shape.area,kind:'',summary:'',
        turn:base.requestId,at:base.at,sources:citations,point:p,profile:{id,address:'',intro:'',history:'',play:'',
          season:'',hours:'',fee:'',transport:'',booking:'',tips:'',sources:'',photos:[],links:[]}};
      if(albumVenue(target))extra.set(t.id,target);
    }
  });
  return extra;
}
