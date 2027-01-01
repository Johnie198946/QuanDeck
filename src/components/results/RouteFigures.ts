import { deferredView } from '../layout/PageRenderBoundary';

// Structured receipts and fenced Markdown share the same offline route renderers.
export const ReceiptRouteCard = deferredView('路线卡',
  () => import('../../../ui/workbench/ReceiptRouteCard').then(m => m.ReceiptRouteCard), 'inline');
export const RouteMap = deferredView('路线图',
  () => import('../../../ui/workbench/TaskResultRouteMap').then(m => m.RouteMap), 'inline');
export const TravelRouteFigure = deferredView('交通路线',
  () => import('../discussion/TravelRouteFigure').then(m => m.TravelRouteFigure), 'inline');
