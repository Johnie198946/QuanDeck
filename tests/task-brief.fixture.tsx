import {createRoot} from 'react-dom/client';
import {TaskBrief} from '../src/components/homepage/TaskBrief';
import {homeBoardCards} from '../src/data/projections/homeBoardData';
import {localDataSource} from '../src/data/repository';

// Test the compatibility reader separately from the desktop task dialog.
export async function mountTaskBriefFixture(projectId:string, key:string) {
  const snapshot=await localDataSource.getProjectSnapshot(projectId);
  if (!snapshot || snapshot.project.name!=='纸本展览') throw Error('需要独立的测试数据');
  const card=homeBoardCards([snapshot],[],new Map(),Date.now()).find(row=>row.key===key);
  if (!card) throw Error('找不到测试任务');
  const fixture=document.createElement('div');
  document.body.append(fixture);
  createRoot(fixture).render(<TaskBrief card={card} notes={[]} snapshot={snapshot}/>);
}
