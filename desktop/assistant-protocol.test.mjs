import test from 'node:test';
import assert from 'node:assert/strict';
import { questionRequest, questionAnswer } from './app/assistant-protocol.mjs';

const base = {
  requestId:'00000000-1111-4222-a333-444444444444', projectId:'p',
  connection:{connectionId:'a',tool:'codex'}, prompt:'选中的原文', noteThread:{noteId:'n'},
};
function receipt(request, mode) {
  return {
    requestId:request.requestId, projectId:'p', sourceSessionId:'native', connectionId:'a', tool:'codex',
    contextPolicy:mode === 'resumed' ? 'resumed-isolated-session' : 'new-isolated-session',
    toolPolicy:'read-only-isolated', output:{answer:'保留原格式\\n'},
    [request.kind === 'project-chat' ? 'projectConversation' : 'noteConversation']:mode,
  };
}

test('questions share request identity checks and preserve their original session recovery rules', () => {
  const project = questionRequest({...base,kind:'project-chat',projectResearch:true});
  const selected = questionRequest({...base,kind:'note-question',noteThread:{noteId:'n',selectionSession:true}});
  const legacy = questionRequest({...base,kind:'note-question'});

  for (const [request, mode, followUp] of [[project,'restored',false],[selected,'resumed',false],[legacy,'replayed',true]]) {
    const result = receipt(request, mode);
    assert.equal(questionAnswer(request,result,followUp),result.output.answer);
    for (const field of ['requestId','projectId','connectionId','tool','contextPolicy','toolPolicy']) {
      assert.throws(() => questionAnswer(request,{...result,[field]:'other'},followUp));
    }
  }
  assert.throws(() => questionAnswer(selected,receipt(selected,'restored')));
  assert.throws(() => questionAnswer(project,receipt(project,'replayed')));
  assert.throws(() => questionAnswer(legacy,receipt(legacy,'replayed')));
});

test('a note link selects the matching receipt tool policy; a project thread cannot inherit it', () => {
  const selected = questionRequest({...base,kind:'note-question',noteThread:{noteId:'n',selectionSession:true},
    noteLinks:['https://example.org/']});
  const result = {...receipt(selected,'new'),toolPolicy:'native-web-search'};
  assert.equal(questionAnswer(selected,result),result.output.answer);
  assert.throws(() => questionAnswer(selected,{...result,toolPolicy:'read-only-isolated'}));
  const project = questionRequest({...base,kind:'project-chat',projectResearch:true});
  assert.throws(() => questionAnswer(project,{...receipt(project,'new'),toolPolicy:'native-web-search'}));
});
