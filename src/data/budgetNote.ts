import type {JourneyDetail} from './travelStudio';

type PersonalFare=NonNullable<JourneyDetail['personalFare']>;
const kinds={个人购物:'shopping',购物费:'shopping',购物:'shopping',餐费:'meal',餐饮费:'meal',饭费:'meal',午餐费:'meal',晚餐费:'meal',早餐费:'meal',住宿费:'stay',房费:'stay',门票:'ticket',门票费:'ticket',体验费:'ticket',车费:'ride',交通费:'ride',票价:'ride'} as const;
const units={日元:'JPY',日圆:'JPY',円:'JPY',人民币:'CNY',港币:'HKD',港元:'HKD',美元:'USD',欧元:'EUR',英镑:'GBP'} as const;
const amount=String.raw`(?:[1-9]\d{0,2}(?:,\d{3})+|\d+)(?:\.\d{1,2})?`;
const phrase=new RegExp('^('+Object.keys(kinds).join('|')+') *(?:预留|预算|预估) *[：:]? *([A-Z]{3} *)?('+amount+') *(?:('+Object.keys(units).join('|')+'|[A-Z]{3}))?$','u');

// Match one self-authored budget clause. A price in a quote, range, tariff,
// conversion, room package or a comparison is never an editable budget.
export function budgetNote(text:string,previous:PersonalFare|undefined,next:PersonalFare){
  if(!previous||previous.unit!==next.unit||previous.currency!==next.currency||
    previous.category!==next.category||!/^[A-Z]{3}$/.test(next.currency)||
    !(next.amount>=0&&next.amount<=1e9)||/[“”「」『』"《》]/.test(text))return;
  const clauses=[...text.matchAll(/[^，。；;！？!?\n]+/gu)].filter(m=>/预算|预留|预估/.test(m[0]));
  if(clauses.length!==1)return;
  const section=clauses[0],raw=section[0].trim(),match=raw.match(phrase);
  if(!match)return;
  const [,label,code,number,unit]=match;
  if(kinds[label as keyof typeof kinds] !== (next.category||'ride')||!!code===!!unit)return;
  const currency=code?.trim()||units[unit as keyof typeof units]||unit;
  const old=Number(number.replace(/,/g,''));
  if(currency!==next.currency||old===next.amount||old>1e9)return;
  const start=section.index!+section[0].indexOf(raw)+raw.indexOf(number);
  const price=next.amount.toLocaleString('en-US',{useGrouping:number.includes(','),maximumFractionDigits:9});
  if(Number(price.replace(/,/g,''))!==next.amount)return;
  return {text:text.slice(0,start)+price+text.slice(start+number.length),label,number,price,
    linked:old===previous.amount};
}
