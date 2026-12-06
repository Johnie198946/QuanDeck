import { randomUUID } from 'node:crypto';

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
  const adults = query.adults ?? 1;
  const cabin = query.cabin ?? 1;
  if (!Number.isInteger(adults) || adults < 1 || adults > 9 || ![1, 2, 3, 4].includes(cabin)) throw new Error('请检查人数和舱等。');
  const params = new URLSearchParams({
    engine: 'google_flights', type: query.returnDate ? '1' : '2', departure_id: query.from,
    arrival_id: query.to, outbound_date: query.date, currency, hl: 'zh-cn', adults: String(adults), travel_class: String(cabin),
  });
  if (query.returnDate) params.set('return_date', query.returnDate);
  return params;
}

function searchResults(data) {
  const unique = new Map();
  for (const offer of [...list(data.best_flights), ...list(data.other_flights)]) {
    if (!money(offer?.price) || !money(offer.total_duration)) continue;
    const segments = list(offer.flights).map(segment => ({
      airline: segment?.airline || '',
      number: segment?.flight_number || '',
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
      id, airline: [...new Set(segments.map(s => s.airline))].filter(Boolean).join(' / '),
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
