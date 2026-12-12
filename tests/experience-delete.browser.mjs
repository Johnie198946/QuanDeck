import assert from "node:assert/strict";

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const url = process.env.QUANDECK_UI_URL || "http://127.0.0.1:4173";
const phrase = "旅行拍照前，先确认当天日落时间。";
const other = "订房前，核对免费取消的截止时间。";
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(url);
  const notes = page.getByRole("button", { name: "帮你记", exact: true });
  const experiences = page.getByRole("button", { name: "经验", exact: true });
  await notes.waitFor();
  await page.evaluate(
    async ({ phrase, other }) => {
      const { captureExperience } = await import("/src/data/experienceStore.ts");
      const source = { kind: "note", title: "摄影准备", noteId: "photo-trip-source" };
      const at = new Date().toISOString();
      const note = {
        id: source.noteId,
        title: source.title,
        body: phrase,
        createdAt: at,
        updatedAt: at,
        attachments: [],
        history: [],
        expansions: [],
        revision: 1,
      };
      const { mutateKnowledge } = await import("/src/data/knowledgeStore.ts");
      await mutateKnowledge((library) => library.notes.push(note));
      for (const [index, text] of [phrase, other].entries()) {
        await captureExperience({
          text,
          mode: "selection",
          source: { ...source, id: "selection-" + index, quote: text },
        });
      }
    },
    { phrase, other },
  );
  await notes.click();
  await experiences.click();
  const row = page.getByRole("button", { name: new RegExp("^" + phrase) }).first();
  const trash = page.getByRole("button", { name: "删除经验：" + phrase, includeHidden: true });
  const li = page.locator(".qdx-item").filter({ has: row });
  await row.waitFor();
  await page.mouse.move(0, 0);
  assert.equal(await trash.isVisible(), false);
  await row.hover();
  assert.equal(
    await li.locator(".qdx-delete").evaluate((el) => getComputedStyle(el).transitionDelay),
    "0.5s",
  );
  await page.waitForTimeout(220);
  assert.equal(await trash.isVisible(), false, "early hover must keep the button concealed");
  await page.mouse.move(0, 0);
  await page.waitForTimeout(350);
  assert.equal(await trash.isVisible(), false, "leaving before the delay cancels disclosure");
  await row.hover();
  await trash.waitFor({ state: "visible" });
  await trash.click();
  const confirm = page.getByRole("dialog", { name: "删除经验？" });
  const cancel = confirm.getByRole("button", { name: "取消", exact: true });
  assert.equal(await cancel.evaluate((el) => el === document.activeElement), true);
  await cancel.click();
  await confirm.waitFor({ state: "hidden" });
  await row.waitFor();
  assert.equal(await page.locator("[data-qdx-count]").innerText(), "2 条");
  await row.click();
  await li.locator(".qdx-source").hover();
  await trash.waitFor({ state: "visible" });
  if (process.env.QUANDECK_PROOF_DIR)
    await page
      .locator(".qdx-sheet")
      .screenshot({ path: process.env.QUANDECK_PROOF_DIR + "/经验悬停.png" });
  await trash.click();
  if (process.env.QUANDECK_PROOF_DIR)
    await confirm.screenshot({ path: process.env.QUANDECK_PROOF_DIR + "/经验删除确认.png" });
  await confirm.getByRole("button", { name: "删除经验", exact: true }).click();
  await confirm.waitFor({ state: "hidden" });
  await li.waitFor({ state: "detached" });
  const remaining = page.getByRole("button", { name: new RegExp("^" + other) }).first();
  await remaining.waitFor();
  assert.equal(await page.locator("[data-qdx-count]").innerText(), "1 条");
  await page.reload();
  await notes.click();
  await experiences.click();
  await remaining.waitFor();
  assert.equal(await row.count(), 0);
  assert.equal(await page.locator("[data-qdx-count]").innerText(), "1 条");
  const source = await page.evaluate(async () => {
    const { readKnowledge } = await import("/src/data/knowledgeStore.ts");
    return (await readKnowledge()).notes.find((note) => note.id === "photo-trip-source")?.body;
  });
  assert.equal(source, phrase);
  await page.mouse.move(0, 0);
  await remaining.focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    "删除经验：" + other,
  );
  await page.keyboard.press("Enter");
  await confirm.waitFor();
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  const touch = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    storageState: await page.context().storageState(),
  });
  const touched = await touch.newPage();
  await touched.goto(url);
  await touched.getByRole("button", { name: "帮你记", exact: true }).click();
  await touched.getByRole("button", { name: "经验", exact: true }).click();
  await touched.getByRole("button", { name: "删除经验：" + other }).tap();
  await touched
    .getByRole("dialog", { name: "删除经验？" })
    .getByRole("button", { name: "取消" })
    .tap();
  console.log(
    "PASS experience deletion: delayed hover, leave cancellation, confirmation, remaining row, source preservation, reload, keyboard, and touch.",
  );
} finally {
  await browser.close();
}
