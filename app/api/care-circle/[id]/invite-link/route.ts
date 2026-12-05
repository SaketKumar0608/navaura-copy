import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  const { id } = await params;
  const { data: member } = await supabase.from('care_circle_members').select('id, status').eq('id', id).eq('mother_user_id', user.id).maybeSingle();
  if (!member || member.status !== 'pending') return NextResponse.json({ error: 'Only a pending invitation can be renewed.' }, { status: 404 });

  await supabase.from('care_circle_invites').delete().eq('member_id', id);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await supabase.from('care_circle_invites').insert({
    member_id: id,
    token_hash: createHash('sha256').update(token).digest('hex'),
    expires_at: expiresAt,
  });
  if (error) return NextResponse.json({ error: 'Could not renew this invitation.' }, { status: 500 });
  return NextResponse.json({ inviteUrl: new URL(`/care-circle/accept?token=${encodeURIComponent(token)}`, request.url).toString(), expiresAt });
}
