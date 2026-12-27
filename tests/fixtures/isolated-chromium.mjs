import { homedir } from 'node:os';
import path from 'node:path';
const { chromium }=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');

// A fresh non-persistent profile for every case. On macOS the test launcher also isolates Keychain.
export async function withIsolatedPage(options, test) {
  const browser=await chromium.launch(process.platform==='darwin'
    ? {executablePath:path.join(homedir(),'.codex/browser-tests/chromium')} : {});
  try {
    const context=await browser.newContext(options);
    try { return await test(await context.newPage()); }
    finally { await context.close(); }
  } finally { await browser.close(); }
}
