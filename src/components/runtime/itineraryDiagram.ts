import {placeIcon} from '../../data/maps/placeSymbol';
import {placePathMarkup} from '../../data/maps/transportShapes';
import type { PhotoRouteFolio, PhotoRouteOption } from './photoRouteFolio';

const WIDTH = 760;
const GUTTER = 18;
const PANEL_WIDTH = WIDTH - GUTTER * 2;
const INK = '#193e37';
const PAPER = '#faf8ee';
const PALE = '#fffdf4';
const COLORS = ['#14655d', '#a7442f', '#495c91', '#856025'];
const SANS = "system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif";
const SERIF = "Georgia,'Songti SC','Noto Serif CJK SC',serif";

type Point = { x: number; y: number };
type Drawn = { markup: string; height: number };

function xml(value: string) {
  return value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function textWidth(value: string, size: number) {
  return Array.from(value).reduce((width, char) => width + (
    /[\u0020-\u007E]/.test(char) ? (/[MW@#%]/.test(char) ? .95 : /[ilI1.,'| :]/.test(char) ? .36 : .61) : 1
  ) * size, 0);
}

function wrapText(value: string, width: number, size: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const token of value.match(/[A-Za-z\d'’-]+|[^\s]|\s+/gu) ?? []) {
    if (current && textWidth(current + token, size) > width) {
      lines.push(current.trimEnd());
      current = '';
    }
    for (const char of token) {
      if (!current && /\s/.test(char)) continue;
      if (current && textWidth(current + char, size) > width) {
        lines.push(current.trimEnd());
        current = '';
      }
      current += char;
    }
  }
  if (current) lines.push(current.trimEnd());
  return lines;
}

function linesAt(lines: string[], x: number, y: number, size: number, leading: number, attributes = '') {
  return `<text x="${x}" y="${y}" font-size="${size}" ${attributes}>` +
    lines.map((line, index) => `<tspan x="${x}" dy="${index ? leading : 0}">${xml(line)}</tspan>`).join('') + '</text>';
}

function raster(value?: string) {
  return value && /^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/]+=*$/u.test(value) ? value : undefined;
}

function stopSymbol(name:string,x:number,y:number,color:string) {
  const glyph=placeIcon(undefined,name);
  return `<g data-place-icon="${glyph}" transform="translate(${x-10} ${y-10}) scale(0.83333)" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${placePathMarkup(glyph)}</g>`;
}

function station(point: Point, ordinal: number, color: string, name:string) {
  const {x,y}=point;
  return `<circle cx="${x}" cy="${y}" r="15" fill="white" stroke="${color}" stroke-width="1.5"/>
    ${stopSymbol(name,x,y,color)}
    <circle cx="${x+13}" cy="${y-12}" r="9" fill="${color}" stroke="white"/>
    <text x="${x+13}" y="${y-8}" text-anchor="middle" fill="white" font-size="11" font-weight="740">${ordinal}</text>`;
}

function track(d: string, color: string, dashed = false) {
  const stroke = dashed ? ' stroke-dasharray="4 7"' : '';
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fffdf4" stroke-width="8"/><path d="${d}" stroke="${color}" stroke-width="4"${stroke}/></g>`;
}

function arrow(x:number, y:number, angle:number, color:string) {
  return `<path d="M -5 -4 L 0 0 L -5 4" transform="translate(${x} ${y}) rotate(${angle})" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function header(folio: PhotoRouteFolio): Drawn {
  const title = wrapText(folio.title, WIDTH - 2 * GUTTER, 37);
  const subjects = wrapText(folio.subject || '', WIDTH - 2 * GUTTER, 17);
  let y = 20;
  let markup = '';
  if (subjects.length) {
    markup += linesAt(subjects,GUTTER + 3,y + 12,17,20,`letter-spacing=".6" fill="#4b6159" font-weight="610"`);
    y += 20 * subjects.length + 8;
  }
  markup += linesAt(title,GUTTER,y + 27,37,42,`font-family="${SERIF}" fill="${INK}" font-weight="750"`);
  y += title.length * 42 + 10;
  return {markup, height:y};
}

function footer(folio: PhotoRouteFolio): Drawn {
  let y = 7;
  let markup = '';
  if (folio.optional.length) {
    const label = [folio.optionalLabel, folio.optional.join('　·　')].filter(Boolean).join('　');
    const lines = wrapText(label, PANEL_WIDTH - 12, 18);
    markup += linesAt(lines,GUTTER + 4,y + 19,18,24,'fill="#324e44" font-weight="550"');
    y += lines.length * 24 + 5;
  }
  if (folio.note) {
    const lines = wrapText(folio.note, PANEL_WIDTH - 12, 16);
    markup += linesAt(lines,GUTTER + 4,y + 17,16,22,'fill="#53665e"');
    y += lines.length * 22;
  }
  return {markup,height:y + 15};
}

function labelPlate(lines: string[], x: number, y: number, maxWidth: number, size: number, color: string) {
  const width = Math.min(maxWidth, Math.max(30, ...lines.map(line => textWidth(line,size))) + 20);
  const height = lines.length * (size + 3) + 7;
  return `<rect x="${x - width/2}" y="${y}" width="${width}" height="${height}" rx="7" fill="${PALE}" fill-opacity=".97" stroke="#7d8a7b" stroke-opacity=".58"/>` +
    linesAt(lines,x,y + size + 1,size,size + 3,`text-anchor="middle" fill="${color}" font-weight="650"`);
}

function routeLegend(route: PhotoRouteOption, color: string, x: number, y: number, width: number) {
  const title = wrapText(route.title, width - 49, 22);
  const height = Math.max(28, title.length * 27);
  const markup = `<circle cx="${x + 14}" cy="${y + 13}" r="13" fill="${color}"/>` +
    linesAt([route.key],x + 14,y + 19,17,18,'text-anchor="middle" fill="white" font-weight="700"') +
    linesAt(title,x + 36,y + 20,22,27,`fill="${INK}" font-weight="700"`);
  return {markup, height};
}

// Unlocated itineraries use an explicitly ordered winding ribbon. Artwork sits underneath the route;
// stage coordinates express visit order and never supply a geographical fix for an unknown stop.
function routeRibbon(route: PhotoRouteOption, routeIndex: number, image?: string): Drawn {
  const color = COLORS[routeIndex % COLORS.length];
  const legend = routeLegend(route, color, GUTTER + 2, 5, PANEL_WIDTH);
  const top = legend.height + 15;
  const art = raster(image);
  const columns = 3;
  const spacing = (PANEL_WIDTH - 22) / columns;
  const points: Point[] = [];
  const items: string[] = [];
  let rowTop = art ? 95 : 28;
  for (let offset = 0; offset < route.stops.length; offset += columns) {
    const labels = route.stops.slice(offset, offset + columns);
    const reverse = (offset / columns) % 2 === 1;
    let lower = rowTop;
    for (const [col, label] of labels.entries()) {
      const slot = reverse ? columns - 1 - col : col;
      const x = GUTTER + 11 + (slot + .5) * spacing;
      const y = rowTop + [0,17,4][slot];
      const lines = wrapText(label, spacing - 32, 21);
      points.push({x,y});
      items.push(station({x,y}, offset+col+1, color, label) + labelPlate(lines, x, y+20, spacing-7, 21, INK));
      lower = Math.max(lower, y + 30 + lines.length * 24);
    }
    rowTop = lower + 36;
  }
  const height = rowTop - 25;
  const paths: string[] = [];
  const arrows: string[] = [];
  for (let i=1; i<points.length; i++) {
    const a=points[i-1], b=points[i];
    if (a.x===b.x) {
      const right = a.x > WIDTH / 2;
      const edge = right ? WIDTH - GUTTER - 4 : GUTTER + 4;
      paths.push(`M ${a.x} ${a.y} C ${edge} ${a.y} ${edge} ${b.y} ${b.x} ${b.y}`);
    } else {
      const mid=(a.x+b.x)/2;
      paths.push(`M ${a.x} ${a.y} C ${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`);
      arrows.push(arrow(mid,(a.y+b.y)/2,Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI,color));
    }
  }
  const id = 'strip-' + routeIndex;
  const base = `<rect x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" fill="#e7eadf"/>`;
  const scene = art ? `<image x="${GUTTER}" y="0" width="${PANEL_WIDTH}" height="${height}" href="${art}" preserveAspectRatio="xMidYMid slice"/><rect x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" fill="url(#veil)"/>` :
    `<rect x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" fill="url(#drafting-grid)"/>`;
  return {height:top+height+13,markup:legend.markup+`<g transform="translate(0 ${top})"><clipPath id="${id}"><rect x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" rx="12"/></clipPath><g clip-path="url(#${id})">${base}${scene}${track(paths.join(' '),color)}${arrows.join('')}${items.join('')}</g></g>`};
}

/** Registration for the five identifiable places in the 1536 × 1024 illustration.
 * Dinner has no named venue and is shown as an itinerary continuation. */
export function matchesPalmMarinaItinerary(folio: PhotoRouteFolio) {
  if (folio.routes.length !== 2) return false;
  const [palm, coast] = folio.routes;
  if (palm.stops.length !== 3 || coast.stops.length !== 3) return false;
  return /棕榈岛|棕櫚島|Palm/i.test(folio.title + ' ' + palm.title) &&
    /^(?:观景台全景|觀景台全景|The View at the Palm)$/i.test(palm.stops[0]) &&
    /^Palm West Beach(?:\s+(?:日落|sunset))?$/i.test(palm.stops[1]) && /^(?:海[边邊]晚餐|seaside dinner)$/i.test(palm.stops[2]) &&
    /^(?:Dubai Marina|迪拜码头)$/i.test(coast.stops[0]) && /^(?:JBR(?:\s*(?:海滩|海灘|Beach))?|The Beach,? JBR)$/i.test(coast.stops[1]) && /^(?:Bluewaters(?: Island)?|蓝水岛|藍水島)$/i.test(coast.stops[2]);
}

const coastScale = PANEL_WIDTH / 1536;
function onCoast(x: number, y: number): Point {
  return { x: Math.round((GUTTER + x * coastScale) * 10) / 10, y: Math.round(y * coastScale * 10) / 10 };
}

function coastLabel(text: string, ordinal: string, x: number, y: number, color: string, pending = false) {
  const size = 21;
  const badge = 42;
  const available = Math.min(330, 2 * (x - GUTTER - 5), 2 * (WIDTH - GUTTER - 5 - x));
  const lines = wrapText(text, available - badge - 13, size);
  const width = Math.min(available, Math.max(...lines.map(line => textWidth(line,size))) + badge + 13);
  const height = Math.max(34, lines.length * 24 + 8);
  const left = x - width/2, top = y - height/2;
  return `<g><rect x="${left}" y="${top}" width="${width}" height="${height}" rx="8" fill="${PALE}" stroke="${pending ? color : '#8b9688'}" ${pending?'stroke-dasharray="4 3"':''}/>
    ${stopSymbol(text,left+15,y+2,color)}
    <rect x="${left+19}" y="${y-15}" width="21" height="15" rx="7" fill="${color}"/>
    <text x="${left+29.5}" y="${y-4}" text-anchor="middle" font-size="10" font-weight="700" fill="white">${xml(ordinal)}</text>` +
    linesAt(lines,left + badge + 4,top + 24,size,24,`fill="${INK}" font-weight="620"`) + '</g>';
}

function coastMap(folio: PhotoRouteFolio, image: string): Drawn {
  const [palm, bay] = folio.routes;
  const leftLegend=routeLegend(palm,COLORS[0],GUTTER,3,PANEL_WIDTH/2);
  const rightLegend=routeLegend(bay,COLORS[1],WIDTH/2 + 4,3,PANEL_WIDTH/2);
  const top = Math.max(leftLegend.height,rightLegend.height)+16;
  const height = 1024 * coastScale;
  const anchorA = [onCoast(1056,421),onCoast(982,481)];
  const anchorB = [onCoast(804,853),onCoast(555,755),onCoast(241,821)];
  // The connectors follow the landmark corridor and the Bluewaters footbridge in this illustration.
  const palmPath='M1056 421 Q1059 436 1075 450 Q1089 462 1072 474 Q1039 506 1020 491 L982 481';
  const bayPath='M804 853 Q795 836 770 845 L708 864 Q651 895 631 859 Q608 812 600 785 Q586 765 555 755 Q539 785 512 808 Q485 834 472 851 Q450 850 420 845 L311 832 Q268 830 241 821';
  const leaders: {point:Point; to:Point; color:string}[]=[
    {point:anchorA[0],to:{x:581,y:145},color:COLORS[0]},
    {point:anchorA[1],to:{x:358,y:203},color:COLORS[0]},
    {point:anchorB[0],to:{x:495,y:424},color:COLORS[1]},
    {point:anchorB[1],to:{x:263,y:299},color:COLORS[1]},
    {point:anchorB[2],to:{x:120,y:446},color:COLORS[1]},
  ];
  const annotations = leaders.map(({point,to,color}) =>
    `<path d="M${point.x} ${point.y} L${to.x} ${to.y}" fill="none" stroke="white" stroke-width="3.5"/>` +
    `<path d="M${point.x} ${point.y} L${to.x} ${to.y}" fill="none" stroke="${color}" stroke-width="1.5"/>`
  ).join('');
  const points = leaders.map(({point,color})=>
    `<circle cx="${point.x}" cy="${point.y}" r="6.5" fill="${color}" stroke="white" stroke-width="3"/>`).join('');
  const marker = (route:PhotoRouteOption, n:number)=>route.key + (n+1);
  const pendingLabel = /[\u3400-\u9fff]/u.test(palm.stops[2]) ? '地点待定' : 'Venue TBD';
  const labels = [
    coastLabel(palm.stops[0],marker(palm,0),601,140,COLORS[0]),
    coastLabel(palm.stops[1],marker(palm,1),285,198,COLORS[0]),
    `<path d="M221 215 V228 Q221 233 228 233" fill="none" stroke="${PALE}" stroke-width="4" stroke-linecap="round"/>
     <path d="M221 215 V228 Q221 233 228 233" fill="none" stroke="${COLORS[0]}" stroke-width="2" stroke-dasharray="3 3"/>`,
    coastLabel(palm.stops[2]+' · '+pendingLabel,marker(palm,2),306,239,COLORS[0],true),
    coastLabel(bay.stops[0],marker(bay,0),531,428,COLORS[1]),
    coastLabel(bay.stops[1],marker(bay,1),251,299,COLORS[1]),
    coastLabel(bay.stops[2],marker(bay,2),120,446,COLORS[1]),
  ].join('');
  const routes = `<g transform="translate(${GUTTER} 0) scale(${coastScale})" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${palmPath}" stroke="#fffdf3" stroke-width="16"/><path d="${palmPath}" stroke="${COLORS[0]}" stroke-width="8"/>
      <path d="${bayPath}" stroke="#fffdf3" stroke-width="16"/><path d="${bayPath}" stroke="${COLORS[1]}" stroke-width="8"/>
    </g>`;
  const chevron=(x:number,y:number,angle:number,color:string)=>{
    const p=onCoast(x,y);
    return `<g transform="translate(${p.x} ${p.y})"><circle r="7.5" fill="${color}" stroke="#fffdf4" stroke-width="1.2"/>${arrow(1,0,angle,'white')}</g>`;
  };
  return {height:top+height+5,markup:leftLegend.markup+rightLegend.markup+
    `<g transform="translate(0 ${top})"><defs><clipPath id="coast-window"><rect x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" rx="12"/></clipPath></defs>
      <g clip-path="url(#coast-window)">
        <image x="${GUTTER}" width="${PANEL_WIDTH}" height="${height}" href="${image}"/>
        ${annotations}${routes}${points}${chevron(1048,491,165,COLORS[0])}${chevron(643,874,-128,COLORS[1])}${chevron(398,843,-175,COLORS[1])}${labels}
      </g></g>`};
}

/** Draw the same portable image in the receipt and saved SVG. Only raster data URLs
 * supplied by the scene resolver can enter its image tags. */
export function renderItineraryDiagram(folio: PhotoRouteFolio, scenes: Readonly<Record<string,string>> = {}) {
  const sections = [header(folio)];
  const coast = raster(scenes.coast);
  if (coast && matchesPalmMarinaItinerary(folio)) {
    sections.push(coastMap(folio,coast));
  } else {
    sections.push(...folio.routes.map((route, i)=>routeRibbon(route,i,scenes[route.key])));
  }
  sections.push(footer(folio));
  let height = 0;
  const content=sections.map(section=>{
    const y=height; height+=section.height;
    return `<g transform="translate(0 ${y})">${section.markup}</g>`;
  }).join('');
  const title=[folio.title,folio.subject].filter(Boolean).join(' · ');
  const description=folio.routes.map(route=>route.title+'：'+route.stops.join(' → ')).join('；');
  return `<svg xmlns="http://www.w3.org/2000/svg" data-quandeck-preview="photo-itinerary-v1" width="${WIDTH}" height="${Math.ceil(height)}" viewBox="0 0 ${WIDTH} ${Math.ceil(height)}" role="img" aria-labelledby="diagram-title diagram-desc" font-family="${SANS}">
  <title id="diagram-title">${xml(title)}</title><desc id="diagram-desc">${xml(description)}</desc>
  <metadata id="quandeck-photo-itinerary">${xml(JSON.stringify(folio))}</metadata>
  <defs><linearGradient id="veil" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop offset=".2" stop-color="#faf6e9" stop-opacity="0"/><stop offset="1" stop-color="#faf6e9" stop-opacity=".72"/></linearGradient>
    <pattern id="drafting-grid" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".9" fill="#92aaa0" opacity=".45"/></pattern></defs>
  <rect width="100%" height="100%" rx="13" fill="${PAPER}"/>${content}</svg>`;
}
