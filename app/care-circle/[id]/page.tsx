'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft, Baby, HeartPulse, LoaderCircle, LockKeyhole, MessageCircle, Send, Utensils } from 'lucide-react';
import { AppShell } from '@/components/app-shell';

type Message = { id: string; sender_user_id: string; content: string; created_at: string };
type Overview = {
  viewerIsMother: boolean;
  conversationName: string;
  maternal?: { mother_name?: string; postpartum_date?: string; feeding_method?: string; dietary_restrictions?: string; mother_complications?: string } | null;
  wellness?: Array<{ energy_rating: number | null; rest_rating: number | null; mood_rating: number | null; logged_at: string }>;
  nutrition?: { recentMeals: Array<{ food_name: string; created_at: string }>; hydration: Array<{ amount_ml: number; logged_at: string }> };
  baby?: { children: Array<{ id: string; name: string; birth_date: string; complications?: string }>; recentFeedings: Array<{ baby_id: string | null; feeding_type: string; food_name?: string | null; amount_ml?: number | null; duration_minutes?: number | null; logged_at: string }>; foodIntroductions: Array<{ baby_id: string; food_name: string; status: string; introduced_date: string }> };
};

const readableDate = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function CareCircleConversationPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [overview, setOverview] = useState<Overview | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const loadMessages = useCallback(async () => {
    const response = await fetch(`/api/care-circle/${id}/messages`);
    const result = await response.json();
    if (response.ok) { setMessages(result.messages ?? []); setCurrentUserId(result.currentUserId ?? ''); }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const [overviewResponse, messagesResponse] = await Promise.all([
        fetch(`/api/care-circle/${id}/overview`), fetch(`/api/care-circle/${id}/messages`),
      ]);
      const [overviewResult, messagesResult] = await Promise.all([overviewResponse.json(), messagesResponse.json()]);
      if (!overviewResponse.ok) setError(overviewResult.error || 'This care circle is unavailable.');
      else setOverview(overviewResult.overview);
      if (!messagesResponse.ok) setError(messagesResult.error || 'Could not load this conversation.');
      else { setMessages(messagesResult.messages ?? []); setCurrentUserId(messagesResult.currentUserId ?? ''); }
      setLoading(false);
    })().catch(() => { setError('Could not load this care circle.'); setLoading(false); });
  }, [id]);

  useEffect(() => {
    const timer = window.setInterval(() => { void loadMessages(); }, 8000);
    return () => window.clearInterval(timer);
  }, [loadMessages]);

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true); setError('');
    const response = await fetch(`/api/care-circle/${id}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
    });
    const result = await response.json();
    setSending(false);
    if (!response.ok) { setError(result.error || 'Could not send your message.'); return; }
    setDraft('');
    setMessages((current) => [...current, result.message]);
  }

  const noSharedData = overview && !overview.maternal && !overview.wellness && !overview.nutrition && !overview.baby;

  return <AppShell title={overview?.conversationName || 'Care Circle Chat'}>
    <div className="mx-auto max-w-5xl space-y-5 pb-24 lg:pb-4">
      <Link href="/care-circle" className="inline-flex items-center gap-2 text-xs font-semibold text-[#827779] hover:text-[#292628]"><ArrowLeft className="h-3.5 w-3.5" />Back to Care Circle</Link>
      {error && <div role="status" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {loading ? <div className="flex items-center gap-2 rounded-3xl bg-white/80 p-8 text-sm text-[#827779]"><LoaderCircle className="h-4 w-4 animate-spin" />Loading shared updates…</div> : <>
        <section className="rounded-[30px] border border-white/90 bg-white/75 p-5 shadow-sm md:p-6">
          <div className="mb-4 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F3DCE1] text-[#C9969A]"><LockKeyhole className="h-5 w-5" /></div><div><h2 className="font-serif text-lg font-bold text-[#292628]">Shared care overview</h2><p className="text-xs text-[#827779]">Only the sections the mother selected are shown here.</p></div></div>
          {noSharedData ? <p className="rounded-2xl bg-[#FAF7F7] p-4 text-sm text-[#827779]">No health summaries have been shared. You can still use the private conversation below.</p> : <div className="grid gap-3 md:grid-cols-2">
            {overview?.maternal && <article className="rounded-2xl border border-[#EEE8E9] bg-white/80 p-4"><div className="mb-3 flex items-center gap-2 text-[#C9969A]"><HeartPulse className="h-4 w-4" /><h3 className="text-xs font-bold text-[#292628]">Mother overview</h3></div><dl className="space-y-1.5 text-xs text-[#62585A]"><div className="flex justify-between gap-3"><dt>Postpartum date</dt><dd>{overview.maternal.postpartum_date ? readableDate(overview.maternal.postpartum_date) : 'Not added'}</dd></div><div className="flex justify-between gap-3"><dt>Feeding method</dt><dd>{overview.maternal.feeding_method || 'Not added'}</dd></div>{overview.maternal.dietary_restrictions && <div><dt className="font-semibold">Preferences</dt><dd className="mt-0.5">{overview.maternal.dietary_restrictions}</dd></div>}{overview.maternal.mother_complications && <div><dt className="font-semibold">Health notes</dt><dd className="mt-0.5">{overview.maternal.mother_complications}</dd></div>}</dl></article>}
            {overview?.wellness && <article className="rounded-2xl border border-[#EEE8E9] bg-white/80 p-4"><div className="mb-3 flex items-center gap-2 text-[#C9969A]"><HeartPulse className="h-4 w-4" /><h3 className="text-xs font-bold text-[#292628]">Recent wellness check-ins</h3></div>{overview.wellness.length ? <div className="space-y-2">{overview.wellness.slice(0, 5).map((item, index) => <div key={`${item.logged_at}-${index}`} className="flex justify-between gap-3 text-xs text-[#62585A]"><span>Energy {item.energy_rating ?? '—'} · Rest {item.rest_rating ?? '—'} · Mood {item.mood_rating ?? '—'}</span><span className="shrink-0 text-[#827779]">{readableDate(item.logged_at)}</span></div>)}</div> : <p className="text-xs text-[#827779]">No recent check-ins.</p>}</article>}
            {overview?.nutrition && <article className="rounded-2xl border border-[#EEE8E9] bg-white/80 p-4"><div className="mb-3 flex items-center gap-2 text-[#C9969A]"><Utensils className="h-4 w-4" /><h3 className="text-xs font-bold text-[#292628]">Nutrition &amp; hydration</h3></div><p className="mb-2 text-[11px] font-semibold text-[#62585A]">Recent meals</p>{overview.nutrition.recentMeals.length ? <ul className="space-y-1 text-xs text-[#62585A]">{overview.nutrition.recentMeals.slice(0, 5).map((meal, index) => <li key={`${meal.food_name}-${index}`} className="flex justify-between gap-2"><span>{meal.food_name}</span><span className="shrink-0 text-[#827779]">{readableDate(meal.created_at)}</span></li>)}</ul> : <p className="text-xs text-[#827779]">No recent meals logged.</p>}<p className="mb-1 mt-3 text-[11px] font-semibold text-[#62585A]">Hydration entries</p>{overview.nutrition.hydration.length ? <ul className="space-y-1 text-xs text-[#62585A]">{overview.nutrition.hydration.slice(0, 4).map((item, index) => <li key={`${item.logged_at}-${index}`} className="flex justify-between gap-2"><span>{item.amount_ml} ml</span><span className="shrink-0 text-[#827779]">{readableDate(item.logged_at)}</span></li>)}</ul> : <p className="text-xs text-[#827779]">No recent hydration entries.</p>}</article>}
            {overview?.baby && <article className="rounded-2xl border border-[#EEE8E9] bg-white/80 p-4"><div className="mb-3 flex items-center gap-2 text-[#C9969A]"><Baby className="h-4 w-4" /><h3 className="text-xs font-bold text-[#292628]">Baby feeding</h3></div><div className="space-y-3">{overview.baby.children.map((child) => { const feeds = overview.baby?.recentFeedings.filter((feed) => feed.baby_id === child.id) ?? []; const foods = overview.baby?.foodIntroductions.filter((food) => food.baby_id === child.id) ?? []; return <div key={child.id} className="border-b border-[#F0EBEC] pb-3 last:border-0 last:pb-0"><p className="text-xs font-bold text-[#292628]">{child.name}</p>{child.complications && child.complications !== 'None' && <p className="mt-0.5 text-[11px] text-[#62585A]">Health notes: {child.complications}</p>}<p className="mt-1 text-[11px] text-[#827779]">{feeds.length} recent feeding records</p>{feeds.slice(0, 3).map((feed, index) => <p key={`${feed.logged_at}-${index}`} className="text-[11px] text-[#62585A]">{feed.food_name || feed.feeding_type}{feed.amount_ml ? ` · ${feed.amount_ml} ml` : ''} · {readableDate(feed.logged_at)}</p>)}{foods.length > 0 && <p className="mt-1 text-[11px] text-[#62585A]">Foods introduced: {foods.slice(0, 4).map((food) => food.food_name).join(', ')}</p>}</div>; })}</div>{overview.baby.children.length === 0 && <p className="text-xs text-[#827779]">No child profile has been added.</p>}</article>}
          </div>}
        </section>

        <section className="overflow-hidden rounded-[30px] border border-white/90 bg-white/80 shadow-sm">
          <div className="flex items-center gap-3 border-b border-[#EEE8E9] p-5"><div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#E9E5F3] text-[#8172A0]"><MessageCircle className="h-5 w-5" /></div><div><h2 className="font-serif text-lg font-bold text-[#292628]">Private conversation</h2><p className="text-xs text-[#827779]">A direct chat between the mother and this trusted contact.</p></div></div>
          <div className="flex max-h-[440px] min-h-[220px] flex-col gap-3 overflow-y-auto bg-[#FAF8F8]/70 p-4 md:p-6">
            {messages.length === 0 && <div className="m-auto max-w-xs py-8 text-center"><MessageCircle className="mx-auto h-7 w-7 text-[#D7C8CB]" /><p className="mt-3 text-sm font-semibold text-[#62585A]">Start the conversation</p><p className="mt-1 text-xs text-[#827779]">Share a question or a helpful idea with each other.</p></div>}
            {messages.map((message) => { const mine = message.sender_user_id === currentUserId; return <div key={message.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${mine ? 'ml-auto rounded-br-md bg-[#292628] text-white' : 'mr-auto rounded-bl-md border border-[#EEE8E9] bg-white text-[#4E4445]'}`}><p className="whitespace-pre-wrap break-words">{message.content}</p><p className={`mt-1 text-[10px] ${mine ? 'text-white/60' : 'text-[#9A8F91]'}`}>{readableDate(message.created_at)} · {new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p></div>; })}
          </div>
          <form onSubmit={sendMessage} className="flex items-end gap-3 border-t border-[#EEE8E9] p-4 md:p-5"><textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} rows={2} placeholder="Write a message…" className="min-h-12 flex-1 resize-y rounded-2xl border border-[#EAE3E4] bg-white px-4 py-3 text-sm text-[#292628] outline-none focus:border-[#C9969A]" /><button disabled={sending || !draft.trim()} className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-[#292628] px-5 text-xs font-bold text-white disabled:opacity-40"><Send className="h-4 w-4" />{sending ? 'Sending' : 'Send'}</button></form>
        </section>
        <p className="px-2 text-[11px] leading-relaxed text-[#827779]">Messages and shared updates are for discussion with the care team and do not replace professional medical care.</p>
      </>}
    </div>
  </AppShell>;
}
