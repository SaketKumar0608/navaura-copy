import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { answerPersonalActivityQuestion, isPersonalActivityQuestion } from './assistant-data.ts';

function makeSupabase(rows: Record<string, unknown[]>, captured: Array<{ table: string; filters: Record<string, unknown> }> = []) {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      captured.push({ table, filters });
      const query: Record<string, (...args: unknown[]) => unknown> = {};
      for (const method of ['select', 'order', 'limit']) query[method] = () => query;
      query.eq = (column, value) => { filters[column as string] = value; return query; };
      query.gte = (column, value) => { filters[`${String(column)}_gte`] = value; return query; };
      query.lt = (column, value) => { filters[`${String(column)}_lt`] = value; return query; };
      query.then = (resolve) => {
        const data = (rows[table] || []).filter((row) => Object.entries(filters).every(([key, expected]) => {
          const record = row as Record<string, unknown>;
          if (key.endsWith('_gte')) return String(record[key.slice(0, -4)]) >= String(expected);
          if (key.endsWith('_lt')) return String(record[key.slice(0, -3)]) < String(expected);
          return record[key] === expected;
        }));
        return Promise.resolve({ data, error: null }).then(resolve as (value: unknown) => unknown);
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

test('recognizes the example activity questions as record-dependent', () => {
  for (const question of [
    'What did Ava eat today?',
    'How much water have I logged today?',
    'How is Mira doing today?',
    "What was Ava's last recorded meal?",
    'When did Mira last feed?',
    'Can you summarize my baby’s feeding routine?',
  ]) assert.equal(isPersonalActivityQuestion(question), true, question);
  assert.equal(isPersonalActivityQuestion('What should I eat tomorrow?'), false);
});

test('activity lookup scopes child and hydration queries to the authenticated user', async () => {
  const now = new Date().toISOString();
  const captured: Array<{ table: string; filters: Record<string, unknown> }> = [];
  const supabase = makeSupabase({
    babies: [{ id: 'child-a', name: 'Ava', user_id: 'authenticated-user' }, { id: 'child-b', name: 'Mira', user_id: 'authenticated-user' }],
    feeding_logs: [
      { user_id: 'authenticated-user', baby_id: 'child-a', feeding_type: 'solids', food_name: 'Food recorded for Ava', amount_ml: null, duration_minutes: null, logged_at: now },
      { user_id: 'authenticated-user', baby_id: 'child-b', feeding_type: 'solids', food_name: 'Food recorded for Mira', amount_ml: null, duration_minutes: null, logged_at: now },
    ],
    hydration_logs: [{ user_id: 'authenticated-user', amount_ml: 375, beverage_type: 'water', logged_at: now }],
  }, captured);
  const user = { id: 'authenticated-user' } as User;

  const childReply = await answerPersonalActivityQuestion({ supabase, user, message: 'What did Ava eat today?', timeZone: 'Asia/Kolkata' });
  assert.match(childReply || '', /Food recorded for Ava/);
  assert.doesNotMatch(childReply || '', /Food recorded for Mira/);
  assert.ok(captured.find((entry) => entry.table === 'feeding_logs')?.filters.user_id === user.id);
  assert.ok(captured.find((entry) => entry.table === 'feeding_logs')?.filters.baby_id === 'child-a');

  const hydrationReply = await answerPersonalActivityQuestion({ supabase, user, message: 'How much water have I logged today?', timeZone: 'Asia/Kolkata' });
  assert.match(hydrationReply || '', /375 ml/);
  assert.ok(captured.find((entry) => entry.table === 'hydration_logs')?.filters.user_id === user.id);
});

test('missing activity records are reported honestly', async () => {
  const supabase = makeSupabase({ babies: [{ id: 'child-a', name: 'Ava', user_id: 'authenticated-user' }], feeding_logs: [], hydration_logs: [] });
  const user = { id: 'authenticated-user' } as User;
  const reply = await answerPersonalActivityQuestion({ supabase, user, message: 'What did Ava eat today?', timeZone: 'Asia/Kolkata' });
  assert.match(reply || '', /couldn’t find any feeding entries logged for Ava today/i);
});

test('an unregistered child name is never redirected to another child’s records', async () => {
  const supabase = makeSupabase({ babies: [{ id: 'child-a', name: 'Ava', user_id: 'authenticated-user' }], feeding_logs: [] });
  const user = { id: 'authenticated-user' } as User;
  const reply = await answerPersonalActivityQuestion({ supabase, user, message: 'What did Zara eat today?', timeZone: 'Asia/Kolkata' });
  assert.match(reply || '', /couldn’t find a registered child named Zara/i);
});
