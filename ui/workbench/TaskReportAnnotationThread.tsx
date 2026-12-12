import { useEffect, useState, type ReactNode } from 'react';
import { HtmlAnnotationScope, resultAnnotationScope, useHtmlAnnotations } from '../../src/components/runtime/HtmlAnnotationContext';
import type { ProjectBranch } from '../../src/data/projections/projectBranches';
import { ProjectSpaceTaskComposer } from './ProjectSpaceTaskComposer';

function ReportFollowUp({branch}:{branch:ProjectBranch}) {
  const annotations=useHtmlAnnotations();
  const [opened,setOpened]=useState(false);
  const hasMarks=!!annotations?.marks.length;
  useEffect(()=>{if(hasMarks)setOpened(true);},[hasMarks]);
  return (hasMarks || opened) ? <ProjectSpaceTaskComposer branch={branch} comment/> : null;
}

export function TaskReportAnnotationThread({branch,resultId,source,children}:{
  branch:ProjectBranch;resultId:string;source?:{sessionId:string;runId?:string};children:ReactNode;
}) {
  const scope=resultAnnotationScope(branch.projectId,branch.taskId,branch.itemId,resultId);
  return <HtmlAnnotationScope scope={branch.task.manualClosure ? undefined : scope} source={source}>
    {children}{!branch.task.manualClosure && <ReportFollowUp key={scope} branch={branch}/>}
  </HtmlAnnotationScope>;
}
