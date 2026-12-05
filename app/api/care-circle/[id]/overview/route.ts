import { createClient as createSupabaseAdmin } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });

  const { id } = await params;
  const { data: member, error } = await supabase.from('care_circle_members').select('*').eq('id', id).maybeSingle();
  if (error || !member || member.status !== 'active' || (member.mother_user_id !== user.id && member.contact_user_id !== user.id)) {
    return NextResponse.json({ error: 'This care circle is unavailable.' }, { status: 404 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: 'Care Circle is not configured on this server.' }, { status: 503 });
  const admin = createSupabaseAdmin(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const motherId = member.mother_user_id as string;
  const viewerIsMother = member.mother_user_id === user.id;
  const overview: Record<string, unknown> = {
    viewerIsMother,
    conversationName: viewerIsMother ? member.contact_name : 'Mother',
    contact: { name: member.contact_name, relationship: member.relationship },
  };

  if (member.share_maternal) {
    const { data } = await admin.from('profiles').select('mother_name, postpartum_date, feeding_method, dietary_restrictions, mother_complications').eq('id', motherId).maybeSingle();
    overview.maternal = data ?? null;
    if (!viewerIsMother && data?.mother_name) overview.conversationName = data.mother_name;
  }
  if (member.share_wellness) {
    const { data } = await admin.from('wellness_logs').select('energy_rating, rest_rating, mood_rating, logged_at').eq('user_id', motherId).order('logged_at', { ascending: false }).limit(7);
    overview.wellness = data ?? [];
  }
  if (member.share_nutrition) {
    const [{ data: meals }, { data: hydration }] = await Promise.all([
      admin.from('meals').select('food_name, created_at').eq('user_id', motherId).order('created_at', { ascending: false }).limit(7),
      admin.from('hydration_logs').select('amount_ml, logged_at').eq('user_id', motherId).order('logged_at', { ascending: false }).limit(14),
    ]);
    overview.nutrition = { recentMeals: meals ?? [], hydration: hydration ?? [] };
  }
  if (member.share_baby) {
    const [{ data: babies }, { data: feedings }, { data: introductions }] = await Promise.all([
      admin.from('babies').select('id, name, birth_date, complications').eq('user_id', motherId),
      admin.from('feeding_logs').select('baby_id, feeding_type, food_name, amount_ml, duration_minutes, logged_at').eq('user_id', motherId).order('logged_at', { ascending: false }).limit(12),
      admin.from('food_introductions').select('baby_id, food_name, status, preparation, texture, introduced_date').eq('user_id', motherId).order('introduced_date', { ascending: false }).limit(12),
    ]);
    overview.baby = { children: babies ?? [], recentFeedings: feedings ?? [], foodIntroductions: introductions ?? [] };
  }

  return NextResponse.json({ overview });
}
