import { createContext } from 'react';

export const MonitorDecisionContext = createContext<{
  onSubmitted: () => void;
  version: number;
  marks: string;
  agentComposer: boolean;
  hint: string;
  sending: boolean;
  setAcceptanceHost: (target: HTMLDivElement | null) => void;
  acceptanceHost: HTMLDivElement | null;
  setSending: (value: boolean) => void;
} | null>(null);
