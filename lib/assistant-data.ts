import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getLocalDayBounds, normalizeTimeZone } from './local-day.ts';

type ActivityIntent =
  | { type: 'hydration' }
  | { type: 'mother-meals-today' }
  | { type: 'mother-last-meal' }
  | { type: 'child-today'; childName?: string; unmatchedChildName?: string }
  | { type: 'child-yesterday'; childName?: string; unmatchedChildName?: string }
  | { type: 'child-status'; childName?: string; unmatchedChildName?: string }
  | { type: 'child-last'; childName?: string; unmatchedChildName?: string }
  | { type: 'feeding-routine'; childName?: string; unmatchedChildName?: string };

type FeedingRecord = {
  feeding_type: string;
  food_name: string | null;
  amount_ml: number | null;
  duration_minutes: number | null;
  logged_at: string;
  notes?: string | null;
};

function detectActivityIntent(message: string, childNames: string[]): ActivityIntent | null {
  const text = message.toLocaleLowerCase();
  const mentionsHydration = /\b(water|hydration|fluid intake)\b/.test(text)
    && /\b(logged|recorded|drank|drink|intake|how much|today|total)\b/.test(text);
  if (mentionsHydration) return { type: 'hydration' };

  const asksRoutine = /\b(routine|pattern|summari[sz]e)\b/.test(text) && /\b(feed|feeding|feeds)\b/.test(text);
  const asksToday = /\b(today|today's|this morning|this afternoon|this evening)\b/.test(text);
  const asksStatus = /\b(how is|status|doing today)\b/.test(text);
  const asksLast = /\b(last|most recent)\b/.test(text) && /\b(meal|feed|feeding)\b/.test(text);
  const asksActivity = /\b(eat|ate|food|meal|feed|feeding|fed)\b/.test(text);
  if (!(asksRoutine || asksToday || asksStatus || asksLast || asksActivity)) return null;

  const childName = childNames.find((name) => new RegExp(`(^|[^\\p{L}])${escapeRegex(name)}([^\\p{L}]|$)`, 'iu').test(message));
  const ignoredWords = new Set(['What', 'How', 'When', 'Tell', 'Please', 'Can', 'Could', 'Today', 'Summarize', 'My', 'Baby']);
  const unmatchedChildName = message.match(/\b[A-Z][a-z]{1,}\b/g)?.find((word) => !ignoredWords.has(word) && !childNames.some((name) => name.toLocaleLowerCase() === word.toLocaleLowerCase()));
  const childCue = /\b(baby|babies|child|children|son|daughter|little one)\b/i.test(message);
  const asksMotherMeals = /\b(i|me|my)\b/i.test(message)
    && /\b(eat|ate|food|meal|eaten)\b/.test(text)
    && (asksToday || asksLast || /\b(logged|recorded|saved)\b/.test(text))
    && !childCue && !childName && !unmatchedChildName;
  if (asksMotherMeals) return { type: asksLast ? 'mother-last-meal' : 'mother-meals-today' };
  if (asksActivity && !asksRoutine && !asksToday && !asksStatus && !asksLast && !childCue && !childName && !unmatchedChildName) return null;
  return {
    type: asksRoutine ? 'feeding-routine' : asksLast ? 'child-last' : asksStatus ? 'child-status' : /\byesterday\b/.test(text) ? 'child-yesterday' : 'child-today',
    childName,
    unmatchedChildName,
  };
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function timeLabel(timestamp: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
}

function describeFeeding(record: FeedingRecord, timeZone: string) {
  const label = record.food_name || record.feeding_type;
  const amount = record.amount_ml ? `, ${record.amount_ml} ml` : '';
  const duration = record.duration_minutes ? `, ${record.duration_minutes} minutes` : '';
  return `${label}${amount}${duration} at ${timeLabel(record.logged_at, timeZone)}`;
}

export function isPersonalActivityQuestion(message: string, childNames: string[] = []) {
  return detectActivityIntent(message, childNames) !== null;
}

export async function answerPersonalActivityQuestion({
  supabase,
  user,
  message,
  timeZone: requestedTimeZone,
}: {
  supabase: SupabaseClient;
  user: User | null;
  message: string;
  timeZone?: unknown;
}): Promise<string | null> {
  const timeZone = normalizeTimeZone(requestedTimeZone);
  const day = getLocalDayBounds(new Date(), timeZone);

  if (!user) {
    return isPersonalActivityQuestion(message)
      ? 'Please sign in so I can securely check your saved activity records.'
      : null;
  }

  const { data: babies, error: babiesError } = await supabase
    .from('babies')
    .select('id, name')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });
  if (babiesError) throw new Error('Unable to retrieve child profiles.');

  const childNames = (babies || []).map((baby: { name: string }) => baby.name);
  const intent = detectActivityIntent(message, childNames);
  if (!intent) return null;

  if (intent.type === 'hydration') {
    const { data: logs, error } = await supabase
      .from('hydration_logs')
      .select('amount_ml, beverage_type, logged_at')
      .eq('user_id', user.id)
      .gte('logged_at', day.start)
      .lt('logged_at', day.end)
      .order('logged_at', { ascending: true });
    if (error) throw new Error('Unable to retrieve hydration records.');
    const total = (logs || []).reduce((sum: number, row: { amount_ml: number | string }) => sum + Number(row.amount_ml || 0), 0);
    if (!logs?.length) return 'I couldn’t find any hydration entries logged for you today.';
    const entries = logs.map((row: { amount_ml: number; beverage_type: string; logged_at: string }) => `${row.amount_ml} ml${row.beverage_type && row.beverage_type !== 'water' ? ` of ${row.beverage_type}` : ''} at ${timeLabel(row.logged_at, timeZone)}`);
    return `You have logged ${total} ml today: ${entries.join('; ')}.`;
  }

  if (intent.type === 'mother-meals-today' || intent.type === 'mother-last-meal') {
    let query = supabase
      .from('meals')
      .select('food_name, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: intent.type !== 'mother-last-meal' });
    if (intent.type === 'mother-last-meal') query = query.limit(1);
    else query = query.gte('created_at', day.start).lt('created_at', day.end);
    const { data: meals, error } = await query;
    if (error) throw new Error('Unable to retrieve saved meal records.');
    if (!meals?.length) return intent.type === 'mother-last-meal'
      ? 'I couldn’t find a saved meal record for you.'
      : 'I couldn’t find any meals saved for you today.';
    const summary = meals.map((meal: { food_name: string; created_at: string }) => `${meal.food_name} at ${timeLabel(meal.created_at, timeZone)}`).join('; ');
    return intent.type === 'mother-last-meal' ? `Your latest saved meal was ${summary}.` : `Your saved meals today are: ${summary}.`;
  }

  if (intent.type === 'feeding-routine') {
    const weekStart = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: logs, error } = await supabase
      .from('feeding_logs')
      .select('baby_id, feeding_type, food_name, amount_ml, duration_minutes, logged_at')
      .eq('user_id', user.id)
      .gte('logged_at', weekStart)
      .lt('logged_at', day.end)
      .order('logged_at', { ascending: false })
      .limit(100);
    if (error) throw new Error('Unable to retrieve feeding records.');
    if (!logs?.length) return 'I couldn’t find feeding records from the past seven days.';
    const byChild = (babies || []).map((baby: { id: string; name: string }) => {
      const childLogs = (logs as (FeedingRecord & { baby_id: string })[]).filter((row) => row.baby_id === baby.id);
      return childLogs.length ? `${baby.name}: ${childLogs.length} recorded feed${childLogs.length === 1 ? '' : 's'}` : `${baby.name}: no feeds recorded in this period`;
    });
    return `Over the past seven days, ${byChild.join('; ')}.`;
  }

  if (intent.unmatchedChildName) {
    return `I couldn’t find a registered child named ${intent.unmatchedChildName}.`;
  }

  const child = intent.childName
    ? (babies || []).find((baby: { name: string }) => baby.name.toLocaleLowerCase() === intent.childName?.toLocaleLowerCase())
    : (babies || []).length === 1 ? babies?.[0] : null;
  if (!child) {
    return (babies || []).length > 1
      ? `Which child should I check: ${(babies || []).map((baby: { name: string }) => baby.name).join(' or ')}?`
      : intent.childName ? `I couldn’t find a registered child named ${intent.childName}.` : 'I couldn’t find a registered child profile to check.';
  }

  const childDay = intent.type === 'child-yesterday'
    ? getLocalDayBounds(new Date(new Date(day.start).getTime() - 1), timeZone)
    : day;
  let query = supabase
    .from('feeding_logs')
    .select('feeding_type, food_name, amount_ml, duration_minutes, logged_at, notes')
    .eq('user_id', user.id)
    .eq('baby_id', child.id)
    .order('logged_at', { ascending: intent.type !== 'child-last' });
  if (intent.type === 'child-last') query = query.limit(1);
  else query = query.gte('logged_at', childDay.start).lt('logged_at', childDay.end);

  const { data: logs, error } = await query;
  if (error) throw new Error('Unable to retrieve feeding records.');
  if (!logs?.length) {
    if (intent.type === 'child-status') return `I couldn’t find any feeding entries for ${child.name} today. The database doesn’t have child-specific wellness check-ins to summarize.`;
    return intent.type === 'child-last'
      ? `I couldn’t find a recorded meal or feed for ${child.name}.`
      : `I couldn’t find any feeding entries logged for ${child.name} ${intent.type === 'child-yesterday' ? 'yesterday' : 'today'}.`;
  }

  const summary = (logs as FeedingRecord[]).map((row) => describeFeeding(row, timeZone)).join('; ');
  if (intent.type === 'child-last') return `${child.name}’s latest recorded feed was ${summary}.`;
  if (intent.type === 'child-status') return `Today, ${child.name} has ${logs.length} recorded feed${logs.length === 1 ? '' : 's'}: ${summary}. The database doesn’t have child-specific wellness check-ins to summarize.`;
  return `${intent.type === 'child-yesterday' ? 'Yesterday' : 'Today'}, ${child.name} has ${logs.length} recorded feed${logs.length === 1 ? '' : 's'}: ${summary}.`;
}
