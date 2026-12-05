import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in to view your care circle.' }, { status: 401 });

  const [owned, sharedWithMe] = await Promise.all([
    supabase.from('care_circle_members').select('*').eq('mother_user_id', user.id).order('created_at', { ascending: false }),
    supabase.from('care_circle_members').select('*').eq('contact_user_id', user.id).eq('status', 'active').order('created_at', { ascending: false }),
  ]);

  if (owned.error || sharedWithMe.error) {
    return NextResponse.json({ error: 'Care Circle is not ready yet. Apply the latest database migration first.' }, { status: 503 });
  }

  return NextResponse.json({ owned: owned.data ?? [], sharedWithMe: sharedWithMe.data ?? [] });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in to invite a contact.' }, { status: 401 });

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const contactName = typeof body?.contactName === 'string' ? body.contactName.trim() : '';
  const contactEmail = typeof body?.contactEmail === 'string' ? body.contactEmail.trim().toLowerCase() : '';
  const relationship = typeof body?.relationship === 'string' ? body.relationship.trim() : 'Care team';

  if (contactName.length < 2 || contactName.length > 80) {
    return NextResponse.json({ error: 'Enter a contact name between 2 and 80 characters.' }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.length > 254) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }
  if (contactEmail === user.email?.toLowerCase()) {
    return NextResponse.json({ error: 'Use a different email address for your contact.' }, { status: 400 });
  }

  const flags = {
    share_maternal: body?.shareMaternal === true,
    share_wellness: body?.shareWellness === true,
    share_nutrition: body?.shareNutrition === true,
    share_baby: body?.shareBaby === true,
  };
  const token = randomBytes(32).toString('base64url');
  const { data: member, error: memberError } = await supabase
    .from('care_circle_members')
    .insert({
      mother_user_id: user.id,
      contact_name: contactName,
      contact_email: contactEmail,
      relationship: relationship.slice(0, 60) || 'Care team',
      ...flags,
    })
    .select('id, contact_name, contact_email, relationship, status, share_maternal, share_wellness, share_nutrition, share_baby, created_at')
    .single();

  if (memberError || !member) {
    return NextResponse.json({ error: 'Could not create the invitation. Apply the latest database migration and try again.' }, { status: 503 });
  }

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { error: inviteError } = await supabase.from('care_circle_invites').insert({
    member_id: member.id,
    token_hash: hashToken(token),
    expires_at: expiresAt,
  });

  if (inviteError) {
    await supabase.from('care_circle_members').update({ status: 'revoked' }).eq('id', member.id).eq('mother_user_id', user.id);
    return NextResponse.json({ error: 'Could not finish creating the invitation. Please try again.' }, { status: 500 });
  }

  const inviteUrl = new URL(`/care-circle/accept?token=${encodeURIComponent(token)}`, request.url).toString();
  return NextResponse.json({ member, inviteUrl, expiresAt }, { status: 201 });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!id) return NextResponse.json({ error: 'Missing contact.' }, { status: 400 });

  if (body?.revoke === true) {
    const { error } = await supabase.from('care_circle_members').update({ status: 'revoked' }).eq('id', id).eq('mother_user_id', user.id);
    if (error) return NextResponse.json({ error: 'Could not revoke access.' }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  const { error } = await supabase.from('care_circle_members').update({
    share_maternal: body?.shareMaternal === true,
    share_wellness: body?.shareWellness === true,
    share_nutrition: body?.shareNutrition === true,
    share_baby: body?.shareBaby === true,
  }).eq('id', id).eq('mother_user_id', user.id);
  if (error) return NextResponse.json({ error: 'Could not update sharing settings.' }, { status: 500 });
  return NextResponse.json({ success: true });
}
