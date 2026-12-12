import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const cabins = [['y','Economy'], ['s','Premium economy'], ['c','Business'], ['f','First']];
const airportCode = /^[A-Z]{3}$/;
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

function searchUrl(query = {}) {
  const {from, to, date, adults = 1, cabin = 1, currency = 'AED'} = query;
  if (query.nonstop !== true || query.returnDate || !airportCode.test(from) || !airportCode.test(to) || from === to ||
      !validDay(date) || !Number.isInteger(adults) || adults < 1 || adults > 9 || !Number.isInteger(cabin) ||
      !cabins[cabin-1] || !/^[A-Z]{3}$/.test(currency)) return;
  const url = new URL('https://www.trip.com/flights/showfarefirst');
  url.search = new URLSearchParams({dcity:from.toLowerCase(), acity:to.toLowerCase(), ddate:date, triptype:'ow',
    class:cabins[cabin-1][0], quantity:String(adults), nonstoponly:'on', locale:'en-US', curr:currency});
  return url.href;
}

// These three functions run in an isolated renderer world against visible public search results.
function readPage() {
  const body = document.body?.innerText || '';
  const challenge = !!document.querySelector('#verification-slider')?.getBoundingClientRect().width ||
    /verify (?:that )?you are (?:a )?human|verify you are not a robot|complete (?:the )?security verification/i.test(body);
  if (challenge) return {challenge:true};
  const cards = Array.from(document.querySelectorAll('[data-testid^="u-flight-card-"]'));
  const rows = cards.map(card => {
    const text = selector => card.querySelector(selector)?.innerText?.trim() || '';
    const times = Array.from(card.querySelectorAll('[data-testid^="flight-time-"]'));
    const [from,to] = times.map(el => (el.closest('[aria-label]')?.innerText || '').split('\n').find(line => /^[A-Z]{3}$/.test(line.trim()))?.trim());
    return {id:card.getAttribute('data-testid'), from, to, airline:text('[data-testid=flights-name]'),
      times:times.map(node => node.getAttribute('data-testid').slice('flight-time-'.length)),
      visibleTimes:times.map(node => node.innerText.trim()), duration:text('[data-testid=flightInfoDuration]'),
      stop:text('[data-testid=stopInfoText]'), price:text('[data-testid^=flight_price_]'),
      label:card.querySelector('.flight-info[aria-label]')?.getAttribute('aria-label') || ''};
  });
  const total = body.match(/(?:^|\n)(\d+) flights? found(?:$|\n)/im);
  if (total && rows.length && rows.length < Number(total[1])) cards.at(-1).scrollIntoView({block:'end'});
  return {total:total ? Number(total[1]) : undefined, rows, party:body.match(/(?:^|\n)(\d+ adults?\s*·\s*[^\n]+)(?:$|\n)/im)?.[1],
    completed:/last updated:/i.test(body), nonstop:/displaying nonstop flights only/i.test(body)};
}

function durationPosition(row) {
  if (document.querySelector('#verification-slider')?.getBoundingClientRect().width) return;
  const card = [...document.querySelectorAll('[data-testid^="u-flight-card-"]')].find(el => el.getAttribute('data-testid') === row.id);
  if (card?.querySelector('[data-testid^=flight-time-]')?.getAttribute('data-testid') !== 'flight-time-' + row.times[0]) return;
  const duration = card.querySelector('[data-testid=flightInfoDuration]');
  if (!duration) return;
  duration.scrollIntoView({block:'center',behavior:'instant'});
  const box = duration.getBoundingClientRect();
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  if (box.width && duration.contains(document.elementFromPoint(x,y))) return {x,y};
}

function readFlightNumber(row) {
  for (const detail of document.querySelectorAll('.stop-modal-info')) {
    if (!detail.getBoundingClientRect().width) continue;
    const text = detail.innerText;
    if (![row.from,row.to,...row.visibleTimes].every(part => text.includes(part))) continue;
    const label = detail.querySelector('.airline-info__name')?.innerText.trim();
    const match = label?.match(/(?:^|\s)([A-Z0-9]{2})\s?(\d{1,4}[A-Z]?)$/);
    if (match) return match[1] + match[2];
  }
}

