import { blobFromBytes } from '../../data/blobFromBytes';
import { ModalDialog } from '../ui/ModalDialog';
import { TaskIcon } from "../ui/TaskIcon";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OutputAttachment, SaveTaskOutputInput, TaskOutput } from "../../data/types";
import { useWorkdeck } from "../../state/WorkdeckContext";
import { fileSize, readOutputPreview, removeOutputFile, saveOutputFile } from "../../data/outputFiles";
import { Icon } from "../ui/Icon";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { taskInputClipboardFiles } from "../../data/taskInput";
import { TaskDispositionButton } from "../projects/TaskDispositionButton";
import { confirmedDeliveryReply } from "../../data/relayReply";
import { projectSubmissionBlock, taskReviewFollowUp } from "../../data/projections/projectTaskDeliveries";
import { ProjectOutputSources } from "./ProjectOutputSources";
import "./outputs.css";
import { currentDeliverySlots, type DeliveryItemInput } from "../../data/deliveryContract";
import { taskKey, type CollaborationArtifact } from "../../data/collaboration";
import {
  OutputDeliveryFields,
  type OutputDeliveryDraft,
  type PendingOutputFile,
} from "./OutputDeliveryFields";

function OutputImageThumbnail({ projectId, outputId, file }: {
  projectId: string;
  outputId?: string;
  file: File | OutputAttachment;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    const show = (blob: Blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    };
    // Load saved bytes only for visible attachments, through their owning output.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (file instanceof File) show(file);
      else if (outputId) {
        void readOutputPreview(projectId, outputId, file).then(preview => {
          if (preview.kind === "image") show(blobFromBytes(preview.bytes, preview.mime));
        }).catch(() => { /* The attachment name remains available when preview fails. */ });
      }
    });
    if (element.current) observer.observe(element.current);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [projectId, outputId, file]);
  return <span className="qd-output-thumb" ref={element}>{src && <img src={src} alt={file.name} />}</span>;
}

const supportsImageThumbnail = (type: string) => /^image\/(?:png|jpeg|webp|gif)$/i.test(type);

