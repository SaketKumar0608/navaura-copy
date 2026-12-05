import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  const { id } = await params;

  const { data: member } = await supabase.from('care_circle_members').select('id, mother_user_id, contact_user_id, status').eq('id', id).maybeSingle();
  if (!member || member.status !== 'active' || (member.mother_user_id !== user.id && member.contact_user_id !== user.id)) {
    return NextResponse.json({ error: 'This conversation is unavailable.' }, { status: 404 });
  }

  const { data, error } = await supabase.from('care_circle_messages').select('id, sender_user_id, content, created_at').eq('member_id', id).order('created_at', { ascending: true }).limit(200);
  if (error) return NextResponse.json({ error: 'Could not load messages.' }, { status: 500 });
  return NextResponse.json({ messages: data ?? [], currentUserId: user.id });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  const { id } = await params;
  const body = await request.json().catch(() => null) as { content?: unknown } | null;
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  if (!content || content.length > 4000) return NextResponse.json({ error: 'Write a message up to 4,000 characters.' }, { status: 400 });

  const { data: member } = await supabase.from('care_circle_members').select('id, mother_user_id, contact_user_id, status').eq('id', id).maybeSingle();
  if (!member || member.status !== 'active' || (member.mother_user_id !== user.id && member.contact_user_id !== user.id)) {
    return NextResponse.json({ error: 'This conversation is unavailable.' }, { status: 404 });
  }

  const { data, error } = await supabase.from('care_circle_messages').insert({ member_id: id, sender_user_id: user.id, content }).select('id, sender_user_id, content, created_at').single();
  if (error) return NextResponse.json({ error: 'Could not send the message.' }, { status: 500 });
  return NextResponse.json({ message: data }, { status: 201 });
}
