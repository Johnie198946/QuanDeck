export type ResultRouteMode = 'driving' | 'transit' | 'walking' | 'bicycling';

export interface ResultRoute {
  source: string;
  mode: ResultRouteMode;
  stops: string[];
}

const modes: ResultRouteMode[] = ['driving', 'transit', 'walking', 'bicycling'];
const encodedModes: ResultRouteMode[] = ['driving', 'bicycling', 'walking', 'transit'];

function routeFromUrl(raw: string): ResultRoute | undefined {
  if (raw.length > 4500) return;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:www\.|maps\.)?google\.(?:com|ae|co\.jp|com\.hk|com\.tw|co\.uk|com\.au|com\.sg|de|fr|it|es|ca)$/.test(url.hostname) || !/^\/maps\/dir(?:\/|$)/.test(url.pathname)) return;
    const params = url.searchParams;
    const path = url.pathname.slice('/maps/dir/'.length).split('/')
      .map(part => decodeURIComponent(part.replace(/\+/g, ' ')))
      .filter(Boolean);
    const metadata = path.findIndex(part => /^@|^data=/.test(part));
    const locationPath = metadata < 0 ? path : path.slice(0, metadata);
    const waypoints = params.get('waypoints')?.split('|') ?? [];
    const places = params.has('origin') || params.has('destination')
      ? [params.get('origin'), ...waypoints, params.get('destination')]
      : locationPath;
    if (places.length < 2 || places.length > 11) return;
    const stops = places.map(place => place?.replace(/\s+/g, ' ').trim() ?? '');
    if (stops.some(stop => !stop || stop.length > 100) || stops[0] === stops.at(-1)) return;
    const modeParam = params.get('travelmode');
    const modeCode = url.pathname.match(/!3e([0-3])(?:!|$)/)?.[1];
    if (modeParam && !modes.includes(modeParam as ResultRouteMode)) return;
    const mode = (modeParam as ResultRouteMode | null) ?? encodedModes[Number(modeCode)] ?? 'driving';
    return {source:url.href, mode, stops};
  } catch {
    return;
  }
}

export function taskResultRoutes(text: string, links: readonly {url: string}[] = []): ResultRoute[] {
  if (/^[ \t]*(?:`{3,}|~{3,})quandeck-route[ \t]*$/m.test(text)) return [];
  const inline = Array.from(text.matchAll(/https:\/\/[^\s<>"\])]+/g), match => match[0].replace(/[,。]+$/, ''));
  const seen = new Set<string>();
  const routes: ResultRoute[] = [];
  for (const url of [...links.map(link => link.url), ...inline]) {
    const route = routeFromUrl(url);
    if (!route) continue;
    const key = JSON.stringify([route.mode, ...route.stops.map(stop => stop.toLowerCase())]);
    if (seen.has(key)) continue;
    seen.add(key);
    routes.push(route);
    if (routes.length === 4) break;
  }
  return routes;
}

export function taskRouteEmbed({stops,mode}: ResultRoute): string | undefined {
  if (stops.length !== 2) return;
  const flags = {driving:'d', transit:'r', walking:'w', bicycling:'b'};
  const url = new URL('https://maps.google.com/maps');
  url.search = new URLSearchParams({
    saddr:stops[0], daddr:stops[1], dirflg:flags[mode], output:'embed', hl:'zh-CN',
  }).toString();
  return url.href;
}
