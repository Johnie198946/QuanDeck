// DOMContentLoaded can still show the launch screen while the workbench loads.
// Wait only at page boundaries. Keep interaction timeouts and assertions unchanged.
export async function openWorkspace(page, url) {
  const options = { waitUntil: 'domcontentloaded', timeout: 60000 };
  if (url) await page.goto(url, options);
  else await page.reload(options);
  await page.getByRole('navigation', { name: '主导航', exact: true }).waitFor({ timeout: 60000 });
}

// Use the same event as the task results page, including after reload.
export async function openProjectResults(page, url) {
  await openWorkspace(page, url);
  await page.evaluate(() => window.dispatchEvent(new Event('quandeck:show-results')));
  await page.getByRole('main', { name: '项目成果地图', exact: true }).waitFor();
}

export async function openTaskJournal(page){
  await openWorkspace(page);
  await page.evaluate(()=>window.dispatchEvent(new Event('quandeck:show-journal')));
  await page.getByRole('main',{name:'项目任务',exact:true}).waitFor();
}

// Opening the notes start page lands on recent notes. The blank editor is in the library.
export async function newLibraryNote(page){
  const library=page.locator('.qr-ink-main').getByRole('button',{name:'笔记库',exact:true});
  const create=page.getByRole('button',{name:'新建笔记',exact:true});
  await library.or(create).first().waitFor();
  if(!await create.isVisible())await library.click();
  await create.click();
  await page.getByRole('textbox',{name:'笔记标题',exact:true}).waitFor();
}

export async function openIdeaDirectory(page) {
  await page.getByRole('button', {name:'展开导航',exact:true}).click();
  await page.getByRole('dialog', {name:'工作台导航'}).getByRole('button', {name:'帮你想'}).click();
  const directory=page.getByRole('region', {name:'画布与方法模板'});
  await directory.waitFor();
  return directory;
}

export async function openIdeaCanvas(page) {
  const directory=await openIdeaDirectory(page);
  await directory.getByRole('button',{name:/^打开画布：/}).filter({has:page.getByText('当前画布',{exact:true})}).click();
  await page.getByRole('region',{name:'灵感逻辑',exact:true}).waitFor();
}
