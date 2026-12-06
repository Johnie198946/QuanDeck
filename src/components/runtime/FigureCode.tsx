import { RouteMap } from '../../../ui/workbench/TaskResultRouteMap';
import { inlineRouteMapLanguage, readInlineRouteMap } from '../../data/inlineRouteMap';
import { readTravelRoute } from '../../data/travelRoute';
import { TravelRouteFigure } from '../discussion/TravelRouteFigure';
import { memo, isValidElement, type ReactNode } from 'react';
import { isDiscussionChart } from '../../data/discussionPresentation';
import { readFlowDiagram } from '../../data/flowDiagram';
import { FlowDiagram } from '../discussion/FlowDiagram';
import { DiscussionChart } from './DiscussionChart';

const TravelFigure = memo(function TravelFigure({source, fallback}:{source:string;fallback:ReactNode}) {
  try {return <TravelRouteFigure route={readTravelRoute(JSON.parse(source))}/>;}
  catch {return <details className="qd-figure-fallback"><summary>路线图暂时无法显示 · 查看原数据</summary><pre>{fallback}</pre></details>;}
},(before,after)=>before.source===after.source);

/** Only explicitly tagged structured data become figures; ordinary code examples stay code. */
export function FigureCode({ children }: { children?: ReactNode }) {
  if (!isValidElement<{className?: string; children?: unknown}>(children)) return <pre>{children}</pre>;
  const { className, children: source } = children.props;
  if (typeof source !== 'string' || !['language-quandeck-chart', 'language-quandeck-flow', 'language-quandeck-route', 'language-'+inlineRouteMapLanguage].includes(className ?? '')) return <pre>{children}</pre>;
  try {
    if (source.length <= 96000) {
      if (className === 'language-quandeck-route') return <TravelFigure source={source} fallback={children}/>;
      const value: unknown = JSON.parse(source);
      if (className === 'language-'+inlineRouteMapLanguage) {
        const routes=readInlineRouteMap(value);
        if(routes.length)return <RouteMap routes={routes}/>;
      }
      if (className === 'language-quandeck-chart' && isDiscussionChart(value)) return <DiscussionChart chart={value} />;
      if (className === 'language-quandeck-flow') return <FlowDiagram graph={readFlowDiagram(value)} title="步骤示意" />;
    }
  } catch { /* Keep malformed source available for correction. */ }
  return <details className="qd-figure-fallback"><summary>图表暂时无法显示 · 查看原数据</summary><pre>{children}</pre></details>;
}
