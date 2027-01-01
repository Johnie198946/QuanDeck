import { Component, useEffect, useState, type ComponentType, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { ModalDialog } from '../ui/ModalDialog';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface Props {
  label: string;
  children: ReactNode;
  onClose?: () => void;
}

/** Keep loading and failures inside the selected view. A retry remounts Load
 * with a fresh request, while a successful visit can reopen synchronously. */
export function deferredView<P extends object>(
  label: string, load: () => Promise<ComponentType<P>>, size: 'page' | 'panel' | 'inline' = 'page',
  dismiss?: (props: P) => (() => void) | undefined,
  drawer?: (props: P) => 'fixed' | 'resizable' | undefined,
) {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  function requestView() {
    if (loaded) return Promise.resolve(loaded);
    return pending ??= load().then(View => loaded = View).finally(() => { pending = undefined; });
  }
  type Result = { View: ComponentType<P> } | { error: unknown };
  function Load(props: P) {
    // Reuse a press in progress or start on mount. Commit local imports
    // directly so they do not wait for a Suspense fallback.
    const [result, setResult] = useState<Result | undefined>(() => loaded && { View: loaded });
    useEffect(() => {
      if (result) return;
      let active = true;
      requestView().then(
        View => { if (active) setResult({ View }); },
        error => { if (active) setResult({ error }); },
      );
      return () => { active = false; };
    }, [result]);
    if (result && 'error' in result) throw result.error;
    if (result) return <result.View {...props}/>;
    const onClose = dismiss?.(props);
    const loading = <LoadingState size={size}>{'正在打开' + label}</LoadingState>;
    const placement = drawer?.(props);
    return onClose ? <ModalDialog className={placement ? 'qd-opening-drawer' : 'qd-discussion-dialog qd-confirm-dialog'}
      data-resizable={placement === 'resizable' || undefined}
      aria-label={'正在打开' + label} onDismiss={onClose} dismissOnBackdrop>
      {loading}
      <footer><button type="button" className="qd-btn ghost" onClick={onClose}>取消</button></footer>
    </ModalDialog> : loading;
  }
  function DeferredView(props: P) {
    return <PageRenderBoundary label={label} onClose={dismiss?.(props)}><Load {...props}/></PageRenderBoundary>;
  }
  // Only prepare component code. A failed speculative request can be retried on mount.
  return Object.assign(DeferredView, {
    preload() {
      if (!loaded && !pending) void requestView().catch(() => {});
    },
  });
}

// A primary press can load local code. Only the click chooses a destination.
// Hover, right-click, programmatic focus and touch scrolling do no work.
export function prepareOnPress({preload}: {preload: () => void}) {
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!event.defaultPrevented && event.isPrimary && !event.ctrlKey && event.button === 0 && event.pointerType !== 'touch') preload();
    },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (!event.defaultPrevented && (event.key === 'Enter' || event.key === ' ')) preload();
    },
  };
}

export function deferredDialog<P extends {onClose: () => void} | {close: () => void}>(
  label: string, load: () => Promise<ComponentType<P>>, drawer?: (props: P) => 'fixed' | 'resizable' | undefined,
) {
  return deferredView(label, load, 'panel', props => 'onClose' in props ? props.onClose : props.close, drawer);
}

export class PageRenderBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    const retry = () => this.setState({failed:false});
    if (this.props.onClose) return <ConfirmDialog title={this.props.label + '暂时无法显示'} text="可以重试，或取消并返回原页面。"
      onClose={this.props.onClose} confirmLabel="重试" onConfirm={retry}/>;
    return <div className="qd-knowledge-message">
      <p role="alert">{this.props.label}暂时无法显示。</p>
      <button type="button" className="qd-link" onClick={retry}>重试</button>
    </div>;
  }
}
