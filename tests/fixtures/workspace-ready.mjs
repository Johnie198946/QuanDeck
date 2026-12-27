// DOMContentLoaded can still show the launch screen while the workbench loads.
// Wait only at page boundaries. Keep interaction timeouts and assertions unchanged.
export async function openWorkspace(page, url) {
  const options = { waitUntil: 'domcontentloaded', timeout: 60000 };
  if (url) await page.goto(url, options);
  else await page.reload(options);
  await page.getByRole('navigation', { name: '主导航', exact: true }).waitFor({ timeout: 60000 });
}
