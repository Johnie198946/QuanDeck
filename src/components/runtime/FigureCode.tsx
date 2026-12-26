import { LoadingState } from '../ui/LoadingState';
import { RouteMap } from '../../../ui/workbench/TaskResultRouteMap';
import { inlineRouteMapLanguage, readInlineRouteMap } from '../../data/inlineRouteMap';
import { readTravelRoute } from '../../data/travelRoute';
import { TravelRouteFigure } from '../discussion/TravelRouteFigure';
import {ReceiptNote} from '../results/receiptMarkdownSections';
import {inferAtlasRoute} from '../../data/maps/confirmedRoute';
import {lazy,Suspense,useContext,useMemo,memo,isValidElement,type ReactNode} from 'react';
import { isDiscussionChart } from '../../data/discussionPresentation';
import { readFlowDiagram } from '../../data/flowDiagram';
import { FlowDiagram } from '../discussion/FlowDiagram';
import { DiscussionChart } from './DiscussionChart';

const ReceiptRouteCard=lazy(()=>import('../../../ui/workbench/ReceiptRouteCard').then(m=>({default:m.ReceiptRouteCard})));

function AtlasFigure({source,fallback}:{source:string;fallback:ReactNode}) {
  const route=useMemo(()=>inferAtlasRoute('', '```route-atlas\n'+source+'\n```'),[source]);
  if(!route)return <details><summary>路线数据无法读取</summary><pre>{fallback}</pre></details>;
  return <Suspense fallback={<LoadingState size="inline">正在打开路线卡</LoadingState>}><ReceiptRouteCard route={route}/></Suspense>;
}

const TravelFigure = memo(function TravelFigure({source, fallback}:{source:string;fallback:ReactNode}) {
  const note=useContext(ReceiptNote);
  try {
    const route=readTravelRoute(JSON.parse(source));
    if(note && route.legs.length && route.legs.every((leg,i)=>leg.from===route.stops[i]?.id && leg.to===route.stops[i+1]?.id && leg.mode)){
      const atlas={...route,legs:route.legs.map(l=>({...l,mode:l.mode==='bicycling'?'cycling':l.mode}))};
      return <><AtlasFigure source={JSON.stringify(atlas)} fallback={fallback}/>
        {(route.tips?.length || route.legs.some(l=>l.timetable?.length)) ? <TravelRouteFigure route={route}/> : null}</>;
    }
    return <TravelRouteFigure route={route}/>;
  }
  catch {return <details className="qd-figure-fallback"><summary>路线图暂时无法显示 · 查看原数据</summary><pre>{fallback}</pre></details>;}
},(before,after)=>before.source===after.source);

/** Only explicitly tagged structured data become figures; ordinary code examples stay code. */
export function FigureCode({ children }: { children?: ReactNode }) {
  const note=useContext(ReceiptNote);
  if (!isValidElement<{className?: string; children?: unknown}>(children)) return <pre>{children}</pre>;
  const { className, children: source } = children.props;
  if(note && className==='language-route-atlas' && typeof source==='string' && source.length<=96000)return <AtlasFigure source={source} fallback={children}/>;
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
