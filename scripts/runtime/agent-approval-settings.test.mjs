import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentApprovalSettings, verifyNativeMode } from './agent-approval-settings.mjs';

function fixture(entries = []) {
  const rows = new Map(entries), writes = [];
  const store = {
    read: key => rows.get(key),
    write(key, value) { writes.push([key,value]); rows.set(key,value); },
  };
  return { settings: createAgentApprovalSettings(store), rows, writes, store };
}

test('upgrading does not extend any old individual grant, including to newly supported modes', () => {
  const {settings, writes} = fixture([
    ['runtime.codexApprovalMode','full'], ['runtime.workbuddyApprovalMode','ai'],
    ['runtime.antigravityApprovalMode','full'], ['runtime.dshApprovalMode','ai'], ['runtime.hermesApprovalMode','bad'],
  ]);
  assert.equal(settings.read().mode, undefined);
  assert.deepEqual(settings.read().agents.map(row => [row.tool, row.mode]), [
    ['codex','full'],['workbuddy','ai'],['claude','manual'],['hermes','manual'],['antigravity','manual'],['dsh','manual'],
  ]);
  assert.equal(settings.selected('claude'),undefined);
  assert.equal(settings.selected('codex'),'full');
  assert.deepEqual(writes,[]);
});

test('one saved choice governs every adapter on reopen and supersedes stale individual grants', () => {
  const {settings, writes, store, rows} = fixture([['runtime.codexApprovalMode','full']]);
  for (const mode of ['ai', 'full', 'manual']) {
    const result = settings.setAll(mode);
    assert.equal(result.mode,mode);
    assert.equal(result.agents.length,6);
    const reopened = createAgentApprovalSettings(store);
    assert.deepEqual(reopened.read(),result);
    for (const row of result.agents) {
      const expected = mode === 'ai' && !['codex','claude','workbuddy'].includes(row.tool) ? 'manual' : mode;
      assert.equal(row.mode, expected);
      assert.equal(reopened.selected(row.tool),expected);
      assert(!row.inheritsSource);
      assert(row.supportedModes.includes(expected));
    }
    for (const unknown of ['__proto__','future-tool','cursor']) assert.equal(reopened.selected(unknown),undefined);
  }
  assert.deepEqual(writes,['ai','full','manual'].map(mode => ['runtime.agentApprovalMode',mode]));
  assert.equal(rows.get('runtime.codexApprovalMode'),'full');
});

test('an old Claude task grant cannot change the permissions of pre-existing conversations', () => {
  const {settings} = fixture([['runtime.claudeApprovalMode','full']]);
  assert.equal(settings.selected('claude'),'full');
  assert.equal(settings.selected('claude','conversation'),undefined);
  settings.setAll('manual');
  assert.equal(settings.selected('claude','conversation'),'manual');
});

test('invalid choices and failed saves never change a subset of tools or revive a legacy grant', () => {
  const {settings, store, rows, writes} = fixture([['runtime.codexApprovalMode','full']]);
  settings.setAll('manual');
  const before = settings.read();
  for (const mode of ['yes','codex','__proto__',null,undefined,{mode:'full'},['full']])
    assert.throws(() => settings.setAll(mode),/有效/);
  assert.equal(writes.length,1);
  store.write = () => { throw Error('failed') };
  assert.throws(() => settings.setAll('full'),/failed/);
  assert.deepEqual(settings.read(),before);
  rows.set('runtime.agentApprovalMode','unknown');
  assert.deepEqual(settings.read(),before);
});

test('advanced modes require the selected source permission mode; older manual clients stay compatible', () => {
  for (const [mode,source] of [['ai','auto'],['full','bypassPermissions'],['manual','default'],['manual',undefined]])
    assert.doesNotThrow(() => verifyNativeMode('WorkBuddy',mode,source));
  for (const [mode,source] of [['ai',undefined],['ai','default'],['manual','bypassPermissions'],['full','auto']])
    assert.throws(() => verifyNativeMode('WorkBuddy',mode,source), /授权方式/);
});

test('an untouched Codex relay is distinct from an explicit manual decision', () => {
  const {settings} = fixture();
  const codex = () => settings.read().agents.find(item => item.tool === 'codex');
  assert.equal(codex().inheritsSource, true);
  assert.ok(!settings.read().agents.find(item => item.tool === 'claude').inheritsSource);
  assert.equal(settings.selected('codex'), undefined);
  settings.setAll('manual');
  assert.ok(!codex().inheritsSource);
  assert.equal(settings.selected('codex'), 'manual');
});
