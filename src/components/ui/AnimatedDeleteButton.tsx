import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useReducedEffects } from './useReducedEffects';
import {
  animate,
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useTransform,
  type Transition,
} from "motion/react";

const HINGE = "3px 6px";
const LID_OPEN = -35;
const WALL_TOP = 6;
const WALL_TOP_OPEN = 13.5;
const WALL_BASE = 20;

const TILE = 48;
const PANEL = 84;

const EASE = [0.32, 0.72, 0, 1] as const;
const EASE_LID = [0.34, 1.1, 0.64, 1] as const;

const WIDTH = { duration: 0.62, ease: EASE } as const;
const LID = { duration: 0.6, ease: EASE_LID } as const;
const WALL = { duration: 0.56, ease: EASE } as const;
const IN = { duration: 0.44, ease: EASE, delay: 0.14 } as const;
const OUT = { duration: 0.3, ease: EASE } as const;
const TAP = { duration: 0.2, ease: EASE } as const;
const SWAP = { duration: 0.14, ease: EASE } as const;
const SETTLE = { duration: 0.45, ease: EASE } as const;
const PRESS = {
  type: "spring",
  stiffness: 520,
  damping: 18,
  mass: 0.5,
} as const;
const INSTANT = { duration: 0 } as const;

const ICON = {
  viewBox: "0 0 24 24",
  fill: "none",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const panelMotion = {
  hidden: { opacity: 0, x: -6, transition: OUT },
  shown: { opacity: 1, x: 0, transition: { ...IN, staggerChildren: 0.07 } },
};

const circleMotion = {
  hidden: { opacity: 0, scale: 0.9, transition: OUT },
  shown: { opacity: 1, scale: 1, transition: IN },
};

function Circle({
  disabled, description,
  label,
  onClick,
  children,
}: {
  disabled: boolean;
  description?: string;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const reduced = useReducedEffects();

  return (
    <motion.div className="qh-delete-option" variants={reduced ? undefined : circleMotion}>
      <motion.button
        type="button"
        aria-label={label}
        aria-describedby={description}
        disabled={disabled}
        onClick={onClick}
        whileHover={reduced ? undefined : { scale: 1.03 }}
        whileTap={reduced ? undefined : { scale: 0.84 }}
        transition={PRESS}
        className="qh-delete-circle" data-qd-press="off"
      >
        <svg
          {...ICON}
          width="14"
          height="14"
          stroke="currentColor"
          strokeWidth="3.5"
        >
          {children}
        </svg>
      </motion.button>
    </motion.div>
  );
}

export type DeleteStatus = 'idle' | 'busy' | 'deleted' | 'kept';

export function AnimatedDeleteButton({ label, open, status, ready, description, onOpen, onConfirm, onCancel }: {
  label: string;
  open: boolean;
  status: DeleteStatus;
  ready: boolean;
  description?: string;
  onOpen: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduced = useReducedEffects();
  const trigger = useRef<HTMLButtonElement>(null);
  const timing = (transition: Transition) => (reduced ? INSTANT : transition);
  const disabled = status !== 'idle';
  useEffect(() => { trigger.current?.focus({preventScroll:true}); }, []);

  const top = useMotionValue(WALL_TOP);
  const wall = useTransform(top, (y) => WALL_BASE - y);
  const bin = useMotionTemplate`M19 ${top}v${wall}a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V${top}`;
  const settle = useMotionValue(1);

  useEffect(() => {
    const walls = animate(
      top,
      open ? WALL_TOP_OPEN : WALL_TOP,
      reduced ? INSTANT : WALL,
    );
    return () => walls.stop();
  }, [open, reduced, top]);

  useEffect(() => {
    if (status !== 'kept' || reduced) return;
    const nudge = animate(settle, [1, 0.86, 1], SETTLE);
    return () => nudge.stop();
  }, [status, reduced, settle]);

  return (
    <motion.div className="qh-delete-button" data-slot="delete-button"
      data-state={open ? 'open' : 'closed'} data-status={status}
      animate={{ width: open ? TILE + PANEL : TILE }}
      transition={timing(WIDTH)}
    >
      <motion.button ref={trigger} type="button" className="qh-delete-trigger" data-qd-press="off"
        aria-label={label} aria-expanded={open} aria-describedby={description}
        aria-busy={status === 'busy'} disabled={disabled}
        onClick={open ? onCancel : onOpen} whileTap={reduced ? undefined : { scale: 0.94 }} transition={timing(TAP)}>
        <AnimatePresence mode="wait" initial={false}>
          {status === "deleted" ? (
            <motion.svg
              key="done"
              {...ICON}
              width="20"
              height="20"
              stroke="var(--qh-confirm)"
              strokeWidth="2.5"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={timing(SWAP)}
            >
              <motion.path
                d="M4 12.5 9.5 18 20 7"
                initial={reduced ? undefined : { pathLength: 0 }}
                animate={reduced ? undefined : { pathLength: 1 }}
                transition={timing(SETTLE)}
              />
            </motion.svg>
          ) : (
            <motion.svg
              key="bin"
              {...ICON}
              width="20"
              height="20"
              stroke="currentColor"
              strokeWidth="2"
              style={{ overflow: "visible", scale: settle }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={timing(SWAP)}
            >
              <motion.path d={bin} />
              <motion.g
                style={{ transformBox: "view-box", transformOrigin: HINGE }}
                animate={{ rotate: open ? LID_OPEN : 0 }}
                transition={timing(LID)}
              >
                <path d="M3 6h18" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </motion.g>
            </motion.svg>
          )}
        </AnimatePresence>
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div key="panel" style={{ width: PANEL }} className="qh-delete-panel"
            variants={reduced ? undefined : panelMotion} initial="hidden" animate="shown" exit="hidden">
            <Circle label="确认删除" disabled={!ready || disabled} description={description} onClick={onConfirm}>
              <path d="M4 12.5 9.5 18 20 7" stroke="var(--qh-confirm)" />
            </Circle>
            <Circle label="取消删除" disabled={disabled} onClick={onCancel}>
              <path d="M6 6 18 18M18 6 6 18" />
            </Circle>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
