import type { ComponentProps } from 'react';
import { NoteEditor } from './NoteEditor';
import { StudioWorkspace } from '../../../ui/workbench/studio/StudioWorkspace';

type StudioProps = ComponentProps<typeof StudioWorkspace>;
type Props = Omit<StudioProps, 'formatting'> & {
  formatting: Omit<StudioProps['formatting'], 'pane'>;
  editor: ComponentProps<typeof NoteEditor>;
};

export function UnifiedNote({ editor, formatting, ...studio }: Props) {
  return <StudioWorkspace {...studio} formatting={{...formatting, pane: <NoteEditor {...editor}/>}}/>;
}