export function OutputDialog({
  taskId,
  itemId,
  output: initialOutput,
  revision: suppliedRevision,
  projectId,
  onClose,
}: {
  taskId: string;
  itemId?: string | null;
  output?: TaskOutput;
  revision?: CollaborationArtifact;
  projectId?: string;
  onClose: () => void;
}) {
  const { snap, api, toast, refreshProjects } = useWorkdeck();
  const fieldId = useId();
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const project = useRef(snap.project.id);
  project.current = snap.project.id;
  const initialProject = useRef(snap.project.id).current;
  const [output] = useState(initialOutput);
  const blocked = projectId && projectSubmissionBlock(snap, taskId, itemId);
  const item = itemId ? snap.orchestrations?.[taskId]?.items[itemId] : null;
  const taskTitle = item?.title ?? snap.tasks[taskId]?.title ?? "";
  const [decision] = useState(() => projectId ? taskReviewFollowUp(snap, taskId, itemId) : undefined);
  const returned = !output && !suppliedRevision && decision?.kind === "returned" && decision.editable ? decision : undefined;
  const previous = decision?.kind === "previous" && suppliedRevision?.id === decision.artifact.id;
  const revision = suppliedRevision ?? returned?.artifact;
  const priorOutput = revision?.outputId ? snap.outputs?.[revision.outputId] : undefined;
  const source = output ?? priorOutput;
  const [title, setTitle] = useState(output?.title ?? revision?.title ?? taskTitle);
  const [body, setBody] = useState(output?.body ?? revision?.body ?? "");
  const [linksText, setLinksText] = useState(
    (source?.links ?? revision?.links ?? []).map((link) => `${link.label} | ${link.url}`).join("\n"),
  );
  const [attachments, setAttachments] = useState<OutputAttachment[]>(source?.attachments ?? revision?.attachments ?? []);
  const [files, setFiles] = useState<PendingOutputFile[]>([]);
  const key = taskKey(taskId, itemId);
  const currentRevision = snap.collaboration?.tasks[key]?.specRevision;
  const [initialRevision] = useState(currentRevision);
  const requirementsChanged = currentRevision !== initialRevision;
  const currentSlots = currentDeliverySlots(snap, key).filter(
    (slot) => slot.contract,
  );
  const [slots] = useState(() => structuredClone(currentSlots));
  const initialSignature = useRef(
    JSON.stringify(slots.map((slot) => [slot.id, slot.contract!.revision])),
  ).current;
  const contractChanged =
    initialSignature !==
    JSON.stringify(currentSlots.map((slot) => [slot.id, slot.contract!.revision]));
  const [deliveryDrafts, setDeliveryDrafts] = useState<Record<string, OutputDeliveryDraft>>(() => {
    const prior =
      (output as (TaskOutput & { deliveryItems?: DeliveryItemInput[] }) | undefined)
        ?.deliveryItems ??
      [...(snap.collaboration?.artifacts ?? [])]
        .reverse()
        .find((artifact) => !!output?.id && artifact.outputId === output.id)?.deliveryReceipts ??
      revision?.deliveryReceipts ??
      [];
    return Object.fromEntries(
      slots.map((slot) => {
        const item = prior.find(
          (item) => item.slotId === slot.id && item.contractRevision === slot.contract!.revision,
        );
        return [
          slot.id,
          { body: item?.body ?? "", attachmentKey: item?.attachmentId ?? "" },
        ];
      }),
    );
  });
  const changeDelivery = (slotId: string, patch: Partial<OutputDeliveryDraft>) => {
    setDeliveryDrafts((value) => ({ ...value, [slotId]: { ...value[slotId], ...patch } }));
  };
  const addFiles = (incoming: File[], slotId?: string) => {
    if (incoming.some((file) => file.size > 25 * 1024 * 1024)) {
      setError("每个文件最多 25 MB");
      return;
    }
    const slot = slots.find((slot) => slot.id === slotId);
    if (
      slot &&
      incoming.some(
        (file) =>
          slot.contract!.format !== "any" &&
          file.name.split(".").at(-1)?.toLowerCase() !== slot.contract!.format,
      )
    ) {
      setError(`${slot.title}需要 ${slot.contract!.format.toUpperCase()} 文件`);
      return;
    }
    const pending = incoming.map((file) => ({ id: `pending:${crypto.randomUUID()}`, file }));
    setFiles((value) => [...value, ...pending]);
    setError("");
    if (slot && pending[0]) changeDelivery(slot.id, { attachmentKey: pending[0].id });
  };
  const removeFile = (fileId: string) => {
    setAttachments((value) => value.filter((file) => file.id !== fileId));
    setFiles((value) => value.filter((file) => file.id !== fileId));
    setDeliveryDrafts((value) =>
      Object.fromEntries(
        Object.entries(value).map(([id, draft]) => [
          id,
          draft.attachmentKey === fileId ? { ...draft, attachmentKey: "" } : draft,
        ]),
      ),
    );
  };
  const hasDelivery = (slot: (typeof slots)[number]) =>
    slot.contract!.kind === "text"
      ? !!deliveryDrafts[slot.id]?.body.trim()
      : !!deliveryDrafts[slot.id]?.attachmentKey;
  const canSave = !!title.trim() && !!(body.trim() || linksText.trim() || attachments.length || files.length || slots.some(hasDelivery));
  const [saving, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const busy = saving || reading;
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [initial] = useState(() => ({ title, body, linksText, attachments, deliveryDrafts }));
  function dismiss() {
    if (busy) return;
    if (projectId && (title !== initial.title || body !== initial.body || linksText !== initial.linksText ||
        files.length || attachments.length !== initial.attachments.length ||
        slots.some(({ id }) => deliveryDrafts[id].body !== initial.deliveryDrafts[id].body ||
          deliveryDrafts[id].attachmentKey !== initial.deliveryDrafts[id].attachmentKey))) {
      setConfirmDiscard(true);
    } else onClose();
  }
  const reply = projectId === snap.project.id && !blocked && !requirementsChanged && !contractChanged &&
    !output && !revision && !slots.length && !body.trim() ? confirmedDeliveryReply(snap, taskId, itemId) : undefined;
  useEffect(() => {
    alive.current = true;
    const field = bodyField.current;
    if (field) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    }
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (snap.project.id !== initialProject || (projectId && projectId !== initialProject)) onClose();
  }, [snap.project.id]);
  const attachOriginal = async (source: Promise<File>) => {
    setReading(true);
    setError("");
    try {
      const file = await source;
      if (!alive.current || project.current !== initialProject) return;
      if (files.some(row => row.file.name === file.name && row.file.size === file.size) ||
          attachments.some(row => row.name === file.name && row.size === file.size)) {
        throw Error("已有同名同大小的附件。如需替换，请先移除旧附件。");
      }
      addFiles([file]);
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : "未能读取项目原件");
    } finally {
      if (alive.current) setReading(false);
    }
  };
  const refresh = () => void refreshProjects().catch(() => toast("已保存，请重新打开项目查看最新成果"));
  const save = async (status: "draft" | "published") => {
    if (busy) return;
    const created: OutputAttachment[] = [];
    setError("");
    setBusy(true);
    try {
      if (!title.trim()) throw new Error("请填写成果标题");
      if (previous && (requirementsChanged || taskReviewFollowUp(snap, taskId, itemId)?.review.id !== decision.review.id))
        throw new Error("任务要求或修改意见已变化，请重新打开后核对");
      if (status === "published" && contractChanged)
        throw new Error("交付清单已更新，请关闭后重新打开，核对当前要求再提交");
      const links = linksText
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => {
          const parts = line.split("|");
          const raw = parts.at(-1)!.trim();
          let url: URL;
          try {
            url = new URL(raw);
          } catch {
            throw new Error(`链接格式不正确：${raw}`);
          }
          if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
            throw new Error("链接需要使用 http 或 https 地址");
          return {
            label: parts.length > 1 ? parts.slice(0, -1).join("|").trim() : url.hostname,
            url: url.href,
          };
        });
      if (
        !body.trim() &&
        !links.length &&
        !attachments.length &&
        !files.length &&
        !slots.some(hasDelivery)
      )
        throw new Error("写下结果，或添加链接、文件");
      const uploaded = new Map<string, string>();
      for (const { id, file } of files) {
        const saved = await saveOutputFile(initialProject, file);
        created.push(saved);
        uploaded.set(id, saved.id);
      }
      if (!alive.current || project.current !== initialProject)
        throw new Error("项目已切换，请在原项目重新提交");
      const deliveryItems: DeliveryItemInput[] = slots.filter(hasDelivery).map((slot) => ({
        slotId: slot.id,
        contractRevision: slot.contract!.revision,
        ...(slot.contract!.kind === "text"
          ? { body: deliveryDrafts[slot.id].body.trim() }
          : {
              attachmentId:
                uploaded.get(deliveryDrafts[slot.id].attachmentKey) ??
                deliveryDrafts[slot.id].attachmentKey,
            }),
      }));
      const summary =
        body.trim() ||
        deliveryItems
          .map((item) => {
            const slot = slots.find((slot) => slot.id === item.slotId)!;
            return `${slot.title}\n${item.body ?? [...attachments, ...created].find((file) => file.id === item.attachmentId)?.name ?? ""}`;
          })
          .join("\n\n");
      const input: SaveTaskOutputInput = {
        projectId: initialProject,
        ...(projectId ? { requireIdle: true } : {}),
        ...(returned ? { returnedArtifactId: returned.artifact.id } : {}),
        ...(output?.status === "draft" ? { draftUpdatedAt: output.updatedAt } : {}),
        id: output?.status === "draft" ? output.id : undefined,
        taskId,
        workItemId: itemId ?? null,
        title: title.trim(),
        body: summary,
        links,
        attachments: [...attachments, ...created],
        status,
        ...(status === "published" ? { taskSpecRevision: initialRevision } : {}),
        ...(slots.length ? { deliveryItems } : {}),
      };
      const result = await api.saveTaskOutput(input);
      if (!result.ok) throw new Error(result.message ?? "成果未保存");
      created.length = 0;
      refresh();
      const removed =
        (output?.status === "draft" ? output.attachments : undefined)?.filter(
          (file) =>
            !attachments.some((saved) => saved.id === file.id) &&
            !snap.collaboration?.artifacts.some((artifact) =>
              artifact.attachments?.some((saved) => saved.id === file.id),
            ),
        ) ?? [];
      await Promise.all(
        removed.map((file) => removeOutputFile(initialProject, file.id).catch(() => {})),
      );
      toast(result.message || (status === "draft" ? "草稿已保存" : "候选成果已提交"));
      onClose();
    } catch (e) {
      await Promise.all(
        created.map((file) => removeOutputFile(initialProject, file.id).catch(() => {})),
      );
      if (alive.current) setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const remove = async () => {
    if (output?.status !== "draft" || busy) return;
    setBusy(true);
    setDeleteError("");
    try {
      const result = await api.deleteTaskOutput(output.id, output.updatedAt);
      if (!result.ok) throw new Error(result.message ?? "删除失败");
      await Promise.all(
        (output.attachments ?? [])
          .filter(
            (file) =>
              !snap.collaboration?.artifacts.some((artifact) =>
                artifact.attachments?.some((saved) => saved.id === file.id),
              ),
          )
          .map((file) => removeOutputFile(initialProject, file.id).catch(() => {})),
      );
      refresh();
      toast("成果已移除");
      onClose();
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "删除失败");
      setBusy(false);
    }
  };
  return createPortal(
    <>
    <ModalDialog className="qd-output-dialog" aria-labelledby={`${fieldId}-heading`}
      onDismiss={dismiss} busy={busy}
      onPaste={(event) => {
        const incoming = taskInputClipboardFiles(event.clipboardData);
        if (!incoming.length) return;
        event.stopPropagation();
        // A single clipboard item can carry both an image and a caption. Let the
        // editable field insert plain text at its native selection in that case.
        const textField = event.target instanceof HTMLTextAreaElement ||
          (event.target instanceof HTMLInputElement && event.target.type === "text");
        if (busy || !textField || !event.clipboardData.getData("text/plain")) event.preventDefault();
        if (!busy) addFiles(incoming);
      }}>
      <header>
        <div>
          <p className="qd-task-name">
            <TaskIcon snapshot={snap} taskId={taskId} workItemId={itemId ?? undefined} size={18} />
            <span>{taskTitle}</span>
          </p>
          <h2 id={`${fieldId}-heading`}>{revision ? "修改交付" : output ? "编辑成果" : "提交候选成果"}</h2>
        </div>
        <button data-qd-dismiss
          type="button"
          className="qd-icon-btn"
          aria-label="关闭成果编辑"
          disabled={busy}
          onClick={dismiss}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="qd-output-editor">
        {blocked && <div className="qd-returned-version">
          <strong>{blocked}</strong>
          {!itemId && <TaskDispositionButton snapshot={snap} taskId={taskId} action="reopen" disabled={busy} />}
        </div>}
        {decision && decision.kind !== "accepted" && <div className="qd-returned-version">
          <strong>{decision.kind === "previous"
            ? `v${decision.artifact.version} 退回后要求已更新，请按新要求核对`
            : `v${decision.artifact.version} 已退回 · 提交后生成新版本`}</strong>
          {decision.review.note && <p>{decision.review.note}</p>}
        </div>}
        <div className="qd-output-field">
          <label htmlFor={`${fieldId}-title`}>成果标题</label>
          <input
            id={`${fieldId}-title`}
            disabled={busy}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            maxLength={180}
            placeholder="为这份成果起个名字"
          />
        </div>
        <ProjectOutputSources snapshot={snap} busy={busy} attach={source => void attachOriginal(source)}
          append={(name, content) => {
            if (body.includes(content.trim())) return setError("已包含这份成果笔记的正文");
            setError("");
            setBody(body.trim() ? body.trimEnd() + "\n\n" + content : content);
            if (title === taskTitle && !body.trim()) setTitle(name.slice(0, 180));
            bodyField.current?.focus();
          }} />
        <div className="qd-output-field">
          <div className="qd-output-file-heading">
            <label htmlFor={`${fieldId}-body`}>{slots.length ? "交付说明（选填）" : "结果内容"}</label>
            {reply && <button type="button" className="qd-btn ghost small" disabled={busy} onClick={() => {
              setBody(reply.reply);
              setError("");
              bodyField.current?.focus();
            }}><Icon name="document" size={14}/>使用已确认回复</button>}
          </div>
          <textarea
            id={`${fieldId}-body`}
            ref={bodyField}
            rows={slots.length ? 2 : 7}
            disabled={busy}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
            }}
            placeholder="写下结果，或在这里粘贴截图…"
          />
        </div>
        <div className="qd-output-file-heading">
          <label className="qd-btn ghost small">
            <Icon name="plus" size={14} />
            添加文件
            <input
              type="file"
              multiple
              className="qd-sr-only"
              disabled={busy}
              onChange={(event) => {
                addFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
          </label>
          <small>可直接粘贴截图 · 每个文件最多 25 MB</small>
        </div>
        <ul className="qd-output-files" aria-label="交付附件" aria-live="polite">
          {attachments.map((file) => (
            <li key={file.id}>
              {source && supportsImageThumbnail(file.type) && <OutputImageThumbnail projectId={initialProject} outputId={source.id} file={file} />}
              <span>
                {file.name}
                <small>{fileSize(file.size)}</small>
              </span>
              <button
                type="button"
                aria-label={`移除 ${file.name}`}
                disabled={busy}
                onClick={() => removeFile(file.id)}
              >
                <Icon name="close" size={13} />
              </button>
            </li>
          ))}
          {files.map(({ id, file }) => (
            <li key={id}>
              {supportsImageThumbnail(file.type) && <OutputImageThumbnail projectId={initialProject} file={file} />}
              <span>
                {file.name}
                <small>{fileSize(file.size)}</small>
              </span>
              <button
                type="button"
                disabled={busy}
                aria-label={`移除 ${file.name}`}
                onClick={() => removeFile(id)}
              >
                <Icon name="close" size={13} />
              </button>
            </li>
          ))}
        </ul>
        {slots.length > 0 && (
          <OutputDeliveryFields
            slots={slots}
            drafts={deliveryDrafts}
            attachments={attachments}
            files={files}
            disabled={busy}
            onChange={changeDelivery}
            onUpload={addFiles}
          />
        )}
        <details open={!!linksText}>
          <summary>添加链接</summary>
          <label className="qd-sr-only" htmlFor={`${fieldId}-links`}>
            成果链接
          </label>
          <textarea
            id={`${fieldId}-links`}
            rows={2}
            disabled={busy}
            value={linksText}
            onChange={(e) => {
              setLinksText(e.target.value);
            }}
            placeholder="每行一条：名称 | https://…"
          />
        </details>
        {requirementsChanged && (
          <p className="qd-output-error" role="alert">任务要求已更新。可先存草稿，重新打开后按新要求提交。</p>
        )}
        {contractChanged && (
          <p className="qd-output-error" role="alert">
            交付清单已更新。你可以保留草稿，重新打开后核对当前要求。
          </p>
        )}
        {error && (
          <p className="qd-output-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        {output?.status === "draft" && (
          <button
            type="button"
            className="qd-output-delete"
            disabled={busy}
            onClick={() => { setDeleteError(""); setConfirmDelete(true); }}
          >
            移除
          </button>
        )}
        <div>
          <button
            type="button"
            className="qd-btn ghost small"
            disabled={busy || !canSave}
            onClick={() => void save("draft")}
          >
            存草稿
          </button>
          <button
            type="button"
            className="qd-btn primary small"
            disabled={busy || !canSave || !!blocked || contractChanged || requirementsChanged}
            onClick={() => void save("published")}
          >
            {reading ? "读取中…" : saving ? "保存中…" : "提交待验收"}
          </button>
        </div>
      </footer>
    </ModalDialog>
    {confirmDiscard && <ConfirmDialog destructive="discard" title="放弃成果修改？" confirmLabel="放弃修改"
      text="未保存的修改会丢失。你可以取消并存为草稿。"
      onClose={() => setConfirmDiscard(false)} onConfirm={onClose} />}
    {confirmDelete && output?.status === "draft" && (
      <ConfirmDialog
        destructive
        title="删除成果草稿？"
        subject={output.title}
        text="这份成果草稿将从任务中移除。"
        confirmLabel={busy ? "删除中…" : "删除"}
        busy={busy}
        error={deleteError}
        onConfirm={() => void remove()}
        onClose={() => setConfirmDelete(false)}
      />
    )}
    </>,
    document.body,
  );
}

