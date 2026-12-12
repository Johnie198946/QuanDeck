import { randomUUID } from 'node:crypto';

const shortDate = new Intl.DateTimeFormat('en-US', {weekday:'long', month:'long', day:'numeric', timeZone:'UTC'});
const searchDate = new Intl.DateTimeFormat('en-US', {month:'long', day:'numeric', timeZone:'UTC'});

function googleQueryUrl(query) {
  if (!query?.nonstop || query.returnDate || (query.cabin ?? 1) !== 1 || (query.adults ?? 1) !== 1) return;
  if (![query.from, query.to].every(port => typeof port === 'string' && /^[A-Z]{3}$/.test(port)) || query.from === query.to) return;
  if (typeof query.date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(query.date)) return;
  const date = new Date(query.date + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0,10) !== query.date) return;
  const url = new URL('https://www.google.com/travel/flights');
  url.search = new URLSearchParams({
    q:`Nonstop one-way flights from ${query.from} to ${query.to} on ${searchDate.format(date)} ${date.getUTCFullYear()}`,
    curr:'AED', hl:'en',
  }).toString();
  return url.href;
}

// Runs in an isolated, unsigned-in page. Read only rows the search UI actually shows.
async function readFlightPage() {
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  let rows = [];
  for (let attempt = 0; attempt < 32; attempt++) {
    const body = document.body?.innerText || '';
    if (/unusual traffic|not a robot|verify you are human|no flights found/i.test(body)) return;
    rows = [...document.querySelectorAll('li')].filter(row =>
      row.getBoundingClientRect().height > 0 && row.querySelector('[aria-label*="Select flight"]'));
    const showMore = [...document.querySelectorAll('button')].find(button =>
      /^\s*(?:view |show )?(?:\d+ )?more flights?\s*$/i.test(button.innerText) && button.getBoundingClientRect().height > 0);
    if (showMore && attempt < 5) showMore.click();
    else if (rows.length) break;
    await delay(300);
  }
  if (!rows.length) return;
  const header = document.body.innerText.slice(0,12000);
  const departureDate = document.querySelector('[aria-label$=", departure date."]')?.getAttribute('aria-label');
  const items = [];
  for (const row of rows.slice(0,100)) {
    const text = row.innerText;
    const label = row.querySelector('[aria-label*="Select flight"]').getAttribute('aria-label');
    const details = row.querySelector('button[aria-label^="Flight details."]');
    if (details?.getAttribute('aria-expanded') === 'false') details.click();
    // Google also exposes the flight number to screen readers in the details panel.
    let number;
    for (let attempt = 0; attempt < 5; attempt++) {
      number = [...row.querySelectorAll('span')].find(el =>
        !el.children.length && /^[A-Z\d]{2}\s+\d{1,4}[A-Z]?$/.test(el.textContent.trim()))?.textContent.trim();
      if (number || !details) break;
      await delay(80);
    }
    items.push({text,label,number});
  }
  return {header,departureDate,items};
}

function localTime(clock) {
  const match = /^(\d{1,2}):([0-5]\d)\s*([AP])M$/.exec(clock);
  if (!match || +match[1] < 1 || +match[1] > 12) return;
  const hour = (+match[1] % 12) + (match[3] === 'P' ? 12 : 0);
  return String(hour).padStart(2,'0') + ':' + match[2];
}

