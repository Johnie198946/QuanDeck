import {useTaskAgents} from '../projects/useTaskAgents';
import { useState } from "react";
import { useWorkdeck } from "../../state/WorkdeckContext";
import { Icon } from "../ui/Icon";
import { AUTO_AGENT, TaskAgentPicker } from "../projects/TaskAgentPicker";
import type { AgentId } from "../../data/types";

/** Changing the selection never converts text or sends a task. */
export function DispatchButton({
  onDispatch,
  initialAgent,
  label,
  busy = false,
  showLabel = false,
}: {
  onDispatch: (choice: AgentId) => void;
  initialAgent?: AgentId;
  label: string;
  busy?: boolean;
  showLabel?: boolean;
}) {
  const { snap } = useWorkdeck();
  const {available,defaultId}=useTaskAgents(snap);
  const [choice, select] = useState(initialAgent || AUTO_AGENT);
  const id = choice === AUTO_AGENT ? defaultId : choice;
  if (!available.size) return null;
  const name = choice === AUTO_AGENT ? '自动派发' : available.get(id);

  return (
    <div className="qd-dispatch">
      <button
        type="button"
        className={showLabel ? "qd-plane qd-plane-labeled" : "qd-plane"}
        disabled={busy || !available.has(id)}
        onClick={() => onDispatch(choice)}
        aria-label={`${showLabel ? "直接执行 · " : ""}${label}：${name || "重新选择 Agent"}`}
        title={name}
      >
        <Icon name="plane" size={showLabel ? 15 : 18} />
        {showLabel && <span>直接执行</span>}
      </button>
      <TaskAgentPicker available={available} defaultId={defaultId} value={choice}
        change={select} label={label + "：选择委派目标"} busy={busy} />
    </div>
  );
}
