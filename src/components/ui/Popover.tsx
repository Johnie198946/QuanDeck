import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

/** 轻量弹出层：点击外部或 Esc 关闭，焦点回到触发点。 */
export function Popover({
  open,
  onClose,
  children,
  align = "right",
  className = "",
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose 每次渲染都是新函数；放进 ref，避免数据刷新时重跑 effect、抢走焦点或误判触发点
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const panel = ref.current!;
    const owner = panel.closest('dialog');
    const belongsHere = (target: EventTarget | null) =>
      target instanceof Element && target.closest('dialog') === owner;
    const onClose = () => closeRef.current();
    const onDown = (e: MouseEvent) => {
      if (
        belongsHere(e.target) &&
        !panel.contains(e.target as Node) &&
        !trigger?.contains(e.target as Node)
      )
        onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing && belongsHere(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        trigger?.focus({preventScroll:true});
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    const pending = requestAnimationFrame(() => {
      if (!panel.contains(document.activeElement) && belongsHere(document.activeElement)) {
        panel.querySelector<HTMLElement>('button:enabled,input:enabled,select:enabled')?.focus({preventScroll:true});
      }
    });
    return () => {
      cancelAnimationFrame(pending);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={`qd-popover align-${align} ${className}`}
    >
      {children}
    </div>
  );
}
