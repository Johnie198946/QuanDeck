import { useRef } from 'react';
import { useWorkdeck } from '../../src/state/WorkdeckContext';

import { nextCoverColor } from './projectCoverColors';

export function useNewAnalysisProject() {
  const { api, snap, projectSnapshots, refreshProjects, toast } = useWorkdeck();
  const busy=useRef(false);
  const pending=useRef<{name:string;color:string;requestId:string}>(undefined);

  async function create(preferredColor?: string) {
    if (busy.current) return;
    busy.current=true;
    try {
      if (!pending.current) {
        const used=new Set([snap,...projectSnapshots].filter(row=>!row.project.deletedAt).map(row=>row.project.name));
        let name='未命名项目', number=1;
        while (used.has(name)) name='未命名项目 '+(++number);
        pending.current={name,color:nextCoverColor([snap,...projectSnapshots], preferredColor),requestId:crypto.randomUUID()};
      }
      const receipt=await api.createProject(pending.current);
      if (!receipt.ok || !receipt.projectId) throw Error(receipt.message || '项目没有保存，请重试。');
      pending.current=undefined;
      await refreshProjects().catch(()=>undefined);
      return receipt.projectId;
    } catch(cause) {
      toast(cause instanceof Error?cause.message:'项目没有保存，请重试。','error');
    } finally {
      busy.current=false;
    }
  }
  return {busy,create};
}
