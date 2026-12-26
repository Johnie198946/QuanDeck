import { useEffect, useState } from 'react';
import { createKnowledgeSubscription, initialKnowledgeView } from '../../data/knowledgeUpdates';
import { onKnowledgeChange, readKnowledge } from '../../data/knowledgeStore';

export const subscribeKnowledge = createKnowledgeSubscription(readKnowledge, onKnowledgeChange);

export function useKnowledgeLibrary() {
  const [view, setView] = useState(initialKnowledgeView);
  useEffect(() => subscribeKnowledge(setView), []);
  return view;
}
