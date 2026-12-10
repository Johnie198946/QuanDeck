import {
  captureExperience,
  listExperiences,
  recordExperienceOutcome,
  reconcileReviewEvidence,
} from "./experienceStore";
import {
  experienceReviewFacts,
  sameExperienceAction,
  reportedOmission,
  matchesReportedAction,
} from "./experienceReview";
import { isCollaborationArtifactFresh } from "./collaboration";
import type { Snapshot } from "./types";

export async function collectExperienceReviews(snapshot: Snapshot) {
  const collab = snapshot.collaboration;
  if (!collab) return;
  const validEvidenceIds: string[] = [];
  for (const task of Object.values(collab.tasks)) {
    if (
      !task.acceptedArtifactId ||
      !isCollaborationArtifactFresh(snapshot, task.acceptedArtifactId)
    )
      continue;
    const facts = experienceReviewFacts(snapshot, task);
    if (!facts.length) continue;
    const entries = await listExperiences({ projectId: snapshot.project.id });
    for (const fact of facts) {
      const evidence = { id: fact.id, quote: fact.quote };
      validEvidenceIds.push(fact.id);
      const matches = entries.filter(
        (row) =>
          !row.sourceOnly &&
          row.status !== "withdrawn" &&
          sameExperienceAction(fact.criterion, row.text),
      );
      if (matches.length > 1) continue;
      let experienceId: string | undefined = matches[0]?.id;
      if (fact.status === "recurrence" && !experienceId) {
        const saved = await captureExperience({
          text: fact.criterion,
          mode: "revision",
          context: { title: fact.title, evidence },
          source: {
            kind: "task",
            id: fact.id,
            title: fact.title,
            quote: fact.quote,
            projectId: fact.projectId,
            taskId: fact.taskId,
          },
        });
        experienceId = saved.experienceId;
      }
      if (experienceId)
        await recordExperienceOutcome({
          experienceId,
          taskId: fact.taskId,
          projectId: fact.projectId,
          status: fact.status,
          evidence,
          at: fact.at,
        });
    }
  }
  await reconcileReviewEvidence(snapshot.project.id, validEvidenceIds);
}

async function recordReportedOmission(
  text: string,
  source: { id: string; projectId?: string; taskId: string },
) {
  const action = reportedOmission(text);
  if (!action) return;
  const entries = await listExperiences({ projectId: source.projectId });
  const matches = entries.filter(
    (row) =>
      !row.sourceOnly && row.status !== "withdrawn" && matchesReportedAction(action, row.text),
  );
  if (matches.length === 1)
    await recordExperienceOutcome({
      experienceId: matches[0].id,
      taskId: source.taskId,
      projectId: source.projectId,
      status: "recurrence",
      evidence: { id: source.id, quote: text },
    });
}

export async function captureSpokenExperience(
  input: Parameters<typeof captureExperience>[0],
  independentTask?: string,
) {
  const result = await captureExperience(input);
  const taskId = independentTask ?? input.source.taskId;
  if (input.mode === "instruction" && taskId)
    await recordReportedOmission(input.text, {
      id: input.source.id,
      projectId: input.source.projectId,
      taskId,
    });
  return result;
}
