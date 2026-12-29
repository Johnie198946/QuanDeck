import type { ReactNode } from 'react';
import './home-panel-toolbar.css';

interface ToolbarView<Value extends string> {
  value: Value;
  label: string;
  compactLabel?: string;
  count?: number;
}

export function HomePanelToolbar<Value extends string>({ heading, summary, views, label, value, select, add, expand, afterViews }: {
  heading?: ReactNode;
  summary?:ReactNode;
  views: readonly ToolbarView<Value>[];
  label: string;
  value: Value;
  select: (value: Value) => void;
  add?: ReactNode;
  expand?: ReactNode;
  afterViews?: ReactNode;
}) {
  const modes = summary ?? <div className="qh-home-view-switch qd-header-controls qd-header-center" role="group" aria-label={label}>
    {views.map(view => <button key={view.value} type="button" aria-pressed={value === view.value}
      aria-label={view.count ? view.label + ' ' + view.count : view.label}
      title={view.label} onClick={() => select(view.value)}>
      {view.compactLabel ? <><span className="qh-view-full">{view.label}</span><span className="qh-view-short">{view.compactLabel}</span></> : view.label}
      {!!view.count && <small>{view.count}</small>}
    </button>)}
  </div>;
  return <header className="qh-home-toolbar">
    <div className="qh-home-heading-row qd-centered-header">
      <div className="qd-header-start">{heading}</div>
      {afterViews ? <div className="qh-toolbar-modes qd-header-center">{modes}{afterViews}</div> : modes}
      <div className="qh-home-controls qd-header-end">
        {add}
        {expand}
      </div>
    </div>
  </header>;
}
