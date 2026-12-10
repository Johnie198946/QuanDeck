import { collectExperienceReviews } from "../src/data/experienceEvidence";
import { listExperiences } from "../src/data/experienceStore";
import assert from "node:assert/strict";
import { hashText } from "../src/data/contentHash";
import {
  experienceReviewFacts,
  sameExperienceAction,
  reportedOmission,
  matchesReportedAction,
} from "../src/data/experienceReview";
import type { Snapshot } from "../src/data/types";
import type { CollaborationTask } from "../src/data/collaboration";

const task = {
  taskId: "report",
  key: "report",
  title: "发送外部报价",
  status: "done",
  acceptedArtifactId: "a2",
  latestSubmissionId: "s2",
  specRevision: 1,
} as CollaborationTask;
const criterion = "发送对外报价时先核对税率";
function snapshot(): Snapshot {
  return {
    tasks: {},
    orchestrations: {},
    project: { id: "p" },
    collaboration: {
      tasks: { report: task },
      freshness: {},
      artifacts: ["初稿", "附上税率依据"].map((body, i) => ({
        id: "a" + (i + 1),
        key: "report",
        sourceIds: [],
        version: i + 1,
        body,
        hash: hashText(body),
      })),
      submissions: [1, 2].map((i) => ({
        id: "s" + i,
        key: "report",
        artifactId: "a" + i,
        specRevision: 1,
      })),
      reviews: [false, true].map((passed, i) => ({
        id: "r" + i,
        at: "2026-12-01",
        key: "report",
        submissionId: "s" + (i + 1),
        verdict: passed ? "accepted" : "needs_changes",
        note: "",
        criteria: [{ text: criterion, passed }],
      })),
    },
  } as unknown as Snapshot;
}
const input = snapshot();
assert.deepEqual(
  experienceReviewFacts(input, task).map((row) => row.status),
  ["recurrence"],
);
input.collaboration!.reviews.shift();
assert.deepEqual(
  experienceReviewFacts(input, task).map((row) => row.status),
  ["success"],
);
input.collaboration!.artifacts[1].body = "unverified";
assert.deepEqual(experienceReviewFacts(input, task), []);
const unknown = snapshot();
unknown.collaboration!.reviews[0].criteria = [];
assert.deepEqual(experienceReviewFacts(unknown, task), []);
assert.deepEqual(experienceReviewFacts(snapshot(), { ...task, requiresRevalidation: true }), []);
assert(sameExperienceAction(criterion, "以后" + criterion));
assert(!sameExperienceAction("核对外部文件权限", criterion));
assert.equal(reportedOmission("我又忘了预订指定席了。"), "预订指定席了");
assert(!reportedOmission("如果我又忘了订票怎么办？"));
assert(!reportedOmission("他说我又漏了核对税率"));
assert(matchesReportedAction("预订指定席", "乘坐新干线时要预订指定席"));
const textual = snapshot();
textual.collaboration!.reviews[0].criteria = [];
textual.collaboration!.reviews[0].note = "又漏了免费取消截止日期，补一下。";
const revised = textual.collaboration!.artifacts[1];
revised.body = "免费取消截止日期：十二月二十日";
revised.hash = hashText(revised.body);
assert.deepEqual(
  experienceReviewFacts(textual, task).map((f) => f.criterion),
  ["核对免费取消截止日期"],
);
revised.body = "免费取消截止日期：待确认";
revised.hash = hashText(revised.body);
assert.deepEqual(experienceReviewFacts(textual, task), []);
console.log("experience review evidence passed");

async function confirmApplication() {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      get length() {
        return values.size;
      },
      key: (index: number) => Array.from(values.keys())[index],
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  const snap = snapshot();
  await collectExperienceReviews(snap);
  let rows = await listExperiences({ projectId: "p" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sources[0].mode, "revision");
  assert.equal(rows[0].text, criterion);
  await collectExperienceReviews(snap);
  rows = await listExperiences({ projectId: "p" });
  assert.equal(rows[0].sources.length, 1);
  snap.collaboration!.freshness.a2 = "stale";
  await collectExperienceReviews(snap);
  assert.deepEqual(await listExperiences({ projectId: "p" }), []);
}
void confirmApplication().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
