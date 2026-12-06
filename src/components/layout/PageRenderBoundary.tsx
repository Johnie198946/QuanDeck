import { Component, type ReactNode } from 'react';

interface Props {
  label: string;
  children: ReactNode;
}

export class PageRenderBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return <div className="qd-knowledge-message">
      <p role="alert">{this.props.label}暂时无法显示。</p>
      <button type="button" className="qd-link" onClick={() => this.setState({ failed: false })}>重试</button>
    </div>;
  }
}
