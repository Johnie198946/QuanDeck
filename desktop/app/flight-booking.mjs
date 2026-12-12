import { randomUUID } from 'node:crypto';
import { isAnalysisReceipt, questionRequest } from './assistant-protocol.mjs';
import { publicKnowledgeUrl } from './knowledge-source.mjs';

const currency = 'CNY';
const airport = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
const date = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};
const stamp = value => typeof value === 'string' && date(value.slice(0,10)) && /^\d{4}-\d{2}-\d{2}[ T](?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const token = value => typeof value === 'string' && value.length > 0 && value.length <= 20000 ? value : '';
const money = value => Number.isFinite(value) && value >= 0;
const list = value => Array.isArray(value) ? value : [];

function flightParams(query) {
  if (!airport(query?.from) || !airport(query.to) || query.from === query.to || !date(query.date) ||
      (query.returnDate && (!date(query.returnDate) || query.returnDate < query.date))) {
    throw new Error('请检查出发机场、到达机场和日期。');
  }
  if (query.nonstop !== undefined && typeof query.nonstop !== 'boolean') throw Error('请检查经停条件。');
  const adults = query.adults ?? 1;
  const cabin = query.cabin ?? 1;
  if (!Number.isInteger(adults) || adults < 1 || adults > 9 || ![1, 2, 3, 4].includes(cabin)) throw new Error('请检查人数和舱等。');
  const params = new URLSearchParams({
    engine: 'google_flights', type: query.returnDate ? '1' : '2', departure_id: query.from,
    arrival_id: query.to, outbound_date: query.date, currency, hl: 'zh-cn', adults: String(adults), travel_class: String(cabin),
  });
  if (query.nonstop) params.set('stops', '1');
  if (query.returnDate) params.set('return_date', query.returnDate);
  return params;
}

function publicSource(link) {
  if (!link) return;
  try { return publicKnowledgeUrl(link, {agentReference:true}).href; } catch { return; }
}

function matchingCard(card, query) {
  return card?.kind === 'flights' && card.from?.toUpperCase() === query.from && card.to?.toUpperCase() === query.to &&
    card.date === query.date && card.returnDate === query.returnDate && card.adults === query.adults && card.cabin === query.cabin;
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
    const preferNew = offer.price !== undefined && (prior.price === undefined ||
      offer.currency === prior.currency && offer.price < prior.price);
    const [chosen, other] = preferNew ? [offer,prior] : [prior,offer];
    const updated = {...chosen};
    if (!updated.flightNumber && other.flightNumber) updated.flightNumber = other.flightNumber;
    const alternatives = [...(prior.otherQuotes || [])];
    if (other.sourceUrl && other.sourceUrl !== chosen.sourceUrl && other.price !== undefined) {
      alternatives.push({price:other.price,currency:other.currency,sourceUrl:other.sourceUrl,priceBasis:other.priceBasis});
    }
    const distinct = new Map(alternatives.filter(q=>q.sourceUrl!==chosen.sourceUrl).map(q=>[q.sourceUrl,q]));
    if (distinct.size) updated.otherQuotes = [...distinct.values()];
    offers[index] = updated;
  }
  return offers;
}

export function createDirectFareLookup(readers) {
  const pending = new Map();
  return async function lookup(query) {
    if (!query?.nonstop || query.returnDate) return;
    flightParams(query);
    const criteria = {from:query.from,to:query.to,date:query.date,adults:query.adults??1,cabin:query.cabin??1,nonstop:true};
    const key = JSON.stringify(criteria);
    if (pending.has(key)) return pending.get(key);
    const run = async () => {
      const pages = await Promise.allSettled(readers.map(read=>read(criteria)));
      const offers = [];
      for (const result of pages) {
        if (result.status !== 'fulfilled' || !matchingCard(result.value,criteria)) continue;
        for (const offer of result.value.offers) {
          const sourceUrl = publicSource(offer.sourceUrl || result.value.sourceUrl);
          if (offer.airline && offer.departure && offer.arrival && offer.stops === 0 && !offer.via && offer.price > 0 &&
              Number.isFinite(offer.price) && /^[A-Z]{3}$/.test(offer.currency) && sourceUrl) offers.push({...offer,sourceUrl});
        }
      }
      if (!offers.length) return;
      const rows = mergeOffers(offers).sort((a,b)=>(clock(a.departure)||'').localeCompare(clock(b.departure)||''));
      return {kind:'flights',from:criteria.from,to:criteria.to,date:criteria.date,adults:criteria.adults,
        cabin:criteria.cabin,directOnly:true,checkedAt:new Date().toISOString(),offers:rows};
    };
    const promise = run().finally(()=>pending.delete(key));
    pending.set(key,promise);
    return promise;
  };
}