export function TaskOutputButton({
  taskId,
  itemId,
  compact = false,
  disabled = false,
  reviewId,
  revision,
  projectId,
}: {
  taskId: string;
  itemId?: string | null;
  compact?: boolean;
  disabled?: boolean;
  reviewId?: string;
  revision?: CollaborationArtifact;
  projectId?: string;
}) {
  const { snap, api, switchProject, toast } = useWorkdeck();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  // Reading a linked task must never switch projects. Only the explicit edit action may do so.
  if (projectId && projectId !== snap.project.id) {
    if (!reviewId) return null;
    const resume = async () => {
      setSwitching(true);
      try {
        if (!await switchProject(projectId)) return;
        const current = await api.load();
        if (current.project.id !== projectId || taskReviewFollowUp(current, taskId, itemId)?.review.id !== reviewId) {
          toast("任务已变化，请核对最新成果后再改稿。", "info");
          return;
        }
        setOpen(true);
      } catch {
        toast("无法打开原项目的成果，请稍后重试。", "error");
      } finally {
        setSwitching(false);
      }
    };
    return <button type="button" className="qd-btn ghost small" disabled={disabled || switching} onClick={resume}>
      <Icon name="pencil" size={13}/>{switching ? "正在切换项目…" : "切换到原项目改稿"}
    </button>;
  }
  const task = snap.collaboration?.tasks[taskKey(taskId, itemId)];
  if (projectId && (!snap.tasks[taskId] || task?.activeRunId || task?.status === "in_review")) return null;
  if (task?.archived || task?.status === "done" || task?.status === "cancelled") return null;
  const draft = Object.values(snap.outputs ?? {}).find(
    (output) =>
      output.taskId === taskId &&
      (output.workItemId ?? null) === (itemId ?? null) &&
      output.status === "draft",
  );
  const decision = projectId && !draft && !revision ? taskReviewFollowUp(snap, taskId, itemId) : undefined;
  const returned = decision?.kind === "returned" && decision.editable;
  const previous = decision?.kind === "previous" && decision.editable && decision.review.id === reviewId ? decision.artifact : undefined;
  return (
    <>
      <button
        type="button"
        disabled={disabled || switching}
        className={revision ? "qd-btn primary small" : compact ? "qd-text-btn qd-task-entry" : "qd-btn ghost small"}
        onClick={() => setOpen(true)}
      >
        <Icon name="pencil" size={13} />
        {revision ? "修改交付" : draft ? "继续成果草稿" : previous ? `用 v${previous.version} 改稿` : returned ? "修改成果" : projectId ? "提交成果" : "提交候选成果"}
      </button>
      {open && (
        <OutputDialog
          key={`${snap.project.id}:${taskId}:${itemId}`}
          taskId={taskId}
          itemId={itemId}
          output={draft}
          projectId={projectId}
          revision={revision ?? previous}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
