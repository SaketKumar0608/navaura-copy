import test from 'node:test';
import assert from 'node:assert/strict';
import { getLocalDayBounds, normalizeTimeZone } from './local-day.ts';

test('local day bounds use the requested timezone rather than UTC dates', () => {
  const bounds = getLocalDayBounds(new Date('2025-05-15T12:00:00.000Z'), 'Asia/Kolkata');
  assert.equal(bounds.start, '2025-05-14T18:30:00.000Z');
  assert.equal(bounds.end, '2025-05-15T18:30:00.000Z');
});

test('local day bounds account for daylight-saving transitions', () => {
  const bounds = getLocalDayBounds(new Date('2025-03-09T16:00:00.000Z'), 'America/New_York');
  assert.equal(bounds.start, '2025-03-09T05:00:00.000Z');
  assert.equal(bounds.end, '2025-03-10T04:00:00.000Z');
});

test('invalid timezone input safely falls back to UTC', () => {
  assert.equal(normalizeTimeZone('Not/A_Timezone'), 'UTC');
});
