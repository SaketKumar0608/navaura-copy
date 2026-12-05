import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getLocalDayBounds, getLocalDateBounds, normalizeTimeZone } from './local-day.ts';

export type AssistantToolContext = {
  supabase: SupabaseClient;
  user: User;
  requestId?: string;
};

type DateOptions = { date?: unknown; timeZone?: unknown };
type DatabaseError = { code?: string; message: string; details?: string | null; hint?: string | null };

function logDatabaseFailure(operation: string, table: string, error: DatabaseError | unknown, requestId?: string) {
  const dbError = error && typeof error === 'object' ? error as Partial<DatabaseError> : {};
  console.error('[assistant-data] Supabase query failed', {
    requestId,
    operation,
    table,
    code: dbError.code || 'unknown',
    message: dbError.message || (error instanceof Error ? error.message : 'Unknown database error'),
    details: dbError.details || undefined,
    hint: dbError.hint || undefined,
  });
}

async function readRows<Row>(
  context: AssistantToolContext,
  operation: string,
  table: string,
  query: PromiseLike<{ data: Row[] | null; error: DatabaseError | null }>,
) {
  try {
    const { data, error } = await query;
    if (error) {
      logDatabaseFailure(operation, table, error, context.requestId);
      return { rows: [] as Row[], failed: true };
    }
    return { rows: data || [], failed: false };
  } catch (error) {
    logDatabaseFailure(operation, table, error, context.requestId);
    return { rows: [] as Row[], failed: true };
  }
}

export async function resolveRecordQuestion(context: AssistantToolContext, message: string, timeZone?: unknown) {
  const text = message.toLocaleLowerCase();
  if (!/\b(did|have i|logged|recorded|today|yesterday|last|most recent|status|doing|how much|intake|water|hydration|summari[sz]e)\b/.test(text)) return null;
  if (!/\b(water|hydration|fluid intake)\b/.test(text) || !/\b(logged|recorded|drank|drink|intake|how much|today|yesterday|any)\b/.test(text)) {
    if (!/\b(eat|ate|food|meal|feed|feeding|fed|status|doing)\b/.test(text)) return null;
  }
  const zone = normalizeTimeZone(timeZone);
  const childResult = await context.supabase.from('babies').select('id, name').eq('user_id', context.user.id).order('created_at', { ascending: true });
  if (childResult.error) {
    logDatabaseFailure('resolve_record_question', 'babies', childResult.error, context.requestId);
    throw new Error('Unable to retrieve child profiles.');
  }
  const children = (childResult.data || []) as Array<{ id: string; name: string }>;
  const child = children.find((item) => new RegExp(`(^|[^\\p{L}])${item.name.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu').test(message));
  const ignoredNames = new Set(['What', 'How', 'When', 'Tell', 'Please', 'Can', 'Could', 'Today', 'Yesterday', 'Summarize', 'My', 'Baby', 'Have']);
  const mentionedName = message.match(/\b[A-Z][a-z]{1,}\b/g)?.find((word) => !ignoredNames.has(word) && !children.some((item) => item.name.toLocaleLowerCase() === word.toLocaleLowerCase()));
  const isHydration = /\b(water|hydration|fluid intake)\b/.test(text) && /\b(logged|recorded|drank|drink|intake|how much|today|yesterday|any)\b/.test(text);
  if (isHydration) return { toolName: 'getHydrationLogs' as const, parameters: { date: requestedDate(text, zone) } };
  if (mentionedName) return { error: `I couldn't find a registered child named ${mentionedName}.` };
  const isLast = /\b(last|most recent)\b/.test(text) && /\b(feed|feeding|fed)\b/.test(text);
  const childStatus = /\b(how is|status|doing)\b/.test(text);
  const target = child || (children.length === 1 ? children[0] : null);
  if (!target) return { error: children.length > 1 ? `Please specify which child: ${children.map((item) => item.name).join(' or ')}.` : 'No child profile is available to check.' };
  if (isLast) return { toolName: 'getLastFeeding' as const, parameters: { childId: target.id } };
  if (childStatus) return { toolName: 'getChildDailySummary' as const, parameters: { childId: target.id, date: requestedDate(text, zone) } };
  return { toolName: 'getChildFoodLogs' as const, parameters: { childId: target.id, date: requestedDate(text, zone) } };
}

function requestedDate(text: string, timeZone: string) {
  const explicit = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (explicit) return explicit[1];
  const nowLocal = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [year, month, day] = nowLocal.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - (/\byesterday\b/.test(text) ? 1 : 0)));
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(date);
}

function dateBounds({ date, timeZone }: DateOptions) {
  const zone = normalizeTimeZone(timeZone);
  if (date === undefined || date === null || date === '') {
    return { ...getLocalDayBounds(new Date(), zone), date: new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date()), timeZone: zone };
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must use YYYY-MM-DD format.');
  return { ...getLocalDateBounds(date, zone), date, timeZone: zone };
}