export function googleDirectFareCard(query, snapshot) {
  const sourceUrl = googleQueryUrl(query);
  if (!sourceUrl || !snapshot?.header || !Array.isArray(snapshot.items)) return;
  const header = snapshot.header.replace(/\u00a0/g,' ');
  const day = new Date(query.date + 'T00:00:00Z');
  const dateLabel = shortDate.format(day);
  if (!header.includes('departing ' + query.date) && snapshot.departureDate !== dateLabel + ', ' + day.getUTCFullYear() + ', departure date.') return;
  if (!/^One way$/m.test(header) || !/^Economy$/m.test(header) || !/taxes \+ fees for 1 adult\b/i.test(header)) return;
  const route = new RegExp('\\b' + query.from + '\\s*[–—-]\\s*' + query.to + '\\b');
  const offers = [];
  for (const item of snapshot.items) {
    if (typeof item?.text !== 'string' || typeof item.label !== 'string' || !route.test(item.text)) continue;
    const label = item.label.replace(/\s+/g,' ').trim();
    const match = /^From ([\d,]+(?:\.\d+)?) UAE dirhams?\. Nonstop flight with (.+?)\. Leaves .+? at ([\d:]+ [AP]M) on (.+?) and arrives at .+? at ([\d:]+ [AP]M) on (.+?)\. Total duration (.+?)\./.exec(label);
    if (!match || match[4] !== dateLabel || !/^Nonstop$/m.test(item.text)) continue;
    const price = Number(match[1].replace(/,/g,''));
    const visiblePrice = /\bAED\s*([\d,]+(?:\.\d+)?)/.exec(item.text);
    if (!(price > 0) || !visiblePrice || Number(visiblePrice[1].replace(/,/g,'')) !== price) continue;
    const departure = localTime(match[3]), arrival = localTime(match[5]);
    const arrivalDayOffset = [-1,0,1,2].find(offset => shortDate.format(+day + offset * 86400000) === match[6]);
    if (!departure || !arrival || arrivalDayOffset === undefined) continue;
    const durationMinutes = 60 * Number(/(\d+) hr/.exec(match[7])?.[1] || 0) + Number(/(\d+) min/.exec(match[7])?.[1] || 0);
    const flightNumber = typeof item.number === 'string' && /^[A-Z\d]{2}\s+\d{1,4}[A-Z]?$/.test(item.number) ? item.number.replace(/\s+/g,'') : undefined;
    offers.push({airline:match[2], flightNumber, departure, arrival, arrivalDayOffset, durationMinutes:durationMinutes || undefined,
      stops:0, price, currency:'AED', priceBasis:'1人单程经济舱含税起价', sourceUrl});
  }
  if (offers.length) return {kind:'flights', from:query.from, to:query.to, date:query.date, adults:1, cabin:1, directOnly:true, sourceUrl, offers};
}

export async function lookupGoogleDirectFares(query, {BrowserWindow,session}) {
  const url = googleQueryUrl(query);
  if (!url || !BrowserWindow || !session) return;
  const isolated = session.fromPartition('quandeck-flight-lookup-' + randomUUID(), {cache:false});
  isolated.setPermissionRequestHandler((_contents,_permission,reply) => reply(false));
  isolated.on('will-download', event => event.preventDefault());
  const win = new BrowserWindow({show:false, width:1200, height:900, webPreferences:{
    session:isolated, sandbox:true, nodeIntegration:false, contextIsolation:true, backgroundThrottling:false,
  }});
  const contents = win.webContents;
  contents.setWindowOpenHandler(() => ({action:'deny'}));
  const allowSearch = target => {
    try { const parsed = new URL(target); return parsed.origin === 'https://www.google.com' && /^\/travel\/flights(?:\/|$)/.test(parsed.pathname); }
    catch { return false; }
  };
  const guard = (event, target) => { if (!allowSearch(target)) event.preventDefault(); };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  let timeout;
  try {
    return await Promise.race([
      (async () => {
        await win.loadURL(url);
        if (!allowSearch(contents.getURL())) return;
        const snapshot = await contents.executeJavaScript('(' + readFlightPage.toString() + ')()');
        if (allowSearch(contents.getURL())) return googleDirectFareCard(query, snapshot);
      })(),
      new Promise(resolve => { timeout = setTimeout(resolve, 22000); }),
    ]);
  } catch { return; }
  finally {
    clearTimeout(timeout);
    if (!win.isDestroyed()) win.destroy();
  }
}
