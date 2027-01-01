import { changedLines, countOpen } from "../../data/ideas";
import type { IdeaPlan } from "../../data/types";
import { useWorkdeck } from "../../state/WorkdeckContext";
import { Icon } from "../ui/Icon";

/** 方案记录展示关键决定和修订，执行进度由同一任务的 OrchestrationBlock 展示。 */
export function IdeaBlock({ taskId, plan }: { taskId: string; plan: IdeaPlan }) {
  const { openWorkspace } = useWorkdeck();
  const doc = plan.adopted?.doc ?? plan.draft;
  const decisions = (doc.sections.find((s) => s.id === "s-fixed")?.lines ?? []).filter((l) => l.state === "fixed").map((l) => l.text);
  const pending = !!plan.adopted && changedLines(plan.adopted.doc, plan.draft).size > 0;

  return (
    <div className="qd-idea">
      <p className="qd-idea-line">
        <Icon name="message" size={14} />
        <span>
          方案 · 草稿 v{plan.draftVersion} · {countOpen(plan.draft)} 项待定
          {plan.adopted ? ` · 已采用 v${plan.adopted.version}` : ""}
        </span>
        <button type="button" className="qd-link" onClick={() => openWorkspace(taskId, { view: "plan" })}>
          查看方案
        </button>
      </p>
      {decisions.length > 0 && <p className="qd-idea-decisions">{decisions.slice(0, 4).join(" · ")}</p>}
      {pending && <p className="qd-idea-warn">此修订尚未应用到任务</p>}
    </div>
  );
}
