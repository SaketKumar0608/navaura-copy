import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const allowedFields = new Set(['child_name', 'concern', 'symptoms', 'allergies', 'medical_history', 'medications', 'recent_records', 'location', 'timestamp']);

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to prepare a share.' }, { status: 401 });

  const body = await request.json().catch(() => null) as { eventId?: unknown; memberId?: unknown; channel?: unknown; fields?: unknown } | null;
  const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
  const channel = body?.channel === 'sms_composer' || body?.channel === 'device_share_sheet' ? body.channel : '';
  const memberId = typeof body?.memberId === 'string' ? body.memberId : null;
  const fields = Array.isArray(body?.fields) ? body.fields.filter((field): field is string => typeof field === 'string' && allowedFields.has(field)) : [];
  if (!eventId || !channel || fields.length === 0) return NextResponse.json({ error: 'Select the details to share.' }, { status: 400 });

  const { data: event } = await supabase.from('sos_events').select('id').eq('id', eventId).eq('user_id', user.id).maybeSingle();
  if (!event) return NextResponse.json({ error: 'Save the emergency note before sharing.' }, { status: 404 });

  if (channel === 'sms_composer') {
    if (!memberId) return NextResponse.json({ error: 'Choose an emergency contact.' }, { status: 400 });
    const [{ data: member }, { data: smsContact }] = await Promise.all([
      supabase.from('care_circle_members').select('id').eq('id', memberId).eq('mother_user_id', user.id).eq('status', 'active').maybeSingle(),
      supabase.from('care_circle_emergency_contacts').select('member_id, phone_number, allow_sms_alerts').eq('mother_user_id', user.id).eq('member_id', memberId).maybeSingle(),
    ]);
    if (!member || !smsContact?.phone_number || !smsContact.allow_sms_alerts) {
      return NextResponse.json({ error: 'This contact is not enabled for emergency messages.' }, { status: 403 });
    }
  }

  const { error } = await supabase.from('sos_share_consents').insert({
    user_id: user.id,
    event_id: eventId,
    recipient_member_id: memberId,
    channel,
    shared_fields: [...new Set(fields)],
    status: 'prepared',
  });
  if (error) return NextResponse.json({ error: 'Could not record sharing consent.' }, { status: 500 });
  return NextResponse.json({ success: true, status: 'prepared' });
}
