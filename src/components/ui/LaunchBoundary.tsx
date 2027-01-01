import { createContext, useContext, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { LaunchScreen, type LaunchProps } from './LaunchScreen';
import { finishEarlyLaunch } from './launchField';
import { effectsReduced, useReducedEffects } from './useReducedEffects';

const INTRO_MS = 4000;
const FADE_MS = 185;
type Stage = (LaunchProps & { ready?: boolean }) | null;
const LaunchContext = createContext<Dispatch<SetStateAction<Stage>> | null>(null);
const LaunchComplete = createContext(false);
export const useLaunchComplete = () => useContext(LaunchComplete);

// The prerendered artwork is already on screen while desktop bootstrap runs.
// Count that time towards the intro, including the final crossfade.
function IntroClock({ failed, setPlaying }: { failed: boolean; setPlaying: (playing: boolean) => void }) {
  const reduced = useReducedEffects();
  useLayoutEffect(() => {
    const end = () => setPlaying(false);
    const firstPaint = performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime;
    const elapsed = firstPaint === undefined ? 0 : performance.now() - firstPaint;
    const remaining = INTRO_MS - FADE_MS - elapsed;
    if (failed || reduced || document.hidden || remaining <= 0) return end();
    const timer = window.setTimeout(end, remaining);
    const skip = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      end();
    };
    document.addEventListener('visibilitychange', end);
    window.addEventListener('keydown', skip, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', end);
      window.removeEventListener('keydown', skip, true);
    };
  }, [failed, reduced, setPlaying]);
  return null;
}

// Hydrate the same artwork that was visible before the application loaded.
// Changing the data source or the pending view must not restart its clock.
export function LaunchBoundary({ children, mainWindow }: { children: ReactNode; mainWindow: boolean }) {
  // Only the launch screen was rendered by Vite. Mount the client-only
  // stores and IPC listeners after it has been adopted, before the next paint.
  const [hydrated, setHydrated] = useState(false);
  const [stage, setStage] = useState<Stage>({});
  const [playing, setPlaying] = useState(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return mainWindow && (!navigation || navigation.type === 'navigate') && !document.hidden && !effectsReduced();
  });
  useLayoutEffect(() => {
    if (!finishEarlyLaunch()) setPlaying(false);
    setHydrated(true);
  }, []);
  const exiting = stage?.ready && !playing;
  const screen = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!stage || !exiting) return;
    const dismiss = () => setStage(current => current === stage ? null : current);
    const node = screen.current;
    if (!node?.animate || document.hidden || effectsReduced() || stage.error) {
      dismiss();
      return;
    }
    // Keep the compositor running through the dashboard's first layout.
    // Reading getAnimations() here would force layout before the next paint.
    const exit = node.animate([{ opacity: 1 }, { opacity: 0 }], {
      id: 'qd-boot-out', duration: FADE_MS, easing: 'ease-in-out', fill: 'forwards',
    });
    void exit.finished.then(dismiss, dismiss);
    return () => exit.cancel();
  }, [stage, exiting]);
  return <LaunchContext.Provider value={setStage}>
    {stage && <LaunchScreen ref={screen} {...stage} exiting={exiting}/>}
    {hydrated && playing && <IntroClock failed={!!stage?.error} setPlaying={setPlaying}/>}
    {/* Mount IPC listeners and load the dashboard now, but keep focus behind the artwork out of reach. */}
    {hydrated && <LaunchComplete.Provider value={!stage}>
      {mainWindow ? <div style={{display:'contents'}} inert={playing}>{children}</div> : children}
    </LaunchComplete.Provider>}
  </LaunchContext.Provider>;
}

// Only the current fallback owns the status. React runs the previous cleanup
// before the next layout effect, including during Strict Mode's extra mount.
export function LaunchStatus({ label, error, onRetry }: LaunchProps) {
  const setStage = useContext(LaunchContext);
  useLayoutEffect(() => {
    if (!setStage) return;
    setStage({ label, error, onRetry });
    return () => setStage(current => current && { ...current, ready: true });
  }, [setStage, label, error, onRetry]);
  return setStage ? null : <LaunchScreen label={label} error={error} onRetry={onRetry}/>;
}
