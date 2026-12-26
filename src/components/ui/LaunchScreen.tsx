import { QuanDeckMark } from '../brand/QuanDeckLogo';

// Also rendered into index.html by Vite. Keep this module independent of the
// workbench, browser APIs and data stores so it can paint before bootstrap.
export function SignalCore() {
  return <span className="qd-signal-core" aria-hidden="true">
    <QuanDeckMark size={56}/>
  </span>;
}

type LaunchProps = {
  label?: string;
  error?: string;
  onRetry?: () => void;
};

export function LaunchScreen({ label = '正在启动', error, onRetry }: LaunchProps) {
  return <main className="qd-launch" data-failed={error ? '' : undefined}>
    <div className="qd-launch-scene">
      <SignalCore/>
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
