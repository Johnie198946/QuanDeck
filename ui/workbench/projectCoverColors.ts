import type { Snapshot } from '../../src/data/types';

// Default folders use the desktop palette. Keep the existing choices and
// their persisted values available for people who picked a custom cover.
const defaultCovers = [
  { name: '暮蓝', value: '#4b6494' },
  { name: '烟紫', value: '#705d92' },
  { name: '雾蓝', value: '#5c7c9e' },
  { name: '灰紫', value: '#8c7799' },
];

export const projectCoverColors = [
  ...defaultCovers,
  { name: '陶红', value: '#ac4836' },
  { name: '松绿', value: '#5d8974' },
  { name: '麦金', value: '#b48d42' },
];

/** Older projects have a single default blue. Keep a stable folder colour until a swatch is chosen. */
export function projectFolderColor(id: string, color?: string){
  const selected=projectCoverColors.find(item=>item.value===color?.toLowerCase());
  const index=Array.from(id).reduce((value,c)=>(value*31+c.charCodeAt(0))>>>0,0)%defaultCovers.length;
  return (selected??defaultCovers[index]).value;
}

export function nextCoverColor(projects: Snapshot[], preferred?: string) {
  const chosen = projectCoverColors.find(item => item.value === preferred);
  if (chosen) return chosen.value;
  const counts = new Map<string, number>();
  const unique = new Map(projects.map(({ project }) => [project.id, project]));
  for (const project of unique.values()) {
    if (project.id && !project.deletedAt && project.color) {
      const color = project.color.toLowerCase();
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  }
  return defaultCovers.reduce((best, item) =>
    (counts.get(item.value) ?? 0) < (counts.get(best.value) ?? 0) ? item : best
  ).value;
}
