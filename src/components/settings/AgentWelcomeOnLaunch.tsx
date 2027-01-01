import { useLayoutEffect, useState } from 'react';
import { CONFIGURED_AGENTS_KEY, isEmptyAgentSetting } from '../../integration/configuredAgents';
import { localValues } from '../../integration/protectedStorage';
import { readPreferences, saveReviewedPreferences } from '../../state/preferences';
import { useWorkdeck } from '../../state/WorkdeckContext';
import { deferredView } from '../layout/PageRenderBoundary';
import { useLaunchComplete } from '../ui/LaunchBoundary';
import type { HomeDraft } from './AgentWelcome';

const AgentWelcome = deferredView('连接引导', () => import('./AgentWelcome').then(m => m.AgentWelcome),
  'panel', props => () => props.onClose(false));

// Decide once, after the actual launch artwork has left the screen. A window
// opened behind another one must not take focus or interrupt an ongoing action.
export function AgentWelcomeOnLaunch({homeDraft, atHome}: {homeDraft: HomeDraft; atHome: boolean}) {
  const ready = useLaunchComplete();
  const [state, setState] = useState<'waiting' | 'open' | 'done'>('waiting');
  const { toast } = useWorkdeck();
  useLayoutEffect(() => {
    // Tray actions and native deep links can change the active destination
    // even while a modal is open. Give it up without recording a user skip.
    if (!atHome) {
      setState('done');
      return;
    }
    if (!ready || state !== 'waiting') return;
    function considerOpening() {
      if (document.hidden || !document.hasFocus()) return;
      const available = document.querySelector('.qd-product-home')?.getClientRects().length &&
        !document.querySelector('dialog[open], [aria-modal="true"]') &&
        !document.activeElement?.matches('input, textarea, [contenteditable=true]');
      try {
        setState(available && !readPreferences().agentWelcomeDismissed &&
          isEmptyAgentSetting(localValues.getItem(CONFIGURED_AGENTS_KEY)) ? 'open' : 'done');
      } catch { setState('done'); }
    }
    considerOpening();
    document.addEventListener('visibilitychange', considerOpening);
    window.addEventListener('focus', considerOpening);
    return () => {
      document.removeEventListener('visibilitychange', considerOpening);
      window.removeEventListener('focus', considerOpening);
    };
  }, [ready, state, atHome]);

  if (!atHome || state !== 'open') return null;
  return <AgentWelcome homeDraft={homeDraft} onClose={dismissed => {
    setState('done');
    if (!dismissed) return;
    const { agentWelcomeDismissed } = readPreferences();
    if (!agentWelcomeDismissed) {
      void saveReviewedPreferences({ agentWelcomeDismissed: true }, { agentWelcomeDismissed })
        .catch(() => toast('未能保存引导偏好，下次打开时可能会再次提示。', 'error'));
    }
  }}/>;
}
