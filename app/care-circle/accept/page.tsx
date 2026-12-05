'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CheckCircle2, HeartHandshake, LoaderCircle, LockKeyhole } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

type Invitation = { contact_email: string; contact_name: string; relationship: string; share_maternal: boolean; share_wellness: boolean; share_nutrition: boolean; share_baby: boolean };

export default function AcceptCareCirclePage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [message, setMessage] = useState('Checking your invitation…');
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const currentToken = new URLSearchParams(window.location.search).get('token') || '';
    void (async () => {
      if (!currentToken) {
        await Promise.resolve();
        setError('This invitation link is incomplete.');
        setLoading(false);
        return;
      }
      const inviteResponse = await fetch(`/api/care-circle/accept?token=${encodeURIComponent(currentToken)}`);
      const inviteResult = await inviteResponse.json();
      setToken(currentToken);
      if (!inviteResponse.ok) { setError(inviteResult.error || 'This invitation is no longer available.'); setLoading(false); return; }
      setInvitation(inviteResult.invitation);
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      setSignedIn(Boolean(data.user));
      if (!data.user) { setMessage('Sign in or create an account with the invited email to continue.'); setLoading(false); return; }

      const acceptResponse = await fetch('/api/care-circle/accept', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: currentToken }),
      });
      const acceptResult = await acceptResponse.json();
      if (acceptResponse.ok) { setMemberId(acceptResult.memberId); setAccepted(true); }
      else setError(acceptResult.error || 'Could not accept this invitation.');
      setLoading(false);
    })().catch(() => { setError('Could not check this invitation. Please try again.'); setLoading(false); });
  }, []);

  const next = `/care-circle/accept?token=${encodeURIComponent(token)}`;
  const signInHref = `/auth/sign-in?next=${encodeURIComponent(next)}`;
  const signUpHref = `/auth/sign-up?next=${encodeURIComponent(next)}`;
  const sharing = invitation ? [invitation.share_maternal && 'Mother overview', invitation.share_wellness && 'Wellness check-ins', invitation.share_nutrition && 'Nutrition and hydration', invitation.share_baby && 'Baby feeding'].filter(Boolean) as string[] : [];

  async function switchAccount() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push(signInHref);
  }

  return <main className="min-h-screen px-4 py-12 flex items-center justify-center"><section className="w-full max-w-xl rounded-[34px] border border-white/90 bg-white/85 p-7 shadow-[0_24px_80px_rgba(140,110,120,0.10)] md:p-9">
    <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3DCE1] text-[#C9969A]">{accepted ? <CheckCircle2 className="h-7 w-7" /> : <HeartHandshake className="h-7 w-7" />}</div>
    <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#C9969A]">Mom’s Magic Care Circle</p>
    {loading ? <div className="mt-4 flex items-center gap-2 text-sm text-[#827779]"><LoaderCircle className="h-4 w-4 animate-spin" />{message}</div> : accepted ? <>
      <h1 className="mt-2 font-serif text-2xl font-bold text-[#292628]">You’re connected</h1>
      <p className="mt-2 text-sm leading-relaxed text-[#62585A]">You’ve joined a mother’s care circle as {invitation?.relationship}. You can now view the updates she selected and message her in Mom’s Magic.</p>
      <Link href={`/care-circle/${memberId}`} className="mt-6 inline-flex rounded-full bg-[#292628] px-5 py-3 text-sm font-bold text-white">Open Care Circle</Link>
    </> : error ? <>
      <h1 className="mt-2 font-serif text-2xl font-bold text-[#292628]">Invitation unavailable</h1>
      <p className="mt-2 text-sm leading-relaxed text-red-700">{error}</p>
    </> : <>
      <h1 className="mt-2 font-serif text-2xl font-bold text-[#292628]">You’re invited to a care circle</h1>
      <p className="mt-2 text-sm leading-relaxed text-[#62585A]">A mother invited you as {invitation?.relationship}. You’ll only see the information she selected.</p>
      <div className="mt-5 rounded-2xl border border-[#EEE8E9] bg-[#FAF7F7] p-4">
        <p className="text-xs font-bold text-[#292628]">Information selected for sharing</p>
        <p className="mt-2 text-xs leading-relaxed text-[#62585A]">{sharing.length ? sharing.join(' · ') : 'No health summaries are selected yet. You can still chat after accepting.'}</p>
        <p className="mt-3 flex items-center gap-2 text-[11px] text-[#827779]"><LockKeyhole className="h-3.5 w-3.5" />Invitation for {invitation?.contact_email}</p>
      </div>
      {!signedIn && <div className="mt-6 flex flex-col gap-3 sm:flex-row"><Link href={signInHref} className="rounded-full bg-[#292628] px-5 py-3 text-center text-sm font-bold text-white">Sign in to accept</Link><Link href={signUpHref} className="rounded-full border border-[#EAE3E4] px-5 py-3 text-center text-sm font-bold text-[#4E4445]">Create a Mom’s Magic account</Link></div>}
      {signedIn && <div className="mt-5 space-y-3"><p className="text-sm text-red-700">{error || 'This invite could not be accepted.'}</p><button onClick={() => void switchAccount()} className="rounded-full border border-[#EAE3E4] px-4 py-2.5 text-xs font-bold text-[#4E4445]">Switch account</button></div>}
      <p className="mt-5 text-[11px] leading-relaxed text-[#827779]">You must sign in with the invited email address. The mother can change the shared information or revoke access at any time.</p>
    </>}
  </section></main>;
}
