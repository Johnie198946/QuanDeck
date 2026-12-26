import type { Snapshot } from '../../src/data/types';

// Same five project colors as the desktop project settings.
export const projectCoverColors = [
  { name: '陶红', value: '#ac4836' },
  { name: '松绿', value: '#5d8974' },
  { name: '雾蓝', value: '#5c7c9e' },
  { name: '麦金', value: '#b48d42' },
  { name: '灰紫', value: '#8c7799' },
];

/** Older projects have a single default blue. Keep a stable folder colour until a swatch is chosen. */
export function projectFolderColor(id: string, color?: string){
  const selected=projectCoverColors.find(item=>item.value===color?.toLowerCase());
  const index=Array.from(id).reduce((value,c)=>(value*31+c.charCodeAt(0))>>>0,0)%projectCoverColors.length;
  return (selected??projectCoverColors[index]).value;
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
  return projectCoverColors.reduce((best, item) =>
    (counts.get(item.value) ?? 0) < (counts.get(best.value) ?? 0) ? item : best
  ).value;
}
