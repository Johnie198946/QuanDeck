import { useEffect, useRef, useState } from "react";
import { undoExperience } from "../../src/data/experienceStore";
import "./experience-feedback.css";

export function ExperienceSavedNotice({
  receiptId,
  label,
  dismiss,
}: {
  receiptId: string;
  label: string;
  dismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remaining = useRef(4000),
    close = useRef(dismiss);
  close.current = dismiss;
  useEffect(() => {
    if (hovered || focused || busy || error) return;
    const start = performance.now(),
      timer = window.setTimeout(() => close.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - start));
    };
  }, [hovered, focused, busy, error]);
  async function undo() {
    setBusy(true);
    try {
      const undone = await undoExperience(receiptId);
      if (!undone) {
        setError("经验已变化");
        setBusy(false);
        return;
      }
      dismiss();
    } catch {
      setError("撤销失败，请重试");
      setBusy(false);
    }
  }
  return (
    <span
      className="qr-experience-saved"
      data-pending={busy || !!error || undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => setFocused(e.currentTarget.contains(e.relatedTarget))}
    >
      <span role="status">
        {error || (
          <>
            <span aria-hidden="true">✓ </span>
            {label}
          </>
        )}
      </span>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={() => void undo()} disabled={busy}>
        {busy ? "撤销中" : "撤销"}
      </button>
    </span>
  );
}
