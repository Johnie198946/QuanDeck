import assert from 'node:assert/strict';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const result = await page.evaluate(async () => {
    const { readPhotoRouteSvg } = await import('/src/components/runtime/photoRouteFolio.ts');
    const { renderItineraryDiagram } = await import('/src/components/runtime/itineraryDiagram.ts');
    const routes = [{ key:'A', title:'湖畔', stops:['桥', '岛'] }, { key:'B', title:'河口', stops:['港口', '码头'] }];
    const folio = { title:'湖区 & 河谷', subject:'拍照路线', note:'游览顺序示意', routes, optionalLabel:'可另选', optional:['山谷入口'] };
    const svg = renderItineraryDiagram(folio);
    // Embedded scene bytes can put a saved diagram above the old flowchart size limit.
    const large = svg.replace('</svg>', '<!--' + 'x'.repeat(200_000) + '--></svg>');
    const read = xml => readPhotoRouteSvg({ kind:'image', mime:'image/svg+xml', bytes:new TextEncoder().encode(xml) });
    return { original: folio, reopened: read(large),
      missingMetadata: read(large.replace('quandeck-photo-itinerary','unrelated')),
      invalidMetadata: read(large.replace(/(<metadata[^>]*>)[\s\S]*?(<\/metadata>)/, '$1[]$2')) };
  });
  assert.deepEqual(result.reopened, { ...result.original, illustrated:true });
  assert.equal(result.missingMetadata, undefined);
  assert.equal(result.invalidMetadata, undefined);
  console.log('Illustrated itinerary metadata and large-file round trip passed.');
} finally {
  await browser.close();
}
