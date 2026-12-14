import type {IconName} from '../ui/Icon';

const commentIcons = {
  task:'check-square',
  question:'message-question',
  idea:'bulb',
} satisfies Record<string,IconName>;

export type NoteCommentKind = keyof typeof commentIcons;

export function noteCommentIcon(kind?:NoteCommentKind):IconName {
  return kind ? commentIcons[kind] : 'message';
}
