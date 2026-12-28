// Only for HTML emitted by the built-in publication templates. Plain #links
// otherwise resolve to the host page when embedded in a srcdoc frame.
const frameAnchor = (fragment: string) => 'about:srcdoc' + fragment;
export function publicationFrameHtml(html: string) {
  return html.replace(/(<a\s[^<>]*?\bhref=")(#[\w-]+)"/g, (_, prefix, id) => prefix + frameAnchor(id) + '"');
}

// Publication proofs retain geometric shapes and labels. Do not accept embedded
// documents, SVG image resources, links, animations, scripts or event handlers.
const figureTags = new Set('svg title desc g path circle ellipse rect text'.split(' '));
const figureAttrs = new Set(('class role aria-label aria-hidden viewBox preserveAspectRatio width height x y rx ry cx cy r d opacity transform ' +
  'stroke-linejoin stroke-linecap stroke-width stroke-dasharray stroke-opacity fill-opacity text-anchor font-family font-size font-weight').split(' '));
function staticFigure(node: Element) {
  if (!figureTags.has(node.localName)) { node.remove(); return; }
  for (const {name,value} of [...node.attributes]) {
    if (figureAttrs.has(name)) continue;
    if ((name === 'stroke' || name === 'fill') && /^(?:none|#[a-f\d]{3}|#[a-f\d]{6})$/i.test(value)) continue;
    if (name === 'data-chart' && /^(?:pie|bar|line)$/.test(value)) continue;
    node.removeAttribute(name);
  }
}

/** A passive document, rebuilt from an allowlist, inside a second sandbox boundary. */
export function prepareHtmlPreview(source: string, externalImages = false, staticFigures = false) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const maps: { title: string; url: string }[] = [];
  let hasExternalImages = false;
  const tags = new Set('html head body title style main header footer nav section article aside time div span p h1 h2 h3 h4 h5 h6 strong b em i u s small sub sup mark blockquote pre code br hr ul ol li dl dt dd figure figcaption img picture table caption colgroup col thead tbody tfoot tr th td details summary a input label'.split(' '));
  const attrs = new Set('class id title lang dir role aria-label aria-labelledby aria-describedby alt width height colspan rowspan scope open start reversed datetime'.split(' '));
  const https = (value: string) => { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; } };
  for (const node of [...doc.querySelectorAll('*')]) {
    if (node.namespaceURI === 'http://www.w3.org/2000/svg') {
      if (staticFigures) staticFigure(node);
      else node.remove();
      continue;
    }
    const tag = node.tagName.toLowerCase();
    if (tag === 'iframe') {
      const url = https(node.getAttribute('src') ?? '');
      if (url && new URL(url).hostname === 'www.google.com' && /^\/maps\/embed(?:\/|$)/.test(new URL(url).pathname)) {
        const title = node.getAttribute('title') || 'Google Maps 路线地图';
        if (!maps.some(map => map.url === url)) maps.push({ title, url });
        const placeholder = doc.createElement('p'); placeholder.textContent = '路线地图 · 使用文档上方的「展开地图」查看'; node.replaceWith(placeholder);
      } else node.remove();
      continue;
    }
    if (!tags.has(tag)) { node.remove(); continue; }
    for (const attribute of [...node.attributes]) {
      const key = attribute.name.toLowerCase(), value = attribute.value;
      if (attrs.has(key)) continue;
      if (key === 'style') continue; // CSP forbids fetches and all script, including CSS url() fetches by default.
      if (tag === 'a' && key === 'href') {
        if (value.startsWith('#') || https(value)) continue;
      }
      if (tag === 'img' && key === 'src') {
        if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(value)) continue;
        if (https(value)) { hasExternalImages = true; if (externalImages) continue; }
      }
      node.removeAttribute(attribute.name);
    }
    if (tag === 'a' && node.hasAttribute('href')) {
      const href = node.getAttribute('href')!;
      // A bare fragment in srcdoc resolves against the host page, leaving the presentation.
      if (href.startsWith('#')) node.setAttribute('href', frameAnchor(href));
      else { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noopener noreferrer'); }
    }
    if (tag === 'img') { node.setAttribute('loading', 'lazy'); node.setAttribute('referrerpolicy', 'no-referrer'); }
    if (tag === 'input') { node.setAttribute('type', 'checkbox'); node.setAttribute('aria-label', node.getAttribute('aria-label') || '清单事项'); }
  }
  const meta = doc.createElement('meta'); meta.httpEquiv = 'Content-Security-Policy';
  meta.content = `default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:${externalImages ? ' https:' : ''}; font-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  doc.head.prepend(meta);
  const viewport = doc.createElement('meta'); viewport.name = 'viewport'; viewport.content = 'width=device-width,initial-scale=1'; doc.head.append(viewport);
  const style = doc.createElement('style'); style.textContent = '::highlight(qd-html-annotation){background-color:#fae19a;color:#392a09}html{overflow-wrap:anywhere}img,video{max-width:100%}body{margin:0} @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}'; doc.head.append(style);
  return { html: '<!doctype html>' + doc.documentElement.outerHTML, maps, hasExternalImages };
}
