import assert from "node:assert/strict";

import { withBrowser } from "./fixtures/isolated-chromium.mjs";
const url = process.env.QUANDECK_UI_URL || "http://127.0.0.1:4173";
const phrase = "旅行拍照前，先确认当天日落时间。";
const other = "订房前，核对免费取消的截止时间。";
async function openExperiences(page) {
  await page.locator('nav[aria-label="主导航"]').getByRole("button", {name:"帮你记",exact:true}).click();
  await page.getByRole("button", {name:"笔记库",exact:true}).click();
  await page.getByRole("button", {name:"经验",exact:true}).click();
}
async function seed(page, texts) {
  await page.goto(url);
  await page.getByRole("button", { name: "打开帮你记", exact: true }).first().waitFor();
  await page.evaluate(
    async ({ phrase, texts }) => {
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
      for (const [index, text] of texts.entries()) {
        await captureExperience({
          text,
          mode: "selection",
          source: { ...source, id: "selection-" + index, quote: text },
        });
      }
    },
    { phrase, texts },
  );
}
await withBrowser(async newPage => {
  const page = await newPage({ viewport: { width: 1280, height: 800 } });
  await seed(page, [phrase, other]);
  await openExperiences(page);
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
  await openExperiences(page);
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
  const touched = await newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  await seed(touched, [other]);
  await openExperiences(touched);
  await touched.getByRole("button", { name: "删除经验：" + other }).tap();
  await touched
    .getByRole("dialog", { name: "删除经验？" })
    .getByRole("button", { name: "取消" })
    .tap();
  console.log(
    "PASS experience deletion: delayed hover, leave cancellation, confirmation, remaining row, source preservation, reload, keyboard, and touch.",
  );
});
