import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getChildFoodLogs, getChildDailySummary, getHydrationLogs, getLastFeeding, resolveRecordQuestion } from './assistant-tools.ts';

function fakeDb(rows: Record<string, Record<string, unknown>[]>, failedTable?: string) {
  const queries: Array<{ table: string; filters: Record<string, unknown> }> = [];
  return {
    queries,
    client: {
      from(table: string) {
        const filters: Record<string, unknown> = {};
        const record = { table, filters };
        queries.push(record);
        const query: Record<string, (...args: unknown[]) => unknown> = {};
        for (const method of ['select', 'order', 'limit']) query[method] = () => query;
        query.eq = (key, value) => { filters[String(key)] = value; return query; };
        query.gte = (key, value) => { filters[`${String(key)}_gte`] = value; return query; };
        query.lt = (key, value) => { filters[`${String(key)}_lt`] = value; return query; };
        const result = () => {
          if (table === failedTable) return { data: null, error: new Error('db failed') };
          const data = (rows[table] || []).filter((row) => Object.entries(filters).every(([key, expected]) => {
            if (key.endsWith('_gte')) return String(row[key.slice(0, -4)]) >= String(expected);
            if (key.endsWith('_lt')) return String(row[key.slice(0, -3)]) < String(expected);
            return row[key] === expected;
          }));
          return { data, error: null };
        };
        query.maybeSingle = () => Promise.resolve(result()).then(({ data, error }) => ({ data: Array.isArray(data) ? data[0] || null : data, error }));
        query.then = (resolve) => Promise.resolve(result()).then(resolve as (value: unknown) => unknown);
        return query;
      },
    } as unknown as SupabaseClient,
  };
}

const user = { id: 'mother-1' } as User;
const children = [
  { id: 'ava-id', name: 'Ava', user_id: user.id, created_at: '2026-01-01' },
  { id: 'mira-id', name: 'Mira', user_id: user.id, created_at: '2026-01-01' },
];

test('child food lookups enforce owner and child filters, local date and empty result', async () => {
  const db = fakeDb({ babies: children, feeding_logs: [], meals: [], food_introductions: [] });
  const result = await getChildFoodLogs({ supabase: db.client, user }, 'ava-id', { date: '2025-05-15', timeZone: 'Asia/Kolkata' });
  assert.equal(result.empty, true);
  assert.equal(result.date, '2025-05-15');
  const feeding = db.queries.find((entry) => entry.table === 'feeding_logs');
  assert.equal(feeding?.filters.user_id, user.id);
  assert.equal(feeding?.filters.baby_id, 'ava-id');
  assert.equal(feeding?.filters.logged_at_gte, '2025-05-14T18:30:00.000Z');
  assert.equal(feeding?.filters.logged_at_lt, '2025-05-15T18:30:00.000Z');
});

test('child ownership is checked before any child records can be returned', async () => {
  const db = fakeDb({ babies: [{ ...children[0], user_id: 'someone-else' }], feeding_logs: [], meals: [], food_introductions: [] });
  await assert.rejects(getChildFoodLogs({ supabase: db.client, user }, 'ava-id'), /could not be found in your account/);
  assert.equal(db.queries.length, 1);
});

test('a failed optional food source does not discard successful feeding records', async () => {
  const today = new Date().toISOString();
  const db = fakeDb({
    babies: children,
    feeding_logs: [{ id: 'feed-real-to-this-test', user_id: user.id, baby_id: 'ava-id', feeding_type: 'solids', food_name: 'Rice and lentils', logged_at: today }],
    meals: [],
    food_introductions: [],
  }, 'meals');
  const result = await getChildFoodLogs({ supabase: db.client, user }, 'ava-id');
  assert.equal(result.feedingLogs.length, 1);
  assert.equal(result.feedingLogs[0].food_name, 'Rice and lentils');
  assert.equal(result.sourceStatus.feedingLogs, true);
  assert.equal(result.sourceStatus.meals, false);
  assert.equal(result.sourceStatus.foodIntroductions, true);
  assert.equal(result.complete, false);
  assert.equal(result.empty, false);
});

test('hydration totals distinguish no records from a database error', async () => {
  const emptyDb = fakeDb({ hydration_logs: [] });
  assert.deepEqual(await getHydrationLogs({ supabase: emptyDb.client, user }, { date: '2025-05-15', timeZone: 'Asia/Kolkata' }).then((value) => [value.totalMl, value.empty]), [0, true]);
  const failedDb = fakeDb({}, 'hydration_logs');
  await assert.rejects(getHydrationLogs({ supabase: failedDb.client, user }), /Unable to retrieve hydration records/);
});

test('last feeding and daily summary use authenticated child records', async () => {
  const feeding = { id: 'feed-1', baby_id: 'ava-id', user_id: user.id, feeding_type: 'formula', logged_at: '2025-05-15T09:00:00.000Z' };
  const db = fakeDb({ babies: children, feeding_logs: [feeding], meals: [], food_introductions: [] });
  const latest = await getLastFeeding({ supabase: db.client, user }, 'ava-id');
  assert.equal(latest.feeding?.id, 'feed-1');
  const summary = await getChildDailySummary({ supabase: db.client, user }, 'ava-id', { date: '2025-05-15', timeZone: 'UTC' });
  assert.equal(summary.feedingCount, 1);
  assert.equal(summary.wellnessDataAvailable, false);
});

test('record question resolver chooses tools and does not guess among children', async () => {
  const db = fakeDb({ babies: children });
  const context = { supabase: db.client, user };
  const todayInKolkata = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  assert.deepEqual(await resolveRecordQuestion(context, 'How much water have I logged today?', 'Asia/Kolkata'), { toolName: 'getHydrationLogs', parameters: { date: todayInKolkata } });
  assert.deepEqual(await resolveRecordQuestion(context, 'When did Ava last feed?', 'UTC'), { toolName: 'getLastFeeding', parameters: { childId: 'ava-id' } });
  const ambiguous = await resolveRecordQuestion(context, 'What did my baby eat today?', 'UTC');
  assert.match(ambiguous?.error || '', /Ava or Mira/);
  assert.equal(await resolveRecordQuestion(context, 'What should I feed my baby?', 'UTC'), null);
});
