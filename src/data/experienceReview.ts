import { hashText } from "./contentHash";
import { equivalentExperienceRule, experienceSearchTerms } from "./experienceIntent";
import type { CollaborationReview, CollaborationTask } from "./collaboration";
import type { Snapshot } from "./types";

export type ExperienceReviewFact = {
  id: string;
  projectId: string;
  taskId: string;
  title: string;
  criterion: string;
  status: "success" | "recurrence";
  quote: string;
  at: string;
};
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\s，。,.!?！？]/gu, "")
    .toLowerCase();
const generic =
  /^(?:交付内容满足任务目标，并由负责人核对。|按要求完成|完成任务|符合要求|验收通过|没有问题|交付完整)[。.]?$/;
const criteria = (review: CollaborationReview) => [
  ...review.criteria,
  ...(review.deliveryChecks ?? []).flatMap((row) => row.criteria),
];

export function experienceReviewFacts(
  snapshot: Snapshot,
  task: CollaborationTask,
): ExperienceReviewFact[] {
  const collab = snapshot.collaboration;
  if (
    !collab ||
    snapshot.project.deletedAt ||
    task.archived ||
    task.requiresRevalidation ||
    task.status !== "done"
  )
    return [];
  const accepted = collab.artifacts.find(
    (row) => row.id === task.acceptedArtifactId && row.key === task.key,
  );
  const submission = collab.submissions.find(
    (row) =>
      row.id === task.latestSubmissionId && row.artifactId === accepted?.id && row.key === task.key,
  );
  const history = collab.reviews.filter((row) => row.key === task.key);
  const review = history.at(-1);
  if (
    !accepted ||
    !submission ||
    !review ||
    review.verdict !== "accepted" ||
    review.submissionId !== submission.id ||
    accepted.hash !== hashText(accepted.body) ||
    !accepted.body.trim() ||
    submission.specRevision !== task.specRevision
  )
    return [];
  const earlier = history
    .slice(0, -1)
    .filter((row) => row.verdict === "needs_changes")
    .reverse();
  const facts: ExperienceReviewFact[] = [],
    seen = new Set<string>();
  for (const check of criteria(review)) {
    const criterion = check.text.trim(),
      key = normalize(criterion);
    if (!check.passed || key.length < 4 || generic.test(criterion) || seen.has(key)) continue;
    seen.add(key);
    const failed = earlier.find((row) => {
      if (!criteria(row).some((c) => !c.passed && normalize(c.text) === key)) return false;
      const sub = collab.submissions.find(
        (s) => s.id === row.submissionId && s.specRevision === submission.specRevision,
      );
      const original =
        sub && collab.artifacts.find((a) => a.id === sub.artifactId && a.key === task.key);
      return (
        !!original &&
        original.version < accepted.version &&
        original.hash !== accepted.hash &&
        original.hash === hashText(original.body)
      );
    });
    // A later pass after unrelated/unstructured rework is insufficient evidence of a first-time success.
    if (!failed && earlier.length) continue;
    const quote = failed
      ? "初次验收未通过「" + criterion + "」，修订交付后同项通过。"
      : "首次验收已核对「" + criterion + "」。";
    facts.push({
      id: ["accepted-review", review.id, failed?.id ?? "first", hashText(criterion)].join("/"),
      projectId: snapshot.project.id,
      taskId: task.taskId,
      title: task.title,
      criterion,
      status: failed ? "recurrence" : "success",
      quote,
      at: review.at,
    });
  }
  // Some reviews record “补上……” in prose. Require the missing field and a concrete value in the new delivery.
  for (const row of earlier) {
    if (/[「“"假设]|如果|也许|可能|[？?]/u.test(row.note)) continue;
    const field = row.note.match(
      /(?:漏(?:了|掉|写了)|缺少|遗漏(?:了)?|请补上|没有列出)([\p{L}]{3,20}?)(?:[，,。\s]|$)/u,
    )?.[1];
    if (!field || generic.test(field) || criteria(row).some((c) => c.text.includes(field)))
      continue;
    const oldSub = collab.submissions.find(
      (s) => s.id === row.submissionId && s.specRevision === submission.specRevision,
    );
    const old =
      oldSub && collab.artifacts.find((a) => a.id === oldSub.artifactId && a.key === task.key);
    if (
      !old ||
      old.version >= accepted.version ||
      old.hash !== hashText(old.body) ||
      old.body.includes(field)
    )
      continue;
    const proof = accepted.body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(
        (line) =>
          line.includes(field) &&
          new RegExp(field + "[：:=]\\s*[^\\s，。]{2,}", "u").test(line) &&
          !/待确认|待定|待补|未知|待查|未确认|暂无|未核实|尚未/i.test(line),
      );
    if (!proof || facts.some((f) => f.criterion.includes(field))) continue;
    facts.push({
      id: ["accepted-review", review.id, row.id, hashText(field)].join("/"),
      projectId: snapshot.project.id,
      taskId: task.taskId,
      title: task.title,
      criterion: "核对" + field,
      status: "recurrence",
      at: review.at,
      quote: row.note + " → " + proof.slice(0, 220),
    });
  }
  return facts;
}

/** Only compare a reviewed checkpoint or first-person report with a specific saved action. */
export function sameExperienceAction(criterion: string, rule: string) {
  if (equivalentExperienceRule(criterion, rule)) return true;
  const a = normalize(criterion),
    b = normalize(rule);
  if ((a.length >= 6 && b.includes(a)) || (b.length >= 6 && a.includes(b))) return true;
  return false;
}

export function reportedOmission(text: string): string | undefined {
  if (/[“「『"？?]|(?:举例|假设|比如|如果|上次|以前|曾经|他说|她说|同事说)/.test(text)) return;
  const match = text
    .trim()
    .match(
      /^(?:糟糕[，, ]*)?(?:这次|刚才|今天)?[，, ]*我(?:这次|今天|刚才)?又(?:忘(?:记|了)?|漏(?:了|掉)?)([^。！？?\n]{2,110})[。！!]?$/u,
    );
  return match?.[1].trim();
}

export function matchesReportedAction(action: string, rule: string) {
  if (sameExperienceAction(action, rule)) return true;
  const terms = experienceSearchTerms(action).filter((term) => term.length > 1);
  const known = new Set(experienceSearchTerms(rule));
  return terms.length >= 2 && terms.every((term) => known.has(term));
}