async function ownedChild(context: AssistantToolContext, childId: string) {
  const { supabase, user } = context;
  if (typeof childId !== 'string' || !childId.trim()) throw new Error('A child ID is required.');
  const { data, error } = await supabase.from('babies').select('id, name').eq('id', childId).eq('user_id', user.id).maybeSingle();
  if (error) {
    logDatabaseFailure('verify_child_ownership', 'babies', error, context.requestId);
    throw new Error('Unable to verify child ownership.');
  }
  if (!data) throw new Error('That child profile could not be found in your account.');
  return data as { id: string; name: string };
}

export async function getChildFoodLogs(context: AssistantToolContext, childId: string, options: DateOptions = {}) {
  const child = await ownedChild(context, childId);
  const bounds = dateBounds(options);
  const [feedings, meals, introductions] = await Promise.all([
    readRows(context, 'get_child_food_logs', 'feeding_logs', context.supabase
      .from('feeding_logs').select('id, feeding_type, food_name, amount_ml, duration_minutes, notes, logged_at')
      .eq('user_id', context.user.id).eq('baby_id', child.id).gte('logged_at', bounds.start).lt('logged_at', bounds.end).order('logged_at', { ascending: true })),
    readRows(context, 'get_child_food_logs', 'meals', context.supabase
      .from('meals').select('id, food_name, created_at, analysis')
      .eq('user_id', context.user.id).eq('baby_id', child.id).gte('created_at', bounds.start).lt('created_at', bounds.end).order('created_at', { ascending: true })),
    readRows(context, 'get_child_food_logs', 'food_introductions', context.supabase
      .from('food_introductions').select('id, food_name, status, preparation, texture, reaction_notes, introduced_date')
      .eq('user_id', context.user.id).eq('baby_id', child.id).eq('introduced_date', bounds.date).order('created_at', { ascending: true })),
  ]);
  const failed = feedings.failed || meals.failed || introductions.failed;
  const hasRows = feedings.rows.length > 0 || meals.rows.length > 0 || introductions.rows.length > 0;
  return {
    child,
    date: bounds.date,
    timeZone: bounds.timeZone,
    feedingLogs: feedings.rows,
    scannedMeals: meals.rows,
    foodIntroductions: introductions.rows,
    sourceStatus: { feedingLogs: !feedings.failed, meals: !meals.failed, foodIntroductions: !introductions.failed },
    complete: !failed,
    empty: !failed && !hasRows,
  };
}

export async function getHydrationLogs(context: AssistantToolContext, options: DateOptions = {}) {
  const bounds = dateBounds(options);
  const result = await readRows(context, 'get_hydration_logs', 'hydration_logs', context.supabase.from('hydration_logs').select('id, amount_ml, beverage_type, logged_at').eq('user_id', context.user.id).gte('logged_at', bounds.start).lt('logged_at', bounds.end).order('logged_at', { ascending: true }));
  if (result.failed) throw new Error('Unable to retrieve hydration records.');
  const logs = result.rows;
  return { date: bounds.date, timeZone: bounds.timeZone, logs, totalMl: logs.reduce((sum: number, item: { amount_ml: number | string }) => sum + Number(item.amount_ml || 0), 0), empty: logs.length === 0 };
}

export async function getChildDailySummary(context: AssistantToolContext, childId: string, options: DateOptions = {}) {
  const foodRecords = await getChildFoodLogs(context, childId, options);
  return { child: foodRecords.child, date: foodRecords.date, timeZone: foodRecords.timeZone, feedingCount: foodRecords.feedingLogs.length, foodRecords, wellnessCheckIns: [], wellnessDataAvailable: false, empty: foodRecords.empty };
}

export async function getLastFeeding(context: AssistantToolContext, childId: string) {
  const child = await ownedChild(context, childId);
  try {
    const { data, error } = await context.supabase.from('feeding_logs').select('id, feeding_type, food_name, amount_ml, duration_minutes, notes, logged_at').eq('user_id', context.user.id).eq('baby_id', child.id).order('logged_at', { ascending: false }).limit(1).maybeSingle();
    if (error) {
      logDatabaseFailure('get_last_feeding', 'feeding_logs', error, context.requestId);
      throw new Error('Unable to retrieve the latest feeding record.');
    }
    return { child, feeding: data || null, empty: !data };
  } catch (error) {
    if (error instanceof Error && error.message === 'Unable to retrieve the latest feeding record.') throw error;
    logDatabaseFailure('get_last_feeding', 'feeding_logs', error, context.requestId);
    throw new Error('Unable to retrieve the latest feeding record.');
  }
}
