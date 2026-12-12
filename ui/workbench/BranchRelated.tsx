import { Icon } from '../../src/components/ui/Icon';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';

export function BranchRelated({branch,branches,onSelect}:{
  branch:ProjectBranch; branches:ProjectBranch[]; onSelect:(key:string)=>void;
}) {
  const children=branches.filter(child=>child.parentKey===branch.key);
  if(!children.length)return null;
  return <div className="qbr-related"><section><h3>子任务</h3><div className="qbr-option-list">
    {children.map(child=><button type="button" key={child.key} onClick={()=>onSelect(child.key)}>
      <span>{child.title}</span><Icon name="chevron-right" size={16}/>
    </button>)}
  </div></section></div>;
}
