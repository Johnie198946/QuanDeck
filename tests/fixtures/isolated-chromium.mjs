import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE ||
  (process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright'));

// A fresh non-persistent profile for every case. On macOS the test launcher also isolates Keychain.
export async function withIsolatedContexts(run) {
  const executablePath = process.platform === 'darwin'
    ? path.join(homedir(), '.codex/browser-tests/chromium') : process.env.QUANDECK_BROWSER_EXECUTABLE;
  const browser = await chromium.launch(executablePath ? {executablePath} : {});
  const contexts=[];
  try {
    return await run(async options=>{
      const context=await browser.newContext(options);
      contexts.push(context);
      return context;
    });
  } finally {
    try { await Promise.all(contexts.map(context=>context.close())); }
    finally { await browser.close(); }
  }
}

export function withBrowser(run) {
  return withIsolatedContexts(newContext => run(async options => (await newContext(options)).newPage()));
}

export function withIsolatedPage(options, test) {
  return withBrowser(async newPage=>test(await newPage(options)));
}
