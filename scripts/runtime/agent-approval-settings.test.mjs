import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentApprovalSettings, verifyNativeMode } from './agent-approval-settings.mjs';

test('legacy Codex grant is preserved only for Codex; settings are written per supported Agent', () => {
  const rows = new Map([['runtime.codexApprovalMode','full']]);
  const settings = createAgentApprovalSettings({read:(key, fallback) => rows.get(key) ?? fallback, write:(key,value) => rows.set(key,value)});
  assert.deepEqual(settings.list().map(row => [row.tool, row.mode]), [
    ['codex','full'],['workbuddy','manual'],['claude','manual'],['hermes','manual'],['antigravity','manual'],['dsh','manual'],
  ]);
  assert.equal(rows.size, 1);
  assert.equal(settings.selected('codex'),'full');
  assert.equal(settings.selected('claude'),undefined);
  settings.set('claude','manual');
  assert.equal(settings.selected('claude'),'manual');
  settings.set('workbuddy','ai');
  assert.equal(settings.get('codex'), 'full');
  assert.equal(settings.get('claude'), 'manual');
  assert.equal(settings.get('workbuddy'), 'ai');
  for (const tool of ['hermes','antigravity','dsh','custom','__proto__']) assert.throws(() => settings.set(tool,'full'), /不支持/);
  assert.throws(() => settings.set('workbuddy','yes'), /不支持/);
  rows.set('runtime.workbuddyApprovalMode', 'bad');
  assert.equal(settings.get('workbuddy'), 'manual');
  assert.equal(settings.selected('workbuddy'),'manual');
});

test('advanced modes require the selected source permission mode; older manual clients stay compatible', () => {
  for (const [mode,source] of [['ai','auto'],['full','bypassPermissions'],['manual','default'],['manual',undefined]])
    assert.doesNotThrow(() => verifyNativeMode('WorkBuddy',mode,source));
  for (const [mode,source] of [['ai',undefined],['ai','default'],['manual','bypassPermissions'],['full','auto']])
    assert.throws(() => verifyNativeMode('WorkBuddy',mode,source), /授权方式/);
});

test('an untouched Codex relay is distinct from an explicit manual decision', () => {
  const values = new Map();
  const settings = createAgentApprovalSettings({read:key=>values.get(key), write:(key,value)=>values.set(key,value)});
  const codex = () => settings.list().find(item => item.tool === 'codex');
  assert.equal(codex().inheritsSource, true);
  assert.ok(!settings.list().find(item => item.tool === 'claude').inheritsSource);
  assert.equal(settings.selected('codex'), undefined);
  settings.set('codex', 'manual');
  assert.ok(!codex().inheritsSource);
  assert.equal(settings.selected('codex'), 'manual');
});
