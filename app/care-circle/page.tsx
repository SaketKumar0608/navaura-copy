'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Baby, ChevronRight, Copy, HeartPulse, LoaderCircle, LockKeyhole, MessageCircle, ShieldCheck, UserPlus, Users, Utensils } from 'lucide-react';
import { AppShell } from '@/components/app-shell';

type Member = {
  id: string;
  contact_name: string;
  contact_email: string;
  relationship: string;
  status: 'pending' | 'active' | 'revoked';
  share_maternal: boolean;
  share_wellness: boolean;
  share_nutrition: boolean;
  share_baby: boolean;
  created_at: string;
};
type ShareFlags = { shareMaternal: boolean; shareWellness: boolean; shareNutrition: boolean; shareBaby: boolean };
type CircleData = { owned: Member[]; sharedWithMe: Member[] };

const shareOptions: { key: keyof ShareFlags; label: string; detail: string; icon: typeof HeartPulse }[] = [
  { key: 'shareMaternal', label: 'Mother overview', detail: 'Postpartum stage, feeding method, preferences and health notes', icon: HeartPulse },
  { key: 'shareWellness', label: 'Wellness check-ins', detail: 'Recent energy, rest and mood ratings', icon: HeartPulse },
  { key: 'shareNutrition', label: 'Nutrition & hydration', detail: 'Recent meals and hydration logs', icon: Utensils },
  { key: 'shareBaby', label: 'Baby feeding', detail: 'Child profiles, feeding logs and food introductions', icon: Baby },
];

function flagsFor(member: Member): ShareFlags {
  return {
    shareMaternal: member.share_maternal,
    shareWellness: member.share_wellness,
    shareNutrition: member.share_nutrition,
    shareBaby: member.share_baby,
  };
}

