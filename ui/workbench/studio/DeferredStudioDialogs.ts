import { deferredDialog } from '../../../src/components/layout/PageRenderBoundary';

export const TripSetup = deferredDialog('旅行设置', () => import('./TripSetup').then(m => m.TripSetup));
export const WorkArrangementDialog = deferredDialog('工作安排', () => import('../worknote/WorkArrangementDialog').then(m => m.WorkArrangementDialog));
export const Organize = deferredDialog('整理笔记', () => import('../worknote/Organize').then(m => m.Organize));
