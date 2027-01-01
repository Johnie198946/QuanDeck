import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react';
import { LoadingState } from '../ui/LoadingState';
import { ModalDialog } from '../ui/ModalDialog';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface Props {
  label: string;
  children: ReactNode;
  onClose?: () => void;
}

// Vite remembers preloaded URLs even after a failed stylesheet request.
// Keep the original cascade order and wait for the style before opening.
function restoreStylesheet(link: HTMLLinkElement) {
  if (!link.isConnected) return;
  return new Promise<void>((resolve, reject) => {
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('样式加载失败'));
    link.setAttribute('href', link.href);
  }).finally(() => { link.onload = link.onerror = null; });
}

/** Keep loading and failures inside the selected view. A retry remounts Load
 * with a fresh lazy component, while a successful visit can reopen synchronously. */
export function deferredView<P extends object>(
  label: string, load: () => Promise<ComponentType<P>>, size: 'page' | 'panel' | 'inline' = 'page',
  dismiss?: (props: P) => (() => void) | undefined,
) {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<{default: ComponentType<P>}> | undefined;
  const failed = new Set<HTMLLinkElement>();
  async function open() {
    if (failed.size) await Promise.all(Array.from(failed, async link => {
      await restoreStylesheet(link);
      failed.delete(link);
    }));
    // Dynamic imports enqueue their links synchronously. Only track the
    // links created by this import, never unrelated pages or dialogs.
    const before = document.head.lastElementChild;
    const result = load();
    for (let node = before?.nextElementSibling; node; node = node.nextElementSibling) {
      if (node instanceof HTMLLinkElement && node.rel === 'stylesheet') {
        const link = node;
        link.addEventListener('error', () => failed.add(link), {once:true});
      }
    }
    loaded = await result;
    return {default: loaded};
  }
  function resolve() {
    return pending ??= open().finally(() => { pending = undefined; });
  }
  function Load(props: P) {
    const [View] = useState(() => loaded ?? lazy(resolve));
    const onClose = dismiss?.(props);
    const loading = <LoadingState size={size}>{'正在打开' + label}</LoadingState>;
    const fallback = onClose ? <ModalDialog className="qd-discussion-dialog qd-confirm-dialog"
      aria-label={'正在打开' + label} onDismiss={onClose} dismissOnBackdrop>
      {loading}
      <footer><button type="button" className="qd-btn ghost" onClick={onClose}>取消</button></footer>
    </ModalDialog> : loading;
    return <Suspense fallback={fallback}><View {...props}/></Suspense>;
  }
  return function DeferredView(props: P) {
    return <PageRenderBoundary label={label} onClose={dismiss?.(props)}><Load {...props}/></PageRenderBoundary>;
  };
}

export function deferredDialog<P extends {onClose: () => void} | {close: () => void}>(label: string, load: () => Promise<ComponentType<P>>) {
  return deferredView(label, load, 'panel', props => 'onClose' in props ? props.onClose : props.close);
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
