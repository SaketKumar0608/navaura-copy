import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
      const { data: logs, error } = await supabase
        .from('feeding_logs')
        .select('*')
        .eq('user_id', user.id)
        .order('logged_at', { ascending: false });

      if (error) {
        console.error('[feeding] Supabase read failed', { requestId, operation: 'read', table: 'feeding_logs', code: error.code, message: error.message });
        return NextResponse.json({ error: 'Saved feeding records are temporarily unavailable.', requestId }, { status: 503 });
      }

      return NextResponse.json({ success: true, data: logs || [] });
    } catch (err) {
      console.error('[feeding] Unexpected read failure', { requestId, errorName: err instanceof Error ? err.name : 'UnknownError' });
      return NextResponse.json({ error: 'Saved feeding records are temporarily unavailable.', requestId }, { status: 503 });
    }
  } catch (err) {
    console.error('Fetch feeding logs error:', err);
    return NextResponse.json({ error: 'Failed to fetch feeding logs' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { babyId, feedingType, durationMinutes, amountMl, foodName, notes } = body;

    if (!feedingType) {
      return NextResponse.json({ error: 'Feeding type is required' }, { status: 400 });
    }

    const { data: babies, error: babiesError } = await supabase.from('babies').select('id').eq('user_id', user.id);
    if (babiesError) {
      console.error('[feeding] Supabase child lookup failed', { requestId, operation: 'resolve_child', table: 'babies', code: babiesError.code, message: babiesError.message });
      return NextResponse.json({ error: 'The selected child could not be verified.', requestId }, { status: 503 });
    }
    const targetBabyId = babyId || (babies?.length === 1 ? babies[0].id : null);
    if (!targetBabyId || !babies?.some((baby) => baby.id === targetBabyId)) {
      return NextResponse.json({ error: babies?.length ? 'Please choose a child before logging this feeding.' : 'No child profile is available to log a feeding.' }, { status: 400 });
    }

    const record = {
      id: crypto.randomUUID(),
      user_id: user.id,
      baby_id: targetBabyId,
      feeding_type: feedingType,
      duration_minutes: durationMinutes ? Number(durationMinutes) : null,
      amount_ml: amountMl ? Number(amountMl) : null,
      food_name: foodName || null,
      notes: notes || '',
      logged_at: new Date().toISOString(),
    };

    const { data: log, error } = await supabase
      .from('feeding_logs')
      .insert(record)
      .select('*')
      .single();

    if (error) {
      console.error('[feeding] Supabase insert failed', { requestId, operation: 'insert', table: 'feeding_logs', code: error.code, message: error.message });
      return NextResponse.json({ success: false, error: 'The feeding record could not be saved. Please try again.', requestId }, { status: 503 });
    }
    return NextResponse.json({ success: true, data: log });
  } catch (err) {
    console.error('[feeding] Unexpected insert failure', { requestId, errorName: err instanceof Error ? err.name : 'UnknownError' });
    return NextResponse.json({ error: 'Failed to save feeding log', requestId }, { status: 500 });
  }
}