export default function CareCirclePage() {
  const [data, setData] = useState<CircleData>({ owned: [], sharedWithMe: [] });
  const [drafts, setDrafts] = useState<Record<string, ShareFlags>>({});
  const [form, setForm] = useState({ contactName: '', contactEmail: '', relationship: 'Doctor' });
  const [formFlags, setFormFlags] = useState<ShareFlags>({ shareMaternal: false, shareWellness: false, shareNutrition: false, shareBaby: false });
  const [inviteUrl, setInviteUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch('/api/care-circle');
    const result = await response.json();
    if (response.ok) {
      const nextData = result as CircleData;
      setData(nextData);
      setDrafts(Object.fromEntries(nextData.owned.map((member) => [member.id, flagsFor(member)])));
      setError('');
    } else setError(result.error || 'Could not load your Care Circle.');
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/care-circle')
      .then(async (response) => ({ response, result: await response.json() }))
      .then(({ response, result }) => {
        if (!active) return;
        if (response.ok) {
          const nextData = result as CircleData;
          setData(nextData);
          setDrafts(Object.fromEntries(nextData.owned.map((member) => [member.id, flagsFor(member)])));
          setError('');
        } else setError(result.error || 'Could not load your Care Circle.');
        setLoading(false);
      })
      .catch(() => { if (active) { setError('Could not load your Care Circle.'); setLoading(false); } });
    return () => { active = false; };
  }, []);

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice(''); setInviteUrl('');
    const response = await fetch('/api/care-circle', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, ...formFlags }),
    });
    const result = await response.json();
    setSaving(false);
    if (!response.ok) { setError(result.error || 'Could not create invitation.'); return; }
    setInviteUrl(result.inviteUrl);
    setNotice('Invitation created. Copy the private link and share it with this contact.');
    setForm({ contactName: '', contactEmail: '', relationship: 'Doctor' });
    setFormFlags({ shareMaternal: false, shareWellness: false, shareNutrition: false, shareBaby: false });
    await load();
  }

  async function copyInvite(memberId: string) {
    setError(''); setNotice('');
    const response = await fetch(`/api/care-circle/${memberId}/invite-link`, { method: 'POST' });
    const result = await response.json();
    if (!response.ok) { setError(result.error || 'Could not create a fresh link.'); return; }
    setInviteUrl(result.inviteUrl);
    setNotice('Fresh invitation link created. Copy it and share it with this contact.');
  }

  async function saveSharing(memberId: string) {
    setSaving(true); setError(''); setNotice('');
    const response = await fetch('/api/care-circle', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: memberId, ...drafts[memberId] }),
    });
    const result = await response.json();
    setSaving(false);
    if (!response.ok) { setError(result.error || 'Could not update sharing.'); return; }
    setNotice('Sharing settings updated.');
    await load();
  }

  async function revoke(member: Member) {
    if (!window.confirm(`Revoke ${member.contact_name}'s access to shared information and chat?`)) return;
    const response = await fetch('/api/care-circle', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: member.id, revoke: true }),
    });
    const result = await response.json();
    if (!response.ok) { setError(result.error || 'Could not revoke access.'); return; }
    setNotice(`${member.contact_name}'s access has been revoked.`);
    await load();
  }

  async function copyCurrentLink() {
    await navigator.clipboard.writeText(inviteUrl);
    setNotice('Invitation link copied.');
  }

  const setFlag = (setter: (value: ShareFlags) => void, current: ShareFlags, key: keyof ShareFlags, checked: boolean) => setter({ ...current, [key]: checked });

  return (
    <AppShell title="Your Care Circle">
      <div className="mx-auto max-w-5xl space-y-6 pb-24 lg:pb-4">
        <section className="relative overflow-hidden rounded-[32px] border border-white/90 bg-gradient-to-br from-[#F7E7EA] via-[#F8F3F4] to-[#E9E5F3] p-6 md:p-8 shadow-sm">
          <div className="absolute -right-8 -top-12 h-48 w-48 rounded-full bg-white/40 blur-2xl" />
          <div className="relative flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/80 text-[#C9969A] shadow-sm"><Users className="h-6 w-6" /></div>
            <div className="max-w-2xl">
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#C9969A]">Support, together</p>
              <h2 className="mt-1 font-serif text-2xl font-bold text-[#292628] md:text-3xl">Invite your trusted care team</h2>
              <p className="mt-2 text-sm leading-relaxed text-[#62585A]">Share selected updates with a doctor, lactation consultant, or someone you trust, then talk in a private conversation.</p>
            </div>
          </div>
          <div className="relative mt-5 flex items-center gap-2 rounded-2xl border border-white/80 bg-white/65 px-4 py-3 text-xs text-[#62585A]">
            <LockKeyhole className="h-4 w-4 shrink-0 text-[#C9969A]" />
            <span>Nothing is shared until you choose it. You can change access or revoke it at any time.</span>
          </div>
        </section>

        {(error || notice) && <div role="status" className={`rounded-2xl border p-4 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{error || notice}</div>}
        {inviteUrl && <div className="flex flex-col gap-3 rounded-2xl border border-[#E9D5D8] bg-white/90 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><p className="text-xs font-bold text-[#292628]">Private invitation link</p><p className="mt-1 break-all text-xs text-[#827779]">{inviteUrl}</p><p className="mt-1 text-[11px] text-[#827779]">It expires in 7 days and only the invited email can accept it.</p></div>
          <button onClick={() => void copyCurrentLink()} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[#292628] px-4 py-2.5 text-xs font-bold text-white"><Copy className="h-3.5 w-3.5" />Copy link</button>
        </div>}

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          <section className="rounded-[30px] border border-white/90 bg-white/75 p-5 shadow-sm md:p-6">
            <div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F3DCE1] text-[#C9969A]"><UserPlus className="h-5 w-5" /></div><div><h3 className="font-serif text-lg font-bold text-[#292628]">Add a trusted contact</h3><p className="text-xs text-[#827779]">They need a Mom’s Magic account with this email.</p></div></div>
            <form onSubmit={invite} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[#4E4445]">Contact name<input required minLength={2} maxLength={80} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} placeholder="Dr. Asha Rao" className="mt-1.5 w-full rounded-xl border border-[#EAE3E4] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#C9969A]" /></label>
                <label className="text-xs font-semibold text-[#4E4445]">Email address<input required type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} placeholder="asha@example.com" className="mt-1.5 w-full rounded-xl border border-[#EAE3E4] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#C9969A]" /></label>
              </div>
              <label className="block text-xs font-semibold text-[#4E4445]">How they support you<select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} className="mt-1.5 w-full rounded-xl border border-[#EAE3E4] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#C9969A]"><option>Doctor</option><option>Lactation consultant</option><option>Midwife</option><option>Family member</option><option>Caregiver</option><option>Other trusted person</option></select></label>
              <div><p className="mb-2 text-xs font-bold text-[#4E4445]">Choose what they can see <span className="font-normal text-[#827779]">(all off by default)</span></p><div className="grid gap-2 sm:grid-cols-2">
                {shareOptions.map(({ key, label, detail, icon: Icon }) => <label key={key} className="flex cursor-pointer gap-3 rounded-2xl border border-[#EEE8E9] bg-white/75 p-3"><input type="checkbox" checked={formFlags[key]} onChange={(e) => setFlag(setFormFlags, formFlags, key, e.target.checked)} className="mt-0.5 accent-[#C9969A]" /><Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#C9969A]" /><span><span className="block text-xs font-bold text-[#292628]">{label}</span><span className="mt-0.5 block text-[10px] leading-relaxed text-[#827779]">{detail}</span></span></label>)}
              </div></div>
              <button disabled={saving} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#292628] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#4E4445] disabled:opacity-50"><UserPlus className="h-4 w-4" />{saving ? 'Creating invitation…' : 'Create invitation'}</button>
            </form>
          </section>

          <section className="space-y-6">
            <div className="rounded-[30px] border border-white/90 bg-white/75 p-5 shadow-sm md:p-6">
              <div className="mb-4 flex items-center justify-between"><div><h3 className="font-serif text-lg font-bold text-[#292628]">People in your circle</h3><p className="text-xs text-[#827779]">Manage what each person can access.</p></div><ShieldCheck className="h-5 w-5 text-[#C9969A]" /></div>
              {loading ? <div className="flex items-center gap-2 py-8 text-sm text-[#827779]"><LoaderCircle className="h-4 w-4 animate-spin" />Loading your contacts…</div> : data.owned.length === 0 ? <div className="rounded-2xl bg-[#FAF7F7] p-5 text-center text-sm text-[#827779]">Your care circle is ready when you are.</div> : <div className="space-y-3">
                {data.owned.map((member) => <div key={member.id} className="rounded-2xl border border-[#EEE8E9] bg-white/80 p-4">
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-bold text-[#292628]">{member.contact_name}</p><p className="truncate text-xs text-[#827779]">{member.relationship} · {member.contact_email}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${member.status === 'active' ? 'bg-emerald-50 text-emerald-800' : member.status === 'pending' ? 'bg-amber-50 text-amber-800' : 'bg-stone-100 text-stone-600'}`}>{member.status === 'active' ? 'Connected' : member.status === 'pending' ? 'Invitation pending' : 'Access revoked'}</span></div>
                  {member.status === 'active' && <div className="mt-3 flex flex-wrap items-center gap-2"><button onClick={() => setExpandedId(expandedId === member.id ? null : member.id)} className="rounded-full border border-[#EAE3E4] px-3 py-1.5 text-[11px] font-semibold text-[#62585A]">{expandedId === member.id ? 'Close sharing settings' : 'Adjust sharing'}</button><Link href={`/care-circle/${member.id}`} className="inline-flex items-center gap-1 rounded-full bg-[#F3DCE1] px-3 py-1.5 text-[11px] font-bold text-[#6E5358]">Open chat <ChevronRight className="h-3 w-3" /></Link><button onClick={() => void revoke(member)} className="ml-auto text-[11px] font-semibold text-red-700">Revoke access</button></div>}
                  {member.status === 'pending' && <div className="mt-3 flex items-center justify-between"><button onClick={() => void copyInvite(member.id)} className="inline-flex items-center gap-1.5 rounded-full bg-[#F3DCE1] px-3 py-1.5 text-[11px] font-bold text-[#6E5358]"><Copy className="h-3 w-3" />Create fresh link</button><button onClick={() => void revoke(member)} className="text-[11px] font-semibold text-red-700">Cancel invite</button></div>}
                  {expandedId === member.id && member.status === 'active' && <div className="mt-4 space-y-3 border-t border-[#EEE8E9] pt-4"><div className="grid gap-2 sm:grid-cols-2">{shareOptions.map(({ key, label }) => <label key={key} className="flex items-center gap-2 text-xs text-[#4E4445]"><input type="checkbox" checked={drafts[member.id]?.[key] ?? false} onChange={(e) => setDrafts({ ...drafts, [member.id]: { ...drafts[member.id], [key]: e.target.checked } })} className="accent-[#C9969A]" />{label}</label>)}</div><button disabled={saving} onClick={() => void saveSharing(member.id)} className="rounded-full bg-[#292628] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Save sharing settings</button></div>}
                </div>)}
              </div>}
            </div>

            <div className="rounded-[30px] border border-white/90 bg-white/75 p-5 shadow-sm md:p-6">
              <div className="mb-4 flex items-center gap-3"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E9E5F3] text-[#8172A0]"><MessageCircle className="h-4 w-4" /></div><div><h3 className="font-serif text-lg font-bold text-[#292628]">Shared with you</h3><p className="text-xs text-[#827779]">Care circles where you are a trusted contact.</p></div></div>
              {data.sharedWithMe.length === 0 ? <p className="rounded-2xl bg-[#FAF7F7] p-4 text-xs leading-relaxed text-[#827779]">When someone invites you and you accept, their shared updates and conversation will appear here.</p> : <div className="space-y-2">{data.sharedWithMe.map((member) => <Link key={member.id} href={`/care-circle/${member.id}`} className="flex items-center justify-between rounded-2xl border border-[#EEE8E9] bg-white/80 p-4"><span><span className="block text-sm font-bold text-[#292628]">{member.relationship}</span><span className="text-xs text-[#827779]">Shared care updates and private chat</span></span><ChevronRight className="h-4 w-4 text-[#C9969A]" /></Link>)}</div>}
            </div>
          </section>
        </div>
        <p className="flex items-start gap-2 px-2 text-[11px] leading-relaxed text-[#827779]"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />Mom’s Magic is a support tool. Shared information is for discussion with your care team and does not replace professional medical care.</p>
      </div>
    </AppShell>
  );
}
