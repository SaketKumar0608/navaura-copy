import { createHash } from 'node:crypto';
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

async function findInvite(token: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { admin: null, invite: null, member: null };
  const admin = createSupabaseAdmin(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const { data: invite } = await admin.from('care_circle_invites').select('id, member_id, expires_at, accepted_at').eq('token_hash', tokenHash).maybeSingle();
  if (!invite || invite.accepted_at || new Date(invite.expires_at).getTime() < Date.now()) return { admin, invite: null, member: null };
  const { data: member } = await admin.from('care_circle_members').select('id, contact_email, contact_name, relationship, status, share_maternal, share_wellness, share_nutrition, share_baby').eq('id', invite.member_id).maybeSingle();
  if (!member || member.status !== 'pending') return { admin, invite: null, member: null };
  return { admin, invite, member };
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (token.length < 32 || token.length > 200) return NextResponse.json({ error: 'This invitation link is invalid.' }, { status: 400 });
  const { admin, member } = await findInvite(token);
  if (!admin) return NextResponse.json({ error: 'Invitations are not configured on this server.' }, { status: 503 });
  if (!member) return NextResponse.json({ error: 'This invitation has expired or was already used.' }, { status: 410 });
  return NextResponse.json({ invitation: member });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return NextResponse.json({ error: 'Sign in with the invited email address to continue.' }, { status: 401 });

  const body = await request.json().catch(() => null) as { token?: unknown } | null;
  const token = typeof body?.token === 'string' ? body.token : '';
  if (token.length < 32 || token.length > 200) return NextResponse.json({ error: 'This invitation link is invalid.' }, { status: 400 });

  const { admin, invite, member } = await findInvite(token);
  if (!admin) return NextResponse.json({ error: 'Invitations are not configured on this server.' }, { status: 503 });
  if (!invite || !member) {
    return NextResponse.json({ error: 'This invitation has expired or was already used.' }, { status: 410 });
  }
  if (member.contact_email.toLowerCase() !== user.email.toLowerCase()) {
    return NextResponse.json({ error: `Sign in with ${member.contact_email} to accept this invitation.` }, { status: 403 });
  }

  const now = new Date().toISOString();
  const { error: updateMemberError } = await admin.from('care_circle_members').update({
    contact_user_id: user.id,
    status: 'active',
    accepted_at: now,
  }).eq('id', member.id).eq('status', 'pending');
  if (updateMemberError) return NextResponse.json({ error: 'Could not accept this invitation. Please try again.' }, { status: 500 });

  await admin.from('care_circle_invites').update({ accepted_at: now }).eq('id', invite.id);
  return NextResponse.json({ success: true, memberId: member.id });
}
