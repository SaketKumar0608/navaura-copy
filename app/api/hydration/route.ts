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

    const { data: logs, error } = await supabase
      .from('hydration_logs')
      .select('*')
      .eq('user_id', user.id)
      .order('logged_at', { ascending: false });

    if (error) {
      console.error('[hydration] Supabase read failed', { requestId, operation: 'read', table: 'hydration_logs', code: error.code, message: error.message });
      return NextResponse.json({ error: 'Saved hydration records are temporarily unavailable.', requestId }, { status: 503 });
    }
    return NextResponse.json({ success: true, data: logs || [] });
  } catch (err) {
    console.error('[hydration] Unexpected read failure', { requestId, errorName: err instanceof Error ? err.name : 'UnknownError' });
    return NextResponse.json({ error: 'Failed to fetch hydration logs', requestId }, { status: 500 });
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
    const { amountMl, beverageType } = body;

    if (!Number.isFinite(Number(amountMl)) || Number(amountMl) <= 0) {
      return NextResponse.json({ error: 'Valid water amount in mL is required' }, { status: 400 });
    }

    const record = {
      id: crypto.randomUUID(),
      user_id: user.id,
      amount_ml: Number(amountMl),
      beverage_type: beverageType || 'water',
      logged_at: new Date().toISOString(),
    };

    const { data: log, error } = await supabase
      .from('hydration_logs')
      .insert(record)
      .select('*')
      .single();

    if (error) {
      console.error('[hydration] Supabase insert failed', { requestId, operation: 'insert', table: 'hydration_logs', code: error.code, message: error.message });
      return NextResponse.json({ success: false, error: 'The hydration record could not be saved. Please try again.', requestId }, { status: 503 });
    }
    return NextResponse.json({ success: true, data: log });
  } catch (err) {
    console.error('[hydration] Unexpected insert failure', { requestId, errorName: err instanceof Error ? err.name : 'UnknownError' });
    return NextResponse.json({ error: 'Failed to save hydration log', requestId }, { status: 500 });
  }
}
