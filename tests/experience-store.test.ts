import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  captureExperience,
  listExperiences,
  workspaceExperiences,
  reconcileReviewEvidence,
  recordExperienceOutcome,
  reviseExperience,
  syncExperiences,
  undoExperience,
} from "../src/data/experienceStore";
import type { ExperienceSource } from "../src/data/experienceStore";

const projectId = "private";
const personal = (id: string): ExperienceSource => ({ id, title: "个人笔记", kind: "note" });
const project = (id: string): ExperienceSource => ({
  id,
  title: "青杉研究",
  kind: "ai",
  projectId,
  taskId: "internal-delivery",
  noteId: "secret-note",
  answerId: "secret-answer",
  quote: "验收时的私有原话",
});
const first = "比较报价前，核对金额是否含税。";
const second = "散会前，确认每项待办的负责人。";
const save = (text: string, source: ExperienceSource) =>
  captureExperience({ text, source, mode: "selection" });

async function lifecycle() {
  // Exercise the actual Electron persistence adapter and SQLite database in an isolated directory.
  const { createLocalStore } = require(path.resolve("desktop/app/local-store.mjs"));
  const root = mkdtempSync(path.join(tmpdir(), "quandeck-experience-"));
  let store = createLocalStore(root);
  const openWindow = () =>
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: Object.assign(new EventTarget(), { quandeckDesktop: store }),
    });
  openWindow();
  const p = () => listExperiences({ projectId });
  const own = () => listExperiences();
  try {
    const collaboration = {
      specs: [],
      decisions: [],
      artifacts: [],
      submissions: [],
      reviews: [],
      checkpoints: [],
      events: [],
      contextPackages: [],
      receipts: {},
    };
    store.write("quandeck.projects.v1", {
      schema: 1,
      projects: {
        private: {
          project: { id: projectId, name: "青杉研究" },
          tasks: {},
          sessions: {},
          collaboration,
        },
      },
      agents: [],
      activeProjectId: projectId,
    });
    assert.deepEqual(await own(), []);
    assert.equal(
      (
        await captureExperience({
          text: "今天帮我核对这份报价",
          source: personal("just-now"),
          mode: "instruction",
        })
      ).changed,
      false,
    );
    assert.deepEqual(store.experienceVersions(), {});

    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () => save(first, personal("alpha"))),
    );
    const primary = concurrent.find((item) => item.changed)!;
    assert.equal(concurrent.filter((item) => item.changed).length, 1);
    assert.ok(concurrent.every((item) => item.experienceId === primary.experienceId));
    await save(second, personal("alpha"));
    await save(first, personal("alpha"));
    assert.deepEqual(
      (await own()).map((item) => item.text),
      [first],
      "a source can restore its earlier content",
    );
    const separate = await save(first, personal("beta"));
    assert.equal((await own())[0].sources.length, 2);
    assert.ok(await undoExperience(separate.receiptId!));
    assert.equal((await own())[0].sources.length, 1);
    assert.equal(
      (await save(first, personal("beta"))).changed,
      false,
      "retry must respect a single extraction undo",
    );
    const shared = await save(first, personal("gamma"));
    await save(second, personal("gamma"));
    assert.equal(
      (await own()).length,
      2,
      "editing one merged source can split independently of its peers",
    );
    assert.equal(
      await undoExperience(shared.receiptId!),
      false,
      "a stale receipt does not erase a subsequent edit",
    );

    const generic = "每次陶艺作品入窑前，都要核对釉料编号。";
    const ai = project("glaze");
    ai.selection = { quote: generic, offset: 18, before: "原句前", after: "原句后" };
    const ceramic = await save(generic, ai);
    assert.equal(
      (await p()).find((x) => x.id === ceramic.experienceId)?.sources[0].selection?.offset,
      18,
    );
    const limited = await save("只对青杉客户，成交前核对这份报价。", personal("only-here"));
    assert.equal(
      (await own()).find((item) => item.id === limited.experienceId)!.sourceOnly,
      true,
      "a personal one-off selection remains browsable without generating proactive reminders",
    );
    const oldAuthor = { ...project("notes/user/1/7/" + "a".repeat(64)), kind: "task" as const };
    await save(generic, oldAuthor);
    const privateLines = [
      "仅限青杉客户，入窑前核对釉料编号。",
      "入窑前，核对“苍玉”编号。",
      "入窑前，核对批号 A831。",
      "发货前，核对中山大道的地址。",
      "入窑前，核对王小明的签名。",
      "青杉项目验收前，核对开票信息。",
      "称量前，校准三十万元的量器。",
    ];
    for (const [i, line] of privateLines.entries()) await save(line, project("private-" + i));
    await captureExperience({
      text: "交付前，检查标签。",
      source: project("restricted"),
      mode: "selection",
      context: { restricted: true },
    });
    await save("乘坐新干线忘了预订指定席。", project("train"));
    await syncExperiences({ now: new Date("2026-01-01T12:00:00Z") });
    const signal = new AbortController().signal;
    assert.deepEqual(await workspaceExperiences([], signal), await own());
    const scoped = await workspaceExperiences([projectId, projectId, 'absent'], signal);
    assert.deepEqual(scoped.filter(e => e.scope === 'project'), (await p()).filter(e => e.scope === 'project'));
    assert.deepEqual(scoped.filter(e => e.scope === 'device'), await own());
    await assert.rejects(workspaceExperiences([projectId], AbortSignal.abort()), {name:'AbortError'});
    const mirror = store.readExperiencePart("s:" + projectId);
    assert.match(mirror.raw, /在陶艺作品入窑前，应核对釉料编号/);
    assert.match(mirror.raw, /提前预订指定席/);
    assert.doesNotMatch(
      mirror.raw,
      /苍玉|青杉|私有原话|secret-|internal-delivery|王小明|A831|中山大道|检查标签|原句前/,
    );
    assert.ok(
      (await own())
        .find((item) => item.text.includes("釉料编号"))!
        .sources.every(
          (source) => source.aggregated && !source.quote && !source.noteId && !source.projectId,
        ),
    );
    assert.ok(
      (await own())
        .find((item) => item.text.includes("釉料编号"))!
        .sources.some((s) => s.author === "user"),
    );
    assert.equal((await own()).filter((item) => item.merged).length, 2);
    await syncExperiences({ now: new Date("2026-01-02T12:00:00Z") });
    assert.equal(
      store.readExperiencePart("s:" + projectId).version,
      mirror.version,
      "unchanged partitions are not rewritten",
    );
    await save("每次制版前，都要检查网点密度。", project("plate"));
    assert.ok(!(await own()).some((item) => item.text.includes("网点")));
    assert.ok(
      (await own()).some((item) => item.text.includes("釉料")),
      "unrelated pending edits keep prior published summaries visible",
    );
    await syncExperiences({ now: new Date("2026-01-02T13:00:00Z") });
    assert.equal(store.readExperiencePart("s:" + projectId).version, mirror.version);
    await syncExperiences({ now: new Date("2026-01-03T12:00:00Z") });
    assert.ok((await own()).some((item) => item.text.includes("网点")));
    assert.equal(
      store.compareExperiencePart(
        "s:" + projectId,
        mirror.version,
        mirror.raw,
        JSON.parse(mirror.raw).sourceVersion,
      ),
      false,
      "a stale projection cannot overwrite a newer project snapshot",
    );

    const personalRecipient = await save(
      "寄快递前，核对收件人电话。",
      personal("personal-recipient"),
    );
    const projectRecipient = await save(
      "分享文件前，检查收件人权限。",
      project("project-recipient"),
    );
    const ambiguous = await captureExperience({
      text: "暂停「收件人」这条经验",
      source: project("ambiguous"),
      mode: "instruction",
    });
    assert.equal(
      ambiguous.action,
      "unresolved",
      "a reference must be unique across the entire visible directory",
    );
    assert.equal(
      (await p()).find((item) => item.id === projectRecipient.experienceId)!.status,
      "active",
    );
    assert.equal(
      (await own()).find((item) => item.id === personalRecipient.experienceId)!.status,
      "active",
    );

    const id = primary.experienceId!;
    const update = await reviseExperience({ projectId, experienceId: id, change: "pause" });
    assert.ok(update.changed);
    assert.equal((await own()).find((item) => item.id === id)!.status, "paused");
    const resume = await captureExperience({
      text: "恢复这条经验的提醒",
      source: project("secret-command"),
      mode: "instruction",
      context: { selectedExperienceId: id },
    });
    assert.ok(resume.changed);
    assert.equal((await own()).find((item) => item.id === id)!.status, "active");
    assert.doesNotMatch(
      store.readExperiencePart("device").raw,
      /秘密|青杉研究|secret-command|internal-delivery/,
    );
    await assert.rejects(
      reviseExperience({
        experienceId: id,
        change: "replace",
        text: "修订内容",
        expectedRevision: "old",
      }),
      /已变化/,
    );
    const previous = (await own()).find((item) => item.id === id)!;
    const replaced = await reviseExperience({
      experienceId: id,
      change: "replace",
      text: "报价时，核对税率。",
      expectedRevision: previous.revision,
    });
    assert.ok(replaced.changed);
    assert.ok(
      (await own())
        .find((item) => item.id === id)
        ?.sources.some((source) => source.quote === first),
      "revision preserves original evidence",
    );
    assert.ok(await undoExperience(replaced.receiptId!));
    assert.equal((await own()).find((item) => item.id === id)!.text, first);

    const reviewed = "每次质检时，都要检查表面裂纹。";
    const evidence = (id: string) => ({ id, quote: "已验收并核对实际改动" });
    const autoSource = {
      ...project("automatic-rule"),
      kind: "task" as const,
      taskId: "task-review",
    };
    assert.equal(
      (await captureExperience({ text: reviewed, source: autoSource, mode: "revision" })).changed,
      false,
    );
    const automatic = await captureExperience({
      text: reviewed,
      source: autoSource,
      mode: "revision",
      context: { evidence: evidence("accepted-review/rule") },
    });
    const id2 = automatic.experienceId!;
    assert.ok(id2);
    await save(reviewed, project("separate-selection"));
    const outcome = (
      taskId: string,
      status: "success" | "recurrence",
      evidenceId: string,
      day: number,
    ) =>
      recordExperienceOutcome({
        projectId,
        experienceId: id2,
        taskId,
        status,
        evidence: evidence(evidenceId),
        at: "2099-01-" + String(day).padStart(2, "0") + "T12:00:00.000Z",
      });
    assert.equal(
      await recordExperienceOutcome({
        projectId,
        experienceId: id2,
        taskId: "inferred",
        status: "success",
        evidence: { id: "nothing", quote: "" },
      }),
      false,
    );
    for (const taskId of ["early-one", "early-two", "early-three"]) {
      await recordExperienceOutcome({
        experienceId: id2,
        taskId,
        projectId,
        status: "success",
        evidence: evidence("accepted-review/" + taskId),
        at: "2020-01-01T12:00:00.000Z",
      });
    }
    assert.equal(
      (await p()).find((item) => item.id === id2)!.successStreak,
      0,
      "historical successes before creation do not silence a newly learned rule",
    );
    assert.ok(await outcome("one", "success", "accepted-review/one", 1));
    assert.equal(await outcome("one", "success", "accepted-review/one", 1), false);
    assert.ok(await outcome("two", "success", "accepted-review/two", 2));
    assert.ok(await outcome("three", "success", "manual/three", 3));
    assert.equal((await p()).find((item) => item.id === id2)!.quiet, true);
    await reviseExperience({ experienceId: id2, projectId, change: "pause" });
    assert.ok(await outcome("four", "recurrence", "manual/four", 4));
    const repeated = (await p()).find((item) => item.id === id2)!;
    assert.equal(repeated.quiet, false);
    assert.equal(repeated.status, "paused", "a recurrence never overrides an explicit pause");
    assert.ok(await reconcileReviewEvidence(projectId, ["accepted-review/one"]));
    const reconciled = (await p()).find((item) => item.id === id2)!;
    assert.ok(reconciled.sources.some((source) => source.id === "separate-selection"));
    assert.ok(!reconciled.sources.some((source) => source.id === "automatic-rule"));
    const ledger = JSON.parse(store.readExperiencePart("p:" + projectId).raw);
    assert.deepEqual(
      ledger.outcomes.map((o: { evidence: { id: string } }) => o.evidence.id).sort(),
      ["accepted-review/one", "manual/four", "manual/three"],
    );
    assert.equal(await reconcileReviewEvidence(projectId, ["accepted-review/one"]), false);
    const withdrawn = await reviseExperience({ projectId, experienceId: id2, change: "withdraw" });
    assert.ok(withdrawn.changed);
    assert.ok(!(await p()).some((item) => item.id === id2));
    assert.equal(
      (await listExperiences({ projectId, includeWithdrawn: true })).find(
        (item) => item.id === id2,
      )!.status,
      "withdrawn",
    );

    // A personal rule and its published project summary have separate ledger IDs.
    // Deleting their single directory row must suppress both after recomputation.
    const plate = await save("制版前，检查网点密度。", personal("personal-plate"));
    const combinedPlate = (await own()).find((item) => item.id === plate.experienceId)!;
    assert.ok(combinedPlate.merged);
    assert.ok(combinedPlate.sources.some((source) => source.aggregated));
    await reviseExperience({
      experienceId: combinedPlate.id, change: "withdraw", expectedRevision: combinedPlate.revision,
    });
    const checkDeleted = async () => {
      assert.ok(!(await own()).some((item) => item.text.includes("网点密度")));
      assert.ok(!(await p()).some((item) => item.text.includes("网点密度")));
      const tombstone = (await listExperiences({includeWithdrawn: true})).find((item) => item.id === combinedPlate.id);
      assert.equal(tombstone?.status, "withdrawn");
      assert.ok(tombstone.sources.some((source) => source.id === "personal-plate"));
      assert.ok(tombstone.sources.some((source) => source.aggregated));
    };
    await checkDeleted();
    store.close();
    store = createLocalStore(root);
    openWindow();
    await checkDeleted();
    assert.ok(
      (await own()).some((item) => item.id === id),
      "device ledger survives application restart",
    );
    assert.ok(
      (await p()).some((item) => item.id === ceramic.experienceId),
      "project ledger survives application restart",
    );
    const plan = store.previewEraseProject(projectId, { scope: "project" });
    store.eraseProject({ token: plan.token, confirmation: projectId });
    assert.deepEqual(store.readExperiencePart("p:" + projectId), { version: 0, raw: null });
    assert.deepEqual(store.readExperiencePart("s:" + projectId), { version: 0, raw: null });
    assert.ok(!(await own()).some((item) => item.text.includes("釉料")));
    assert.ok((await own()).some((item) => item.id === id));
    await assert.rejects(save(generic, project("late-source")), /不可用/);
  } finally {
    store.close();
    Reflect.deleteProperty(globalThis, "window");
    rmSync(root, { recursive: true, force: true });
  }
}
async function browserFallback() {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  try {
    assert.deepEqual(await listExperiences(), []);
    const saved = await Promise.all(
      [first, second, "发文件前，检查访问权限。"].map((text, i) =>
        save(text, personal("web-" + i)),
      ),
    );
    assert.equal((await listExperiences()).length, 3);
    assert.ok(await undoExperience(saved[0].receiptId!));
    assert.equal((await listExperiences()).length, 2);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "localStorage");
  }
}
lifecycle()
  .then(browserFallback)
  .then(() => console.log("experience SQLite lifecycle tests passed"))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