// Resolve an explicit direct-flight card before it is stored with a new note reply.
export async function priceNoteFlights(cards, lookup) {
  if (!cards?.some(card=>card.kind==='flights' && card.directOnly)) return cards;
  const priced = [];
  for (const card of cards) {
    let fresh;
    if (card.kind==='flights' && card.directOnly && !card.returnDate && airport(card.from) && airport(card.to) &&
        date(card.date) && card.date >= new Date(Date.now()-86400000).toISOString().slice(0,10)) {
      try { fresh = await lookup({from:card.from,to:card.to,date:card.date,adults:card.adults??1,cabin:card.cabin??1,nonstop:true}); }
      catch { /* Keep the original receipt if the public source is unavailable. */ }
    }
    priced.push(fresh || card);
  }
  return priced;
}

/** Query public flight sources in a fresh, read-only Agent session. No notebook or booking credentials are sent. */
export async function lookupFlightReferences(query, {connection, assist, flightSearchLinks, noteTravelCardInstructions, readAgentTravelReply, directFares}) {
  flightParams(query);
  const dated = directFares && await directFares(query);
  if (dated) return {card:dated};
  if (!connection || !['codex','claude'].includes(connection.tool)) {
    return {message:'当前没有可联网查航班的 Agent，可用下方比价入口查询。'};
  }
  const criteria = {
    from:query.from, to:query.to, date:query.date, returnDate:query.returnDate || undefined,
    adults:query.adults ?? 1, cabin:query.cabin ?? 1, nonstop:query.nonstop === true,
  };
  const links = Object.values(flightSearchLinks(criteria));
  const prompt = [
    '用可用的网页工具核对以下航班查询，优先看航空公司、Google Flights 或比价平台。只读查询。',
    '本轮只返回与机场、日期、去返程、人数、舱等和经停要求相符的候选。航班卡使用三字机场码，并填写本轮已核对的日期、人数及舱等。每个候选给实际可核对的公开来源，和可核对的航班号或起飞时间。来源只确认时刻时省略价格。价格须适用于本次条件并标出口径。网页打不开或无可核对航班时说明原因，省略候选。',
    '逐班列出当天能核到的全部航班；查询直飞时交叉核对取消、停飞和有经停但沿用同一班号的航班。对机票先打开指定日期的比价结果，核对每一行的起降时间和单程报价，勿用航线最低价或静态班表冒充在售机票。',
    JSON.stringify(criteria), ...links, noteTravelCardInstructions('查机票', new Date().toISOString()),
  ].join('\n');
  const request = questionRequest({kind:'flight-lookup', requestId:randomUUID(), projectId:'flight-search',
    connection, prompt, noteLinks:links});
  const receipt = await assist(request);
  if (!isAnalysisReceipt(receipt, request) || typeof receipt.output?.answer !== 'string') {
    throw Error('未收到本次航班查询的有效回执，请重试。');
  }
  const unavailable = {message:'Agent 暂未查到可核对的航班。可以重试，或到下方比价网站查询。'};
  if (!receipt.webLookupCompleted) return unavailable;
  const {travelCards} = readAgentTravelReply(receipt.output.answer);
  const offers = [];
  for (const card of travelCards ?? []) {
    if (!matchingCard(card,criteria)) continue;
    for (const offer of card.offers) {
      const sourceUrl = publicSource(offer.sourceUrl || card.sourceUrl);
      if (!sourceUrl || (!offer.departure && !offer.flightNumber) || (criteria.nonstop && (offer.stops !== 0 || offer.via))) continue;
      // A timetable alone does not establish that a seat is offered for this one-way search.
      if (criteria.nonstop && !criteria.returnDate && !(offer.price > 0 && offer.currency)) continue;
      offers.push({...offer,sourceUrl});
    }
  }
  if (offers.length) return {card:{kind:'flights', from:criteria.from,to:criteria.to,date:criteria.date,returnDate:criteria.returnDate,
    adults:criteria.adults,cabin:criteria.cabin,directOnly:criteria.nonstop,checkedAt:new Date().toISOString(),offers:mergeOffers(offers)}};

  return unavailable;
}

