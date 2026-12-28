import { randomUUID } from 'node:crypto';
import { isAnalysisReceipt, questionRequest } from './assistant-protocol.mjs';
import { publicKnowledgeUrl } from './knowledge-source.mjs';
import {egoFlights} from './ego-flights.mjs';
import {mayUseFlightBrowser,tripOnlyGuide} from './trip-mcp.mjs';

const cabins = ['经济舱', '高端经济舱', '商务舱', '头等舱'];
const airport = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
const date = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};
export function flightParams(query) {
  if (!airport(query?.from) || !airport(query.to) || query.from === query.to || !date(query.date) ||
      (query.returnDate && (!date(query.returnDate) || query.returnDate < query.date))) {
    throw new Error('请检查出发机场、到达机场和日期。');
  }
  if (query.nonstop !== undefined && typeof query.nonstop !== 'boolean') throw Error('请检查经停条件。');
  const adults = query.adults ?? 1;
  const cabin = query.cabin ?? 1;
  if (!Number.isInteger(adults) || adults < 1 || adults > 9 || ![1, 2, 3, 4].includes(cabin)) throw new Error('请检查人数和舱等。');
  return {
    from:query.from, to:query.to, date:query.date, returnDate:query.returnDate || undefined,
    adults, cabin, nonstop:query.nonstop === true,
  };
}

function publicSource(link) {
  if (!link) return;
  try { return publicKnowledgeUrl(link, {agentReference:true}).href; } catch { return; }
}

// Only a price displayed by a source for this candidate may be kept here.
// Keep it separate from every selectable price and its comparison terms.
export function displayedFare(value) {
  const {price,currency,priceBasis,sourceUrl}=value||{};
  const url=publicSource(sourceUrl);
  if(!url||!Number.isFinite(price)||price<=0||price>999999999||typeof currency!=='string'||
    !/^[A-Z]{3}$/.test(currency)||currency==='XXX'||currency==='TBD'||
    priceBasis!=null&&(typeof priceBasis!=='string'||priceBasis.length>60)||
    /差价|差額|差额|补差|補差|优惠|折扣|节省|另加|加价|日历|日曆|航线起价|全站|参考区间|discount|surcharge|calendar|save\b/i.test(priceBasis||''))return;
  return {price,currency,priceBasis:priceBasis||'网页展示价',sourceUrl:url};
}

function matchingCard(card, query) {
  // Agent replies may include the airport name alongside its code, e.g. 香港 (HKG).
  const matchesAirport = (value, expected) => !value || value.toUpperCase().match(/\b[A-Z]{3}\b/g)?.includes(expected);
  return matchesAirport(card.from,query.from) && matchesAirport(card.to,query.to) &&
    (!card.date || card.date === query.date) &&
    (!card.returnDate || card.returnDate === query.returnDate) &&
    (!card.adults || card.adults === query.adults) &&
    (!card.cabin || card.cabin === query.cabin);
}

function matchesBound(segments, from, to, date, nonstop) {
  return !segments || (segments[0].from === from && segments.at(-1).to === to &&
    segments[0].departure.slice(0, 10) === date && (!nonstop || segments.length === 1));
}

function flightOption(offer, card, query) {
  if (!offer.flightNumber && !offer.departure) return;
  if (query.nonstop && (offer.stops !== 0 || offer.via)) return;
  if (/^\d{4}-/.test(offer.departure) && offer.departure.slice(0, 10) !== query.date) return;
  if (!matchesBound(offer.segments, query.from, query.to, query.date, query.nonstop) ||
      !matchesBound(offer.returnSegments, query.to, query.from, query.returnDate, query.nonstop)) return;

  const row = {...offer};
  row.sourceUrl = publicSource(offer.sourceUrl) || publicSource(card.sourceUrl);
  if (row.referenceFare) {
    const ref=displayedFare(row.referenceFare);
    if (offer.price>0 || !ref) delete row.referenceFare;
    else {
      row.referenceFare=ref;
      row.sourceUrl ||= ref.sourceUrl;
    }
  }
  if (!row.sourceUrl || !(offer.price > 0)) {
    delete row.price;
    delete row.currency;
    delete row.priceBasis;
    delete row.additionalPrice;
  }
  if (offer.otherQuotes) {
    row.otherQuotes = offer.otherQuotes.flatMap(quote => {
      const sourceUrl = publicSource(quote.sourceUrl);
      return sourceUrl ? [{...quote, sourceUrl}] : [];
    });
  }
  return row;
}

const clock = s => s?.match(/(?:^|[ T])(\d{1,2}:\d{2})/)?.[1]?.padStart(5,'0');

function sameFlight(a, b) {
  const normalize = s => (s || '').replace(/\s+/g,'').toUpperCase();
  const signature=legs=>JSON.stringify((legs||[]).map(s=>[s.from,s.to,s.number,s.departure,s.arrival]));
  if(signature(a.returnSegments)!==signature(b.returnSegments) || ((a.segments?.length>1 || b.segments?.length>1) && signature(a.segments)!==signature(b.segments)))return false;
  const sameTimes = clock(a.departure) === clock(b.departure) && clock(a.arrival) === clock(b.arrival);
  if (a.flightNumber && b.flightNumber) return normalize(a.flightNumber) === normalize(b.flightNumber) && sameTimes;
  return !!a.departure && !!a.arrival && normalize(a.airline) === normalize(b.airline) && sameTimes;
}

