import { homedir } from 'node:os';
import path from 'node:path';
const { chromium }=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');

// A fresh non-persistent profile for every case. On macOS the test launcher also isolates Keychain.
export async function withBrowser(run) {
  const browser=await chromium.launch(process.platform==='darwin'
    ? {executablePath:path.join(homedir(),'.codex/browser-tests/chromium')} : {});
  const contexts=[];
  try {
    return await run(async options=>{
      const context=await browser.newContext(options);
      contexts.push(context);
      return context.newPage();
    });
  } finally {
    try { await Promise.all(contexts.map(context=>context.close())); }
    finally { await browser.close(); }
  }
}

export function withIsolatedPage(options, test) {
  return withBrowser(async newPage=>test(await newPage(options)));
}
