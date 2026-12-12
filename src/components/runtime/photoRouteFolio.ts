/** A photo route comparison retains the original labels and visit order. */
export interface PhotoRouteOption {
  key: string;
  title: string;
  stops: string[];
}
export interface PhotoRouteFolio {
  title: string;
  illustrated?: boolean;
  subject: string;
  note: string;
  routes: PhotoRouteOption[];
  optional: string[];
  optionalLabel: string;
}
interface SvgLabel { text: string; x: number; y: number }

const optionHeading = /^(?:路线|Route)\s*([A-Z])\s*[·•:：|｜—–-]\s*(.+)$/i;
const optionalPlaces = /^(可另选|备选地点|Optional)\s*[:：]\s*(.+)$/i;
const photoRoute = /拍照路线|摄影路线|photo(?:graphy)?\s+routes?\b/i;

export function readPhotoRouteLabels(labels: SvgLabel[]): PhotoRouteFolio | undefined {
  const heading = labels[0]?.text;
  if (!heading || !photoRoute.test(heading)) return;
  const first = labels.findIndex(label => optionHeading.test(label.text));
  if (first !== 1 && first !== 2) return;

  const titleParts = heading.split(/\s*[·•｜|]\s*/);
  const subjectIndex = titleParts.findIndex(part => photoRoute.test(part));
  const split = titleParts.length === 2 && subjectIndex >= 0;
  const folio: PhotoRouteFolio = {
    title: split ? titleParts[1 - subjectIndex] : heading,
    subject: split ? titleParts[subjectIndex] : '',
    note: first === 2 ? labels[1].text : '',
    routes: [], optional: [], optionalLabel: '',
  };
  let route: PhotoRouteOption | undefined;
  let lastStop: SvgLabel | undefined;
  for (const [index, label] of labels.entries()) {
    if (index < first) continue;
    const next = optionHeading.exec(label.text);
    if (next) {
      const key = next[1].toUpperCase();
      if (folio.routes.some(item => item.key === key)) return;
      route = { key, title: next[2], stops: [] };
      folio.routes.push(route);
      lastStop = undefined;
      continue;
    }
    const optional = optionalPlaces.exec(label.text);
    if (optional) {
      if (index !== labels.length - 1) return;
      folio.optionalLabel = optional[1];
      folio.optional = optional[2].split(/\s*[｜|]\s*/).filter(Boolean);
      continue;
    }
    // Each alternative in this comparison diagram has one left-to-right row.
    // A time, legend or second baseline would make the association ambiguous.
    if (!route || !Number.isFinite(label.x) || !Number.isFinite(label.y) || lastStop && (Math.abs(label.y - lastStop.y) > 1 || label.x <= lastStop.x)) return;
    route.stops.push(label.text);
    lastStop = label;
  }
  if (folio.routes.length < 2 || folio.routes.some(item => item.stops.length < 2)) return;
  return folio;
}

// A saved itinerary contains its exact route text as XML character data. Read only the
// small header, so opening a high-resolution SVG does not parse its embedded artwork.
function readItineraryMetadata(value: string): PhotoRouteFolio | undefined {
  let data;
  try { data = JSON.parse(value); } catch { return; }
  const label = (s: unknown): s is string => typeof s === 'string' && s.length <= 1200;
  const labels = (a: unknown, max: number): a is string[] =>
    Array.isArray(a) && a.length <= max && a.every(item => label(item) && item.trim().length > 0);
  if (!data || !label(data.title) || !data.title.trim() || !label(data.subject) ||
      !label(data.note) || !label(data.optionalLabel) || !labels(data.optional, 100) ||
      !Array.isArray(data.routes) || !data.routes.length || data.routes.length > 26) return;
  const routes: PhotoRouteOption[] = [];
  const keys = new Set<string>();
  for (const route of data.routes) {
    if (!route || !label(route.key) || !/^[A-Z]$/.test(route.key) || keys.has(route.key) ||
        !label(route.title) || !route.title.trim() || !labels(route.stops, 100) || route.stops.length < 2) return;
    routes.push({ key: route.key, title: route.title, stops: route.stops });
    keys.add(route.key);
  }
  return { title: data.title, subject: data.subject, note: data.note, optionalLabel: data.optionalLabel,
    optional: data.optional, routes };
}

export function readItineraryHeader(xml: string): PhotoRouteFolio | undefined {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return;
  const svg = /^(?:\uFEFF?\s*<\?xml[^?]*\?>)?\s*<svg\b([^>]*)>/i.exec(xml);
  if (!svg || !/\bdata-quandeck-preview\s*=\s*["']photo-itinerary-v1["']/.test(svg[1])) return;
  const end = xml.indexOf('</metadata>');
  if (end < 0) return;
  const doc = new DOMParser().parseFromString(xml.slice(0, end + 11) + '</svg>', 'image/svg+xml');
  const metadata = doc.documentElement.querySelector(':scope > metadata[id="quandeck-photo-itinerary"]');
  if (doc.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg' || !metadata) return;
  return readItineraryMetadata(metadata.textContent || '');
}

export function readPhotoRouteSvg(data: { kind: string; mime?: string; bytes?: ArrayLike<number> } | null) {
  if (data?.kind !== 'image' || data.mime?.split(';')[0] !== 'image/svg+xml' || !data.bytes) return;
  const bytes = data.bytes instanceof Uint8Array ? data.bytes : Uint8Array.from(data.bytes);
  const header = new TextDecoder().decode(bytes.subarray(0, 160_000));
  const saved = readItineraryHeader(header);
  if (saved) return { ...saved, illustrated: true };
  if (bytes.length > 96_000) return;
  const text = header;
  if (!photoRoute.test(text) || /<!DOCTYPE|<!ENTITY/i.test(text)) return;
  const document = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = document.documentElement;
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg' ||
      root.querySelector('parsererror, foreignObject, script')) return;
  const declared = root.getAttribute('data-quandeck-preview') === 'photo-routes';
  if (!declared && root.querySelector('image, use, tspan, style, [transform]')) return;
  const labels = Array.from(root.querySelectorAll('text'))
    .filter(el => !el.closest('defs, clipPath, mask, marker, pattern, symbol, metadata, [display="none"], [visibility="hidden"]'))
    .map(el => ({
      text: (el.textContent || '').trim(),
      x: Number(el.getAttribute('x') ?? NaN), y: Number(el.getAttribute('y') ?? NaN),
    }));
  if (labels.some(label => !label.text)) return;
  return readPhotoRouteLabels(labels);
}
