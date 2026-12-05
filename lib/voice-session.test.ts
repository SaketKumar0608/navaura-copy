import test from 'node:test';
import assert from 'node:assert/strict';
import { VoiceSessionLifecycle } from './voice-session.ts';

test('voice lifecycle rejects overlapping starts and permits retry after an end', () => {
  const lifecycle = new VoiceSessionLifecycle();
  assert.equal(lifecycle.begin(), true);
  assert.equal(lifecycle.begin(), false);
  lifecycle.connected();
  assert.equal(lifecycle.begin(), false);
  assert.deepEqual(lifecycle.finish('remote'), { stopCall: false });
  assert.equal(lifecycle.begin(), true);
});

test('remote call-end is idempotent and does not request a second stop', () => {
  const lifecycle = new VoiceSessionLifecycle();
  lifecycle.begin();
  lifecycle.connected();
  assert.deepEqual(lifecycle.finish('remote'), { stopCall: false });
  assert.equal(lifecycle.finish('remote'), null);
});

test('explicit end and errors request one teardown; failed startup can retry', () => {
  const lifecycle = new VoiceSessionLifecycle();
  lifecycle.begin();
  lifecycle.connected();
  assert.deepEqual(lifecycle.finish('user'), { stopCall: true });
  assert.equal(lifecycle.finish('remote'), null);

  assert.equal(lifecycle.begin(), true);
  assert.deepEqual(lifecycle.finish('error'), { stopCall: true });

  assert.equal(lifecycle.begin(), true);
  lifecycle.failStart();
  assert.equal(lifecycle.begin(), true);
  lifecycle.cancel();
});
