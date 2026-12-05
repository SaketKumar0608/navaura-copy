import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

function normalizePhone(value: unknown) {
  if (typeof value !== 'string') return '';
  const phone = value.trim().replace(/[\s().-]/g, '');
  return /^\+?\d{7,15}$/.test(phone) ? phone : '';
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to manage emergency contacts.' }, { status: 401 });

  const body = await request.json().catch(() => null) as { memberId?: unknown; phoneNumber?: unknown; allowSmsAlerts?: unknown } | null;
  const memberId = typeof body?.memberId === 'string' ? body.memberId : '';
  const phoneNumber = normalizePhone(body?.phoneNumber);
  const allowSmsAlerts = body?.allowSmsAlerts === true;
  if (!memberId) return NextResponse.json({ error: 'Select a Care Circle contact.' }, { status: 400 });
  if (body?.phoneNumber && !phoneNumber) return NextResponse.json({ error: 'Enter a valid phone number, including a country code when needed.' }, { status: 400 });
  if (allowSmsAlerts && !phoneNumber) return NextResponse.json({ error: 'Add a phone number before enabling emergency messages.' }, { status: 400 });

  const { data: member } = await supabase.from('care_circle_members').select('id').eq('id', memberId).eq('mother_user_id', user.id).eq('status', 'active').maybeSingle();
  if (!member) return NextResponse.json({ error: 'Choose an accepted Care Circle contact.' }, { status: 404 });

  if (!phoneNumber) {
    const { error } = await supabase.from('care_circle_emergency_contacts').delete().eq('mother_user_id', user.id).eq('member_id', memberId);
    if (error) return NextResponse.json({ error: 'Could not remove this emergency number.' }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  const { error } = await supabase.from('care_circle_emergency_contacts').upsert({
    mother_user_id: user.id,
    member_id: memberId,
    phone_number: phoneNumber,
    allow_sms_alerts: allowSmsAlerts,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_id' });

  if (error) return NextResponse.json({ error: 'Could not save this emergency contact.' }, { status: 500 });
  return NextResponse.json({ success: true });
}
