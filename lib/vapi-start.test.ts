import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startPublishedVapiAssistant } from './vapi-start.ts';

test('browser initialization submits only the published Vapi assistant ID', async () => {
  const submittedArguments: unknown[][] = [];
  const client = {
    start: async (...args: [string]) => {
      submittedArguments.push(args);
      return { id: 'call' };
    },
  };

  await startPublishedVapiAssistant(client, ' assistant-public-id ');

  assert.deepEqual(submittedArguments, [['assistant-public-id']]);
  const serialized = JSON.stringify(submittedArguments);
  assert.doesNotMatch(serialized, /customLlmUrl|model\.url|custom-llm|https?:/i);
});

test('voice client cannot submit custom model URL fields during call creation', async () => {
  const source = await readFile(new URL('../components/voice/voice-client.tsx', import.meta.url), 'utf8');
  assert.match(source, /startPublishedVapiAssistant\(vapiInstance,\s*assistantId\)/);
  assert.doesNotMatch(source, /\bvapiInstance\.start\s*\(/);
  assert.doesNotMatch(source, /customLlmUrl|model\.url|modelUrl|custom-llm/i);
});

test('missing assistant ID fails before a public-key call is attempted', async () => {
  let startCalled = false;
  const client = {
    start: async () => {
      startCalled = true;
      return { id: 'call' };
    },
  };

  assert.throws(() => startPublishedVapiAssistant(client, '  '), /assistant ID is not configured/);
  assert.equal(startCalled, false);
});
