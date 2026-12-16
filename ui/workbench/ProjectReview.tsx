import {useMemo} from 'react';
import {dailyExcerpt} from '../../src/data/dailyWorkReport';
import {kindLabels,type ReportFact} from '../../src/data/workReport';
import {Icon} from '../../src/components/ui/Icon';
import './project-review.css';

const location={home:'首页',note:'帮你记',project:'帮你管',schedule:'日程',todo:'笔记待办',status:'任务状态',agent:'Agent 回复'};
type TaskSeries={title:string;id:string;items:ReportFact[]};
type Group={name:string;tasks:Map<string,TaskSeries>};
type Project={name:string;groups:Map<string,Group>;count:number};
function groupFacts(rows:ReportFact[]){
  const projects=new Map<string,Project>();
  const active=new Set(rows.filter(row=>row.subproject || row.progressSource).map(row=>row.project));
  const points=rows.filter(row=>row.project && active.has(row.project) && row.task && !row.task.startsWith('planning:') &&
    (row.progressSource || ['progress','done','block','revision','submission','accepted','decision'].includes(row.kind)));
  points.sort((a,b)=>Date.parse(b.at??b.date)-Date.parse(a.at??a.date));
  for(const point of points){
    const id=point.project!,groupId=point.subproject??'',taskId=point.task!;
    const project=projects.get(id)??{name:point.projectName??'项目',groups:new Map<string,Group>(),count:0};
    const group=project.groups.get(groupId)??{name:point.subprojectName??'直属任务',tasks:new Map<string,TaskSeries>()};
    const series=group.tasks.get(taskId)??{title:point.taskTitle??point.title,id:taskId,items:[] as ReportFact[]};
    series.items.push(point);
    group.tasks.set(taskId,series);project.groups.set(groupId,group);
    project.count++;
    projects.set(id,project);
  }
  return projects;
}

/** Receives only the report's admitted evidence, including omissions and frozen versions. */
export function ProjectReview({rows,open}:{rows:ReportFact[];open:(rows:ReportFact[],button:HTMLButtonElement)=>void}){
  const projects=useMemo(()=>groupFacts(rows),[rows]);
  if(!projects.size)return null;
  return <section className="q-work-progress-review" aria-label="按项目回顾">
    <h3>按项目回顾</h3>
    {[...projects].map(([id,project])=><details key={id}>
      <summary><Icon name="folder" size={17}/><strong>{project.name}</strong>
        <span>{[...project.groups.values()].reduce((n,g)=>n+g.tasks.size,0)} 项任务 · {project.count} 条记录</span>
        <Icon name="chevron-down" size={15}/></summary>
      {[...project.groups].map(([key,group])=><section key={key} aria-label={group.name}>
        <h4>{group.name}<small>{group.tasks.size}</small></h4>
        {[...group.tasks.values()].map(task=>
          <div key={task.id}>
            <strong>{task.title}</strong>
            <ol>{task.items.map(point=><li key={point.id}>
              <button type="button" onClick={event=>open([point],event.currentTarget)}>
                <time dateTime={point.at??point.date}>{point.date.slice(5).replace('-','/')}</time>
                <span><span>{dailyExcerpt(point.detail,155)||point.title}</span>
                  {point.progressSource && point.nextSteps?.map(step=><span key={step} className="q-project-review-next">下一步 · {step}</span>)}
                </span>
                <small>{point.progressSource?location[point.progressSource]:kindLabels[point.kind]}</small>
                <Icon name="chevron-right" size={13}/>
              </button>
            </li>)}</ol>
          </div>
        )}
      </section>)}
    </details>)}
  </section>;
}
