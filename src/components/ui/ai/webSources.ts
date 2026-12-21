import {safeDiscussionUrl} from '../../../data/discussion';

export type SourceRow = readonly [id: string, title: string, url: string];
export interface WebSource {id:string; title:string; url:string; host:string}

/** Only make a card for a supplied link. No third-party favicon requests or
 * invented summaries. Full paths stay in the link, not in the visible host. */
export function webSources(rows: readonly SourceRow[]): WebSource[] {
  const result = new Map<string,WebSource>();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const url = safeDiscussionUrl(row[2]);
    if (!url || result.has(url)) continue;
    const host = new URL(url).hostname.replace(/^www\./, '');
    const title = typeof row[1] === 'string' ? row[1].trim() : '';
    result.set(url,{id:url,title:title && title !== url ? title : host,url,host});
  }
  return [...result.values()];
}

/** Fare, reference and alternate offers may point to the same fare page. */
export function flightSourceRows(card?:import('../../../data/receiptFlightResults').ReceiptFlightResults):SourceRow[] {
  if (!card) return [];
  const rows:SourceRow[]=[];
  function add(title:string,url?:string) {
    if (url) rows.push([url,title,url]);
  }
  for (const offer of card.offers) {
    const title=[offer.airline,offer.flightNumber].filter(Boolean).join(' ');
    add(title,offer.referenceFare?.sourceUrl);
    add(title,offer.sourceUrl);
    for (const quote of offer.otherQuotes??[]) add(title,quote.sourceUrl);
  }
  for (const ref of card.references??[]) add([ref.airline,ref.route].filter(Boolean).join(' '),ref.sourceUrl);
  add('航班报价',card.sourceUrl);
  return rows;
}
