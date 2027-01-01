import type { ComponentType } from 'react';
import { useKnowledgeLibrary } from '../../src/components/knowledge/useKnowledgeLibrary';
import { deferredView, prepareOnPress } from '../../src/components/layout/PageRenderBoundary';

export type LibraryProps = { knowledge: ReturnType<typeof useKnowledgeLibrary> };

// Subscribe during the navigation commit. If the first subscriber waits for
// the chunk, the outgoing page has already released the live desktop view.
function deferredLibraryView<P extends object>(label: string, load: () => Promise<ComponentType<P & LibraryProps>>) {
  const Page = deferredView(label, load);
  function LibraryPage(props: P) {
    const knowledge = useKnowledgeLibrary();
    return <Page {...props} knowledge={knowledge}/>;
  }
  return Object.assign(LibraryPage, { prepare: prepareOnPress(Page) });
}

export const ProjectInboxIndex = deferredLibraryView('项目管理', () => import('./ProjectInboxReview').then(m => m.ProjectInboxIndex));
export const ProjectSpace = deferredLibraryView('项目', () => import('./ProjectSpace').then(m => m.ProjectSpace));
