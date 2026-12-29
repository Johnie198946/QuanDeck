import type { Ref } from 'react';
import { QuanDeckMark } from '../brand/QuanDeckLogo';

// Also rendered into index.html by Vite. Keep this module independent of the
// workbench, browser APIs and data stores so it can paint before bootstrap.
function SignalCore() {
  return <span className="qd-signal-core" aria-hidden="true">
    <span className="qd-signal-orbit"/>
    <span className="qd-signal-pulse"/>
    <QuanDeckMark size={56}/>
  </span>;
}

export type LaunchProps = {
  label?: string;
  error?: string;
  onRetry?: () => void;
};

export function LaunchScreen({ label = '正在启动', error, onRetry, ref, exiting }: LaunchProps & {
  ref?: Ref<HTMLElement>;
  exiting?: boolean;
}) {
  return <main ref={ref} className="qd-launch" data-failed={error ? '' : undefined} inert={exiting}>
    <div className="qd-launch-scene">
      <div className="qd-launch-system">
        <div className="qd-signal-current" aria-hidden="true"/>
        <SignalCore/>
        {/* Chromium mirrors the OffscreenCanvas pixel dimensions to this
            placeholder before hydration. Only the worker owns its size. */}
        <canvas aria-hidden="true" className="qd-signal-field" suppressHydrationWarning/>
      </div>
      <div className="qd-launch-copy">
        <strong>QuanDeck</strong>
        {error ? <>
          <p role="alert">{error}</p>
          <button type="button" className="qd-btn" onClick={onRetry}>重新连接</button>
        </> : <span role="status">{label}</span>}
      </div>
    </div>
  </main>;
}
