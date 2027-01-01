import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1360,height:900}, reducedMotion:'reduce', serviceWorkers:'block'}, async page => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const sample = async name => {
    await page.setContent('<style>@page{size:600px 880px} section{break-after:page}</style>' +
      [1,2,3].map(n => '<section>' + name + '_' + n + '</section>').join(''));
    return [...await page.pdf({preferCSSPageSize:true})];
  };
  const first = await sample('Alpha'), second = await sample('Beta');
  await page.setContent('<div style="width:60px;height:60px;border:5px solid"></div>');
  const drawing = [...await page.pdf()];
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(async () => {
    const {mountPdfFixture} = await import('/tests/pdf-preview.fixture.tsx');
    window.pdfFixture = mountPdfFixture();
  });
  const open = (name, bytes) => page.evaluate(([n, data]) => window.pdfFixture.open(n, data), [name, bytes]);
  const ready = value => page.waitForFunction(text => window.pdfFixture.events.at(-1)?.text === text, value);
  const next = page.getByRole('button',{name:'下一页',exact:true});
  await open('Alpha',first);
  await ready('Alpha_1');
  await next.click();
  await ready('Alpha_2');
  await next.click();
  await ready('Alpha_3');
  await open('Beta',second);
  await ready('Beta_1');
  await next.click();
  await ready('Beta_2');
  await open('Drawing',drawing);
  await ready('');
  const expected = [['Alpha',1],['Alpha',2],['Alpha',3],['Beta',1],['Beta',2]];
  // Check every callback, including transient states before the text settles.
  const events = await page.evaluate(() => window.pdfFixture.events);
  assert.deepEqual(events.slice(0,-1), expected.flatMap(([name,n]) => [
    {page:n, text:name + '_' + n, label:name + '，第 ' + n + ' 页'}, null,
  ]));
  assert.deepEqual(events.at(-1), {page:1, text:'', label:'Drawing，第 1 页'});
  await open('Alpha',first);
  await ready('Alpha_1');
  await next.evaluate(button => { button.click(); queueMicrotask(() => button.click()); });
  await ready('Alpha_3');
  await page.evaluate(() => window.pdfFixture.close());
  await page.waitForFunction(() => window.pdfFixture.released());
  const final = await page.evaluate(start => window.pdfFixture.events.slice(start), events.length);
  assert.equal(final.at(-1), null);
  for (const row of final) if (row) assert.equal(row.text, 'Alpha_' + row.page);
  assert.deepEqual(errors, []);
});
