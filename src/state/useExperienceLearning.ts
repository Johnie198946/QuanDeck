import { isCollaborationArtifactFresh } from "../data/collaboration";
import { useEffect, useRef } from "react";
import { collectExperienceReviews } from "../data/experienceEvidence";
import { syncExperiences } from "../data/experienceStore";
import type { Snapshot } from "../data/types";

export function useExperienceLearning(projects: Snapshot[]) {
  const current = useRef(projects),
    processed = useRef(new Map<string, string>()),
    running = useRef(false),
    pending = useRef(false);
  current.current = projects;
  const refresh = useRef(async () => {
    pending.current = true;
    if (running.current) return;
    running.current = true;
    try {
      while (pending.current) {
        pending.current = false;
        for (const snapshot of current.current) {
          const c = snapshot.collaboration;
          if (!c) continue;
          const signature = [
            c.reviews.at(-1)?.id,
            c.reviews.length,
            ...Object.values(c.tasks).map((t) =>
              [
                t.key,
                t.acceptedArtifactId,
                t.requiresRevalidation,
                t.archived,
                t.status,
                t.acceptedArtifactId &&
                  isCollaborationArtifactFresh(snapshot, t.acceptedArtifactId),
              ].join(":"),
            ),
          ].join("/");
          if (processed.current.get(snapshot.project.id) === signature) continue;
          await collectExperienceReviews(snapshot);
          processed.current.set(snapshot.project.id, signature);
        }
        await syncExperiences();
      }
    } finally {
      running.current = false;
    }
  });
  useEffect(() => {
    void refresh.current().catch((err) => console.warn("经验归并将在下次检查时重试", err));
  }, [projects]);
  useEffect(() => {
    const check = () => {
      if (!document.hidden)
        void refresh.current().catch((err) => console.warn("经验归并将在下次检查时重试", err));
    };
    let timer = 0;
    function nextDay() {
      const midnight = new Date();
      midnight.setHours(24, 0, 1, 0);
      timer = window.setTimeout(() => {
        check();
        nextDay();
      }, midnight.getTime() - Date.now());
    }
    nextDay();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}
