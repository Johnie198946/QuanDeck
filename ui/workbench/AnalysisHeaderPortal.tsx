import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const AnalysisHeaderTarget = createContext<HTMLElement | null | undefined>(undefined);

/** Render the original note actions, including the reader dialog, exactly once. */
export function AnalysisHeaderPortal({ children }: {children: ReactNode}) {
  const target = useContext(AnalysisHeaderTarget);
  if (target === undefined) return children;
  return target ? createPortal(children, target) : null;
}
