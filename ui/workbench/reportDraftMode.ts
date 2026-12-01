import { createContext, useContext } from 'react';

export const OfflineReportDraft = createContext(false);
export const useOfflineReportDraft = () => useContext(OfflineReportDraft);
