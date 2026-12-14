import {Icon, type IconName} from '../ui/Icon';

const commentKinds = {
  task: { label:'任务', icon:'check-square' },
  question: { label:'提问', icon:'message-question' },
  idea: { label:'想法', icon:'bulb' },
} satisfies Record<string,{label:string;icon:IconName}>;

export type NoteCommentKind = keyof typeof commentKinds;

export function noteCommentIcon(kind?:NoteCommentKind):IconName {
  return kind ? commentKinds[kind].icon : 'message';
}

export function NoteCommentKindBadge({kind}:{kind:NoteCommentKind}) {
  const {label, icon} = commentKinds[kind];
  return <span className="qn-kind-badge">
    <span className="qn-kind-emblem"><Icon name={icon} size={15}/></span>
    <span>{label}</span>
  </span>;
}