export function cardFromPublicDirectFares(query, page) {
  const url = searchUrl(query);
  if (!url || page?.challenge || !page?.completed || !page.nonstop || !page.total || page.rows?.length !== page.total ||
      page.party?.trim().toLowerCase() !== ((query.adults || 1) + ((query.adults || 1) === 1 ? ' adult · ' : ' adults · ') + cabins[(query.cabin || 1)-1][1]).toLowerCase()) return;
  const offers = new Map();
  for (const row of page.rows) {
    const [departure,arrival] = row.times || [];
    const stamp = /^\d{4}-\d\d-\d\d (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
    const fare = /^(?<currency>[A-Z]{3})\s*(?<amount>\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)$/.exec(row.price);
    if (row.from !== query.from || row.to !== query.to || row.stop !== 'Nonstop' || !row.airline ||
        !stamp.test(departure) || departure.slice(0,10) !== query.date || !stamp.test(arrival) || !validDay(arrival.slice(0,10)) ||
        !fare || fare.groups.currency !== (query.currency || 'AED') || !row.label.includes('at ' + departure) ||
        !row.label.includes('at ' + arrival) || !row.label.split('\n').includes('One-way price: ' + row.price)) continue;
    const price = Number(fare.groups.amount.replaceAll(',',''));
    if (!Number.isFinite(price) || price <= 0) continue;
    const duration = /^(?:(\d+)h\s*)?(?:(\d+)m)?$/.exec(row.duration);
    const minutes = duration ? Number(duration[1] || 0)*60 + Number(duration[2] || 0) : 0;
    const key = [row.airline, row.flightNumber || '', departure, arrival].join('|');
    if (offers.has(key) && offers.get(key).price <= price) continue;
    offers.set(key,{airline:row.airline, flightNumber:row.flightNumber, departure:departure.slice(0,16), arrival:arrival.slice(0,16),
      arrivalDayOffset:(Date.parse(arrival.slice(0,10))-Date.parse(query.date))/86400000, stops:0,
      durationMinutes:minutes || undefined, price, currency:fare.groups.currency, priceBasis:(query.adults || 1) === 1 ? 'Trip.com 单程每人报价' : 'Trip.com 单程展示价', sourceUrl:url});
  }
  if (offers.size && offers.size <= 100) return {kind:'flights',from:query.from,to:query.to,date:query.date,adults:query.adults || 1,cabin:query.cabin || 1,
    directOnly:true,sourceUrl:url,offers:[...offers.values()].sort((left,right) => left.departure.localeCompare(right.departure))};
}

export async function lookupPublicDirectFares(query, {BrowserWindow, session}) {
  const url = searchUrl(query);
  if (!url) return;
  const browser = session.fromPartition('flight-offers-' + randomUUID(), {cache:false});
  browser.setPermissionRequestHandler((_contents,_permission,respond) => respond(false));
  browser.setPermissionCheckHandler(() => false);
  browser.on('will-download',event => event.preventDefault());
  browser.webRequest.onBeforeRequest((req,respond) => {
    let allowed = false;
    try {
      const u = new URL(req.url);
      const hosts = req.resourceType === 'mainFrame' ? ['trip.com'] : ['trip.com','tripcdn.com','ctrip.com','c-ctrip.com'];
      allowed = u.protocol === 'https:' && !u.port && !u.username && !u.password && hosts.some(h => u.hostname === h || u.hostname.endsWith('.'+h));
    } catch { /* malformed URL */ }
    respond({cancel:!allowed});
  });
  const win = new BrowserWindow({show:false,width:1440,height:1080,
    webPreferences:{session:browser,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  const evaluate = (fn, value) => win.webContents.executeJavaScriptInIsolatedWorld(1001,[{code:'(' + fn.toString() + ')(' + (value ? JSON.stringify(value) : '') + ')'}]);
  const deadline = Date.now() + 45000;
  let timer;
  try {
    const read = async () => {
      let failed = false, previous = '', stableSince = 0;
      void win.loadURL(url).catch(() => {failed = true;});
      while (!failed && !win.isDestroyed()) {
        const page = await evaluate(readPage).catch(() => undefined);
        if (page?.challenge || page?.total === 0) return;
        if (page?.completed && page.rows.length && page.rows.length === page.total) {
          const signature = JSON.stringify(page.rows);
          if (signature !== previous) {previous = signature;stableSince = Date.now();}
          else if (Date.now() - stableSince >= 2000) {
            for (const row of page.rows) {
              if (win.isDestroyed()) return;
              // Preserve the full result set even when a long list outlasts the optional detail lookup.
              if (Date.now() > deadline - 1800) break;
              const point = await evaluate(durationPosition,row);
              if (!point) continue;
              win.webContents.sendInputEvent({type:'mouseMove',...point});
              for (let attempt=0; attempt<5 && !row.flightNumber; attempt++) {
                await delay(125);
                if (win.isDestroyed()) return;
                row.flightNumber = await evaluate(readFlightNumber,row);
              }
              // A subsequent row can scroll its trigger under the same physical pointer.
              win.webContents.sendInputEvent({type:'mouseMove',x:0,y:0});
            }
            const final = await evaluate(readPage);
            if (final?.challenge) return;
            if (JSON.stringify(final?.rows) === signature) return cardFromPublicDirectFares(query,page);
            previous = '';
          }
        }
        await delay(350);
      }
    };
    return await Promise.race([read(),new Promise(resolve => {timer=setTimeout(resolve,45000);})]);
  } catch {return undefined;}
  finally {
    clearTimeout(timer);
    if (!win.isDestroyed()) win.destroy();
    await browser.clearStorageData().catch(() => {});
  }
}
