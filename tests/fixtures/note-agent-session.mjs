export async function seedNoteAgentSession(page, { received = false, relayTasks = false, prepareSources = false, readEvidence = false, activityReview, aiTitle, taskTitle, returnedNote, failedQuote, resultBody = '第一版建议在大阪换乘。' } = {}) {
  await page.addInitScript(({ received, relayTasks, prepareSources, readEvidence, activityReview, aiTitle, taskTitle, returnedNote, failedQuote, resultBody }) => {
    if (aiTitle) localStorage.setItem('quandeck.configured-agents.v1', JSON.stringify([{tool:'codex', agentId:'codex', connectionId:'test'}]));
    const key = 'quandeck.personal-knowledge.v1';
    const quote = failedQuote || '比较京都到和歌山的路线。';
    const body = (failedQuote ? '**' : '旅行准备：') + quote;
    const at = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify({ schema: 1, decisions: [], notes: [
      { id: 'route', title: '旅行准备', body, createdAt: at, updatedAt: at, revision: 1, attachments: [], expansions: [], history: [] },
    ] }));

    async function backend() {
      const { LocalWorkdeckDataSource } = await import('/src/data/repository.ts');
      const { createRuntimeDataSource } = await import('/src/data/runtimeDataSource.ts');
      const { makeSelection } = await import('/src/data/knowledgeNotes.ts');
      const { noteSelectionTaskKey } = await import('/src/data/noteTaskSource.ts');
      const base = new LocalWorkdeckDataSource(readEvidence ? {
        readEvidenceAttachment: (projectId, fileId) => window.inboxTest.readEvidenceAttachment(projectId, fileId),
      } : undefined), runs = [];
      let listener;
      function emit(run, payload) {
        const sequence = run.events.length + 1;
        const event = { id: run.runId + sequence, sequence, runId: run.runId, sessionId: run.sessionId, at: new Date().toISOString(), ...payload };
        run.events.push(event);
        listener(event);
      }
      // Only the external process is simulated. Its events enter the real runtime/repository.
      const api = createRuntimeDataSource(base, {
        relayTasks,
        subscribe(callback) { listener = callback; return () => {}; },
        listRuns: () => runs, scan: async () => [],
        ...(aiTitle && {async assist(input) {
          if (input.kind !== 'title') throw Error('Fixture only provides task titles.');
          const fields = input.outputSchema.properties;
          const binding = Object.fromEntries(Object.entries(fields.binding.properties).map(([key, value]) => [key, value.const]));
          return {requestId:input.requestId, projectId:input.projectId, connectionId:input.connectionId, tool:input.tool,
            sourceSessionId:'title-' + input.requestId, contextPolicy:'new-isolated-session', toolPolicy:'read-only-isolated',
            actualTokens:null, output:{schemaVersion:fields.schemaVersion.const, binding, result:{title:aiTitle}}};
        }}),
        prepareAttachments: input => window.inboxTest.prepareAttachments(input),
        ...(prepareSources && {prepareSourceAttachments: input => window.inboxTest.prepareSourceAttachments(input)}),
        async control(id, action, payload) {
          await window.inboxTest?.beforeControl?.(id, action, payload);
          const stoppedConfirmed = action === 'stop';
          emit(runs.find(r => r.runId === id), { status: stoppedConfirmed ? 'paused' : 'running', stoppedConfirmed,
            ...(stoppedConfirmed && payload?.discardReplyId && {reviewWaitInterrupted:true}),
            ...(action === 'reply' && payload?.requestId && { requestResolved: payload.requestId }) });
          return { stoppedConfirmed };
        },
        async run(input) {
          const n = runs.length;
          if (input.resumeFromRunId) {
            const predecessor = runs.find(run => run.runId === input.resumeFromRunId);
            if (!predecessor || !input.sourceSessionId || input.sourceSessionId !== predecessor.sessionId)
              throw Error('Fixture could not find the requested original Agent session.');
          }
          const run = { ...input, runId: 'run' + n, sessionId: input.sourceSessionId || 'session' + n, acceptedAt: at, acceptance: 'acknowledged', events: [] };
          runs.push(run);
          if (failedQuote && n===0) {
            Object.assign(run,{acceptedAt:null,acceptance:'rejected',status:'failed',stoppedConfirmed:true});
            throw Error('源端 account/read 超时，受理结果未知');
          }
          return run;
        },
      });
      const savedIds = sessionStorage.getItem('fixture.note-agent.ids');
      if (savedIds) {
        window.inboxTest = { ...JSON.parse(savedIds), api, base, runs };
        return api;
      }
      const ok = r => { if (!r.ok) throw Error(r.message); return r; };
      const projectId = ok(await api.createProject({ name: '旅行计划' })).projectId;
      ok(await api.registerAgent({ id: 'codex', name: 'Codex', short: 'Codex', color: '#234567' }));
      ok(await api.bindRuntimeConnection('codex', { tool: 'codex', connectionId: 'test', projectPath: '/isolated/travel', capabilities: { dispatch: true, resume: true } }));
      const finish = async (run, id, text) => {
        emit(run, { status: 'waiting_reply', turnCompleted: true, reply: { id, text } });
        await api.flushRuntime();
      };
      let taskId, other;
      if (received) {
        const ref = { noteId: 'route', lineIndex: 0, selection: makeSelection(body, body.indexOf(quote), body.length) };
        const origin = { key: noteSelectionTaskKey(ref, quote), title: '旅行准备', noteSource: ref, dispatch: { agentId: 'codex', logic: [] } };
        taskId = ok(await api.createTaskWithAttachments(quote, [], projectId, origin)).taskId;
        if (taskTitle) await base.updateTaskTitle(taskId, taskTitle);
        const attempt=await api.dispatchProjectTask(projectId, taskId, 'codex');
        if (failedQuote) {
          if (attempt.ok) throw Error('Expected a failed dispatch');
        } else {
          ok(attempt);
          await finish(runs[0], 'v1', resultBody);
        }
        if (returnedNote) {
          // An older client saved the review and stopped before it could dispatch the revision.
          const original = Object.values((await base.getProjectSnapshot(projectId)).sessions).find(session => session.taskId === taskId);
          ok(await api.controlSession(original.id, 'stop'));
          const {applyCollaboration} = await import('/src/data/collaboration.ts');
          base.mutateRuntimeProject(projectId, snapshot => {
            const task = snapshot.collaboration.tasks[taskId];
            ok(applyCollaboration(snapshot, {projectId, taskId, type: 'review', expectedVersion: task.version,
              idempotencyKey:'result-reply:fixture-persisted-opinion', payload: {submissionId:task.latestSubmissionId,
              note:returnedNote, verdict:'needs_changes', checks:[], resultReply:true}}, {kind:'human',name:'用户回复成果'}));
          });
        }
        other = ok(await api.createProject({ name: '工作安排' })).projectId;
        sessionStorage.setItem('fixture.note-agent.ids', JSON.stringify({ projectId, taskId, other }));
      }
      window.inboxTest = { api, base, other, projectId, taskId, runs, finish, emit };
      return api;
    }
    let ready;
    const get = () => ready ??= backend();
    window.quandeckDesktop = {
      ...(activityReview && {
        readActivityReview: async () => activityReview,
        onActivityReviewChange: listener => {
          window.addEventListener('fixture-activity-change', listener);
          return () => window.removeEventListener('fixture-activity-change', listener);
        },
      }),
      platform: 'darwin', bootstrap: async () => { await get(); return {}; },
      getConnection: async () => ({ baseUrl: 'http://127.0.0.1:9099', token: '' }),
      command: async (name, args) => (await get())[name](...args),
      onSnapshot: callback => window.inboxTest.api.subscribe(callback),
      onNavigate: () => () => {}, onStorageError: () => () => {},
      readKnowledge: async () => localStorage.getItem(key),
      compareKnowledge: async (old, next) => {
        if (localStorage.getItem(key) !== old) return false;
        localStorage.setItem(key, next); return true;
      },
      savePreference: async (k, value) => localStorage.setItem(k, value),
    };
  }, { received, relayTasks, prepareSources, readEvidence, activityReview, aiTitle, taskTitle, returnedNote, failedQuote, resultBody });
}
