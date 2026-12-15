// A single Vite entry keeps the draft and live agenda on the same module
// instances even after HMR has added timestamps to their import URLs.
export {blankNote,noteDraftSession,discardNoteDraft} from '../src/components/knowledge/noteDraft';
export {askNoteQuestion,askLiveExcerpt,activeNoteQuestion,noteQuestionState} from '../src/components/knowledge/noteQuestion';
export {KNOWLEDGE_STORAGE_KEY,makeSelection} from '../src/data/knowledgeNotes';
export {readKnowledge} from '../src/data/knowledgeStore';
export {liveAgendaQuestions} from '../src/data/agendaQuestions';
export {moveNoteAnswer} from '../src/data/noteAnswerTrash';

import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { AnswerDelete, RemovedAnswers } from '../src/components/knowledge/AnswerDelete';
import { readKnowledge } from '../src/data/knowledgeStore';

export async function mountAnswerControls(){
  const host=document.createElement('section');
  host.id='answer-controls';
  host.style.cssText='position:fixed;top:10px;left:10px;width:460px;padding:12px;background:white;z-index:10000';
  document.body.append(host);
  const root=createRoot(host);
  async function refresh() {
    const [note]=(await readKnowledge()).notes;
    const rows=note.expansions.slice(0,2).map(answer=>h('article',{className:'qn-question-turn',key:answer.id},
      h('p',{},answer.question),h(AnswerDelete,{noteId:note.id,answer,onDeleted:refresh})));
    root.render(h('section',{className:'qn-question-turns'},...rows,h(RemovedAnswers,{note,onRestore:refresh})));
  }
  await refresh();
}
