import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const MAX_CONCERN_LENGTH = 500;
const MAX_SYMPTOM_LENGTH = 1200;
const MAX_NOTE_LENGTH = 1200;

function optionalText(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to use Mom’s SOS.' }, { status: 401 });

  const [eventsResult, membersResult] = await Promise.all([
    supabase.from('sos_events').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
    supabase.from('care_circle_members').select('id, contact_name, relationship').eq('mother_user_id', user.id).eq('status', 'active').order('created_at', { ascending: false }),
  ]);

  if (eventsResult.error) {
    return NextResponse.json({ error: 'Mom’s SOS database migration is required before saving emergency notes.' }, { status: 503 });
  }
  if (membersResult.error) {
    return NextResponse.json({ error: 'Care Circle is not available yet. Apply its database migrations first.' }, { status: 503 });
  }

  const members = membersResult.data ?? [];
  const memberIds = members.map((member) => member.id);
  let contacts: Array<{ memberId: string; name: string; relationship: string; phoneNumber: string; allowSmsAlerts: boolean }> = [];

  if (memberIds.length > 0) {
    const { data: contactRows, error } = await supabase
      .from('care_circle_emergency_contacts')
      .select('member_id, phone_number, allow_sms_alerts')
      .eq('mother_user_id', user.id)
      .in('member_id', memberIds);
    if (error) return NextResponse.json({ error: 'Mom’s SOS contact migration is required.' }, { status: 503 });
    const byMember = new Map((contactRows ?? []).map((row) => [row.member_id, row]));
    contacts = members.map((member) => {
      const row = byMember.get(member.id);
      return {
        memberId: member.id,
        name: member.contact_name,
        relationship: member.relationship,
        phoneNumber: row?.phone_number ?? '',
        allowSmsAlerts: row?.allow_sms_alerts ?? false,
      };
    });
  }

  return NextResponse.json({ events: eventsResult.data ?? [], contacts });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to save an emergency note.' }, { status: 401 });

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const childId = typeof body?.childId === 'string' ? body.childId : null;
  let childName: string | null = null;

  if (childId) {
    const { data: child, error } = await supabase.from('babies').select('id, name').eq('id', childId).eq('user_id', user.id).maybeSingle();
    if (error || !child) return NextResponse.json({ error: 'Choose one of your saved child profiles.' }, { status: 400 });
    childName = child.name;
  }

  const latitude = typeof body?.latitude === 'number' ? body.latitude : null;
  const longitude = typeof body?.longitude === 'number' ? body.longitude : null;
  if ((latitude === null) !== (longitude === null)
    || (latitude !== null && (latitude < -90 || latitude > 90))
    || (longitude !== null && (longitude < -180 || longitude > 180))) {
    return NextResponse.json({ error: 'The location coordinates are invalid.' }, { status: 400 });
  }

  const startedAt = typeof body?.startedAt === 'string' && body.startedAt ? new Date(body.startedAt).toISOString() : null;
  if (typeof body?.startedAt === 'string' && body.startedAt && !startedAt) {
    return NextResponse.json({ error: 'Enter a valid start time.' }, { status: 400 });
  }

  const { data: event, error } = await supabase.from('sos_events').insert({
    user_id: user.id,
    child_id: childId,
    child_name: childName,
    concern: optionalText(body?.concern, MAX_CONCERN_LENGTH),
    symptoms: optionalText(body?.symptoms, MAX_SYMPTOM_LENGTH),
    started_at: startedAt,
    location_label: optionalText(body?.locationLabel, 250) || null,
    latitude,
    longitude,
    contacted_provider: optionalText(body?.contactedProvider, 180) || null,
    follow_up_notes: optionalText(body?.followUpNotes, MAX_NOTE_LENGTH) || null,
  }).select('*').single();

  if (error || !event) return NextResponse.json({ error: 'Could not save this emergency note.' }, { status: 500 });
  return NextResponse.json({ event }, { status: 201 });
}
