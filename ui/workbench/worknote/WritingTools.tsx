import {FoldActions} from '../../../src/components/ui/FoldActions';
import type {IconName} from '../../../src/components/ui/Icon';

export const toolNames={research:'找资料',photo:'配图',flow:'流程图',progress:'写进展'} as const;
export type WritingTool=keyof typeof toolNames;
const icons:Record<WritingTool,IconName>={research:'search',photo:'picture',flow:'merge',progress:'pencil'};
export function WritingTools({pick}:{pick:(tool:WritingTool)=>void}){
  return <FoldActions label="写作工具" icon="paintbrush"
    actions={(Object.keys(toolNames) as WritingTool[]).map(tool=>({
      label:toolNames[tool],icon:icons[tool],run:()=>pick(tool)
    }))}/>;
}
