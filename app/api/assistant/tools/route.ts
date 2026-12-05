import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getChildDailySummary, getChildFoodLogs, getHydrationLogs, getLastFeeding } from '@/lib/assistant-tools';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      console.warn('[assistant-tools] Authentication required', { requestId, authCode: authError?.code || undefined });
      return NextResponse.json({ success: false, error: 'Sign in to retrieve saved health records.', requestId }, { status: 401 });
    }
    const body = await request.json();
    const parameters = body?.parameters && typeof body.parameters === 'object' ? body.parameters : {};
    const context = { supabase, user, requestId };
    const childId = typeof parameters.childId === 'string' ? parameters.childId : '';
    let data: unknown;
    switch (body?.toolName) {
      case 'getChildFoodLogs': data = await getChildFoodLogs(context, childId, { date: parameters.date, timeZone: body.timeZone }); break;
      case 'getHydrationLogs': data = await getHydrationLogs(context, { date: parameters.date, timeZone: body.timeZone }); break;
      case 'getChildDailySummary': data = await getChildDailySummary(context, childId, { date: parameters.date, timeZone: body.timeZone }); break;
      case 'getLastFeeding': data = await getLastFeeding(context, childId); break;
      default: return NextResponse.json({ success: false, error: 'Unknown record lookup tool.' }, { status: 400 });
    }
    return NextResponse.json({ success: true, data, requestId });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to retrieve saved records.';
    const status = message.includes('could not be found') ? 404 : message.includes('Date ') || message.includes('child ID') ? 400 : 500;
    console.error('[assistant-tools] Record lookup failed', { requestId, errorName: error instanceof Error ? error.name : 'UnknownError', message });
    return NextResponse.json({ success: false, error: message, requestId }, { status });
  }
}
