import { deferredView } from '../layout/PageRenderBoundary';

export type { PreviewPage } from './PdfPreview';
export const PdfPreview = deferredView('PDF 阅读器', () => import('./PdfPreview').then(m => m.default), 'inline');
