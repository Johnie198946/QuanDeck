import { createContext, useContext, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { LaunchScreen, type LaunchProps } from './LaunchScreen';
import { effectsReduced } from './useReducedEffects';

type Stage = (LaunchProps & { exiting?: boolean }) | null;
const LaunchContext = createContext<Dispatch<SetStateAction<Stage>> | null>(null);

// Hydrate the same artwork that was visible before the application loaded.
// Changing the data source or the pending view must not restart its clock.
export function LaunchBoundary({ children }: { children: ReactNode }) {
  // Only the launch screen was rendered by Vite. Mount the client-only
  // stores and IPC listeners after it has been adopted, before the next paint.
  const [hydrated, setHydrated] = useState(false);
  useLayoutEffect(() => setHydrated(true), []);
  const [stage, setStage] = useState<Stage>({});
  const screen = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!stage?.exiting) return;
    const dismiss = () => setStage(current => current === stage ? null : current);
    const node = screen.current;
    if (!node?.animate || document.hidden || effectsReduced() || stage.error) {
      dismiss();
      return;
    }
    // Keep the compositor running through the dashboard's first layout.
    // Reading getAnimations() here would force layout before the next paint.
    const exit = node.animate([{ opacity: 1 }, { opacity: 0 }], {
      id: 'qd-boot-out', duration: 185, easing: 'ease-in-out', fill: 'forwards',
    });
    void exit.finished.then(dismiss, dismiss);
    return () => exit.cancel();
  }, [stage]);
  return <LaunchContext.Provider value={setStage}>
    {stage && <LaunchScreen ref={screen} {...stage}/>}
    {hydrated && children}
  </LaunchContext.Provider>;
}

// Only the current fallback owns the status. React runs the previous cleanup
// before the next layout effect, including during Strict Mode's extra mount.
export function LaunchStatus({ label, error, onRetry }: LaunchProps) {
  const setStage = useContext(LaunchContext);
  useLayoutEffect(() => {
    if (!setStage) return;
    setStage({ label, error, onRetry });
    return () => setStage(current => current && { ...current, exiting: true });
  }, [setStage, label, error, onRetry]);
  return setStage ? null : <LaunchScreen label={label} error={error} onRetry={onRetry}/>;
}