function searchResults(data) {
  const unique = new Map();
  const best = new Set(list(data.best_flights));
  for (const offer of [...best, ...list(data.other_flights)]) {
    if (!money(offer?.price) || !money(offer.total_duration)) continue;
    const segments = list(offer.flights).map(segment => ({
      airline: segment?.airline || '',
      number: segment?.flight_number || '',
      airlineLogo: typeof segment?.airline_logo === 'string' ? segment.airline_logo : undefined,
      from: segment?.departure_airport?.id,
      to: segment?.arrival_airport?.id,
      departure: segment?.departure_airport?.time,
      arrival: segment?.arrival_airport?.time,
    }));
    if (!segments.length || segments.some(leg => !airport(leg.from) || !airport(leg.to) || !stamp(leg.departure) || !stamp(leg.arrival))) continue;
    const first = segments[0], last = segments.at(-1);
    const id = segments.map(s => [s.number, s.from, s.departure, s.to, s.arrival].join(':')).join('/');
    if (unique.has(id) && unique.get(id).price <= offer.price) continue;
    unique.set(id, {
      id, recommended: best.has(offer), airlineLogo: typeof offer.airline_logo === 'string' ? offer.airline_logo : undefined, airline: [...new Set(segments.map(s => s.airline))].filter(Boolean).join(' / '),
      number: segments.map(s => s.number).filter(Boolean).join(' / '),
      departure: first.departure, arrival: last.arrival, minutes: offer.total_duration,
      stops: segments.length - 1, segments, price: offer.price, currency,
      departureToken: token(offer.departure_token), bookingToken: token(offer.booking_token),
    });
  }
  return [...unique.values()];
}

function bookingRequest(value) {
  try {
    const url = new URL(value?.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    if (/^(?:www\.)?google\./i.test(url.hostname) && /^\/travel\/flights(?:\/|$)/.test(url.pathname)) return;
    if (/(?:^|\.)kayak\.[a-z.]+$/i.test(url.hostname) && /^\/flights(?:\/|$)/.test(url.pathname)) return;
    if (!value.post_data) return { url: url.href };
    // The documented Google Flights handoff uses this endpoint to POST the chosen itinerary.
    if (url.hostname === 'www.google.com' && url.pathname === '/travel/clk/f' &&
        typeof value.post_data === 'string' && value.post_data.length <= 200000 &&
        new URLSearchParams(value.post_data).has('u')) return { url: url.href, post: value.post_data };
  } catch {}
}

export function createFlightBooking({ getKey, fetcher = fetch, open }) {
  const handoffs = new Map();
  async function request(params) {
    const key = await getKey();
    if (!key) throw new Error('此 Mac 尚未配置实时票价服务。可以打开 Google Flights 查询，或体验示例。');
    params.set('api_key', key);
    try {
      const response = await fetcher('https://serpapi.com/search.json?' + params, { signal: AbortSignal.timeout(35000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.error && !/^no flights/i.test(data.error)) throw new Error();
      return data;
    } catch { throw new Error('票价服务暂时不可用，请稍后重试，或在 Google Flights 查询。'); }
  }
  return {
    async search(query) {
      const params = flightParams(query);
      const departure = token(query.departureToken);
      if (departure && query.returnDate) params.set('departure_token', departure);
      return searchResults(await request(params));
    },
    async fares(query) {
      const params = flightParams(query);
      const booking = token(query.bookingToken);
      if (!booking) return [];
      params.set('booking_token', booking);
      params.set('no_cache', 'true');
      const data = await request(params);
      return list(data.booking_options).flatMap(row => {
        const fare = row?.together;
        if (typeof fare?.book_with !== 'string' || !money(fare.price)) return [];
        const id = randomUUID();
        const handoff = bookingRequest(fare.booking_request);
        if (handoff) {
          if (handoffs.size >= 100) handoffs.delete(handoffs.keys().next().value);
          handoffs.set(id, { ...handoff, until: Date.now() + 15 * 60_000 });
        }
        return [{ id, provider: fare.book_with, name: fare.fare_name || fare.fare_class || '', price: fare.price, currency,
          billingCurrencies: list(fare.local_prices).map(row => row?.currency).filter(value => typeof value === 'string' && /^[A-Z]{3}$/.test(value)),
          baggage: list(fare.baggage_prices ?? data.baggage_prices?.together).filter(value => typeof value === 'string'),
          phone: typeof fare.booking_phone === 'string' ? fare.booking_phone : undefined, canBook: !!handoff }];
      });
    },
    async proceed(id) {
      const handoff = handoffs.get(id);
      if (!handoff || Date.now() > handoff.until) throw new Error('预订入口已失效，请刷新票价后重试。');
      await open(handoff);
    },
  };
}