// Only combine prices attached to the same flight in a dated, same-cabin result.
function mergeOffers(rows) {
  const offers = [];
  for (const offer of rows) {
    const index = offers.findIndex(row => sameFlight(row,offer));
    if (index < 0) { offers.push(offer); continue; }
    const prior = offers[index];
    const preferNew = offer.price !== undefined ? prior.price === undefined ||
      offer.currency === prior.currency && offer.price < prior.price :
      prior.price === undefined && !prior.referenceFare && !!offer.referenceFare;
    const [chosen, other] = preferNew ? [offer,prior] : [prior,offer];
    const updated = {...chosen};
    if (!updated.flightNumber && other.flightNumber) updated.flightNumber = other.flightNumber;
    const alternatives = [...(prior.otherQuotes || []), ...(offer.otherQuotes || [])];
    if (other.sourceUrl && other.sourceUrl !== chosen.sourceUrl && other.price !== undefined) {
      alternatives.push({price:other.price,currency:other.currency,sourceUrl:other.sourceUrl,priceBasis:other.priceBasis});
    }
    const distinct = new Map(alternatives.filter(q=>q.sourceUrl!==chosen.sourceUrl).map(q=>[q.sourceUrl,q]));
    if (distinct.size) updated.otherQuotes = [...distinct.values()];
    offers[index] = updated;
  }
  return offers;
}

export async function lookupFlightReferences(query, {connection, tripStatus, assist, flightCardSchema, readAgentFlightReply,
  findBrowser,signal,progress,lookup=egoFlights}) {
  const criteria = flightParams(query);
  async function browserSearch(binary) {
    const current=cards=>cards.find(c=>c.from===criteria.from&&c.to===criteria.to&&c.date===criteria.date&&
      c.returnDate===criteria.returnDate&&c.adults===criteria.adults&&c.cabin===criteria.cabin&&
      (!criteria.nonstop||c.offers.every(o=>o.stops===0&&!o.via&&!(o.returnSegments?.length>1))));
    const {cards,message,url}=await lookup({...criteria,from:[criteria.from],to:[criteria.to]},{binary,signal,
      progress:cards=>{const card=current(cards);if(card&&!signal?.aborted)progress?.(card)}});
    const card=current(cards);
    if(card)return {card,message};
    return {message:message+' [查看查询条件]('+url+')'};
  }
  const tripOnly=query.sourceOnly==='trip-mcp';
  const browserOnly=query.sourceOnly==='browser';
  const preferAgent=tripOnly || (!browserOnly && connection?.connectionId && tripStatus==='ready');
  if(!preferAgent){
    const binary=await findBrowser?.();
    if(binary)return browserSearch(binary);
    if(browserOnly)throw Error('本次仅使用网页查询，请先启动 Ego Lite。');
  }
  if (!connection) throw new Error('请在设置中连接用于查询航班的 Agent。');

  const {from, to, date, returnDate, adults, cabin, nonstop} = criteria;
  const itinerary = returnDate ? '往返，' + returnDate + ' 从 ' + to + ' 返回 ' + from : '单程';
  const prompt = [
    '请查询 ' + date + ' 从 ' + from + ' 到 ' + to + ' 的航班，' + itinerary + '，' +
      adults + ' 位成人，' + cabins[cabin - 1] + (nonstop ? '，仅直飞。' : '，经停不限。'),
    '直接回答查询结果和可以核对的来源。无法核对时说明原因，班次、余票和价格分别说明核实情况。界面会先展示卡片，再展示正文。正文无需重复制表或指示卡片位置。',
    '尽量列出 3–6 个不同去程，覆盖不同航司和时段。往返总价仅限同一方案，未核实总价时保留对应班次的参考价。只有一班时说明覆盖范围，不补造其他班次。',
    '有航班候选时在正文末尾附一个 quandeck-travel Markdown 围栏，JSON 结构为 {"version":1,"cards":[...]}。卡片按本次机场代码、日期、人数和舱等填写。',
    flightCardSchema(tripOnly),
    ...(tripOnly?[tripOnlyGuide]:[]),
  ].join('\n');
  const request = questionRequest({kind:'flight-lookup', requestId:randomUUID(), projectId:'flight-search', connection, prompt, agentRelay:true});
  const receipt = await assist(request);
  if (!isAnalysisReceipt(receipt, request, 'new-agent-session') || typeof receipt.output?.answer !== 'string' || !receipt.output.answer.trim()) {
    throw Error('未收到本次航班查询的有效回执，请重试。');
  }

  // A valid answer can be prose, a timetable without a fare, or a set of priced options.
  const {reply,flights} = readAgentFlightReply(receipt.output.answer,tripOnly);
  const result=matchingFlights(flights,criteria);
  if(preferAgent&&!tripOnly&&!result.card&&mayUseFlightBrowser(reply)){
    signal?.throwIfAborted();
    const binary=await findBrowser?.();
    if(binary){
      const fallback=await browserSearch(binary);
      return {...fallback,message:reply+'\n'+fallback.message};
    }
  }
  return {message:reply,...result};
}

export function matchingFlights(cards,criteria) {
  const {from,to,date,returnDate,adults,cabin,nonstop}=criteria;
  const offers = [];
  const references = [];
  const checkedTimes = new Set();
  for (const card of cards) {
    if (!matchingCard(card, criteria)) continue;
    for(const ref of card.references||[]){
      const sourceUrl=publicSource(ref.sourceUrl||card.sourceUrl);
      if(sourceUrl&&ref.route&&ref.fare)references.push({...ref,sourceUrl});
    }
    for (const offer of card.offers) {
      const row = flightOption(offer, card, criteria);
      if (!row) continue;
      checkedTimes.add(card.checkedAt);
      offers.push(row);
    }
  }
  if (!offers.length&&!references.length) return {};
  const checkedAt = checkedTimes.size === 1 ? [...checkedTimes][0] : undefined;
  return {card:{kind:'flights', from, to, date, returnDate, adults, cabin, directOnly:nonstop, checkedAt,
    offers:mergeOffers(offers),...references.length&&{references}}};
}
