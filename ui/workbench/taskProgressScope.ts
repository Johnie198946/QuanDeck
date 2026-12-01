import { createContext } from 'react';

/** The home and project timelines use the full row set. Only the task panel supplies a scope. */
export const TaskProgressScope=createContext<ReadonlySet<string>|null>(null);
