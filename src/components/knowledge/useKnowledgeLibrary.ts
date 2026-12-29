import { useEffect, useState } from 'react';
import { createKnowledgeSubscription } from '../../data/knowledgeUpdates';
import { onKnowledgeChange, readKnowledge } from '../../data/knowledgeStore';
import { desktopHost } from '../../integration/desktop';

// A same-window localStorage write does not emit a storage event. Only the
// desktop bridge guarantees notifications for every committed revision.
export const subscribeKnowledge = createKnowledgeSubscription(
  readKnowledge, onKnowledgeChange, () => !!desktopHost()?.onKnowledgeChange,
);

export function useKnowledgeLibrary() {
  const [view, setView] = useState(subscribeKnowledge.snapshot);
  useEffect(() => subscribeKnowledge(setView), []);
  return view;
}
