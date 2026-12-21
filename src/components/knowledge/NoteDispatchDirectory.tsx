import "./note-dispatch-directory.css";

export function NoteDispatchDirectory({
  folder,
  custom,
  canChoose,
  creating,
  busy,
  choose,
  reset,
}: {
  folder: string;
  custom: boolean;
  canChoose: boolean;
  creating: boolean;
  busy: boolean;
  choose: () => void;
  reset: () => void;
}) {
  return (
    <div
      className="qd-handoff-field qd-note-task-directory"
      role="group"
      aria-labelledby="qd-task-directory"
    >
      <span id="qd-task-directory">工作文件夹</span>
      <div className="qd-dispatch-directory">
        <span>{folder || "按项目名自动创建文件夹"}</span>
        {canChoose && (
          <button type="button" className="qd-destination-toggle" disabled={busy} onClick={choose}>
            {folder ? "更换文件夹" : "使用已有文件夹"}
          </button>
        )}
        {custom && (
          <button type="button" className="qd-destination-toggle" disabled={busy} onClick={reset}>
            {creating ? "恢复自动分配" : "使用项目目录"}
          </button>
        )}
      </div>
    </div>
  );
}
