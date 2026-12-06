export type ActivityModule = 'home' | 'notes' | 'ideas' | 'projects' | 'search' | 'monitor';

export interface DailyActivityRow {
  id: string;
  target?: string;
  title: string;
  at: string;
  details: string[];
  sources: { ref: string; title: string; module: ActivityModule; at?: string; detail?: string }[];
}

export interface MonthlyActivityReport {
  month: string;
  date: string;
  firstDay: string;
  trackedDays: number;
  scheduled: number;
  completed: number;
  work?: string;
  strengths?: string;
  gaps?: string;
  next?: string;
  metrics: {
    module: ActivityModule;
    seconds: number;
    clicks: number;
    changes: number;
    deep: number;
    medium: number;
    shallow: number;
    controls: [string, number][];
  }[];
}

export type ActivityUsage = Record<string, Partial<Record<ActivityModule, { seconds: number; clicks: number; controls: Record<string, number> }>>>;

export interface ActivityReview {
  usage?: ActivityUsage;
  days: Record<string, { date: string; rows: DailyActivityRow[] }>;
  reports: Record<string, MonthlyActivityReport>;
  start?: string;
  retryDay?: string;
  retryReason: string;
}
