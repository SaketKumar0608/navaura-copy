import test from 'node:test';
import assert from 'node:assert/strict';
import { getSosGuidance, isSosProviderSearchConfigured, SOS_CALL_HREF, SOS_DISCLAIMER, SOS_EMERGENCY_NUMBER, SOS_WARNING_SIGNS } from './sos-guidance.ts';

test('SOS keeps emergency calling available without requiring symptom details', () => {
  assert.equal(SOS_EMERGENCY_NUMBER, '112');
  assert.equal(SOS_CALL_HREF, 'tel:112');
  assert.match(getSosGuidance(false), /If you believe there is immediate danger, call 112 now/);
});

test('missing or placeholder Maps credentials are reported as not configured', () => {
  assert.equal(isSosProviderSearchConfigured(undefined), false);
  assert.equal(isSosProviderSearchConfigured(''), false);
  assert.equal(isSosProviderSearchConfigured('your-server-side-google-maps-places-key'), false);
  assert.equal(isSosProviderSearchConfigured('server-key'), true);
});

test('SOS never classifies a concern as harmless or waits for AI', () => {
  assert.match(getSosGuidance(true), /Call 112 now/);
  assert.match(getSosGuidance(true), /Do not wait/);
  assert.match(getSosGuidance(false), /cannot assess symptoms/);
  assert.match(SOS_DISCLAIMER, /not a medical diagnosis or treatment service/);
});

test('NHM danger sign selection escalates synchronously without AI', () => {
  assert.ok(SOS_WARNING_SIGNS.some((sign) => sign.id === 'breathing_difficulty'));
  assert.match(getSosGuidance(false, ['breathing_difficulty']), /Seek urgent assessment/);
  assert.match(getSosGuidance(false, ['breathing_difficulty']), /call 112 now/);
});
