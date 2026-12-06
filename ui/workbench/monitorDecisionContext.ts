import { createContext } from 'react';

export const MonitorDecisionContext = createContext<{
  onSubmitted: () => void;
  version: number;
  marks: string;
  agentComposer: boolean;
  hint: string;
  sending: boolean;
  infoHost: HTMLDivElement | null;
  acceptanceHost: HTMLDivElement | null;
  setSending: (value: boolean) => void;
} | null>(null);
