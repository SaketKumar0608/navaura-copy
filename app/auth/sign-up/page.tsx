'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { initializeDemoData } from '@/lib/demo';

export default function SignUpPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [motherName, setMotherName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [careContact, setCareContact] = useState(false);

  useEffect(() => {
    const requestedNext = new URLSearchParams(window.location.search).get('next') || '';
    if (!requestedNext.startsWith('/care-circle/accept?')) return;
    const token = new URLSearchParams(requestedNext.split('?')[1] || '').get('token');
    if (!token) return;
    fetch(`/api/care-circle/accept?token=${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((result) => {
        const invitedEmail = result?.invitation?.contact_email;
        if (typeof invitedEmail === 'string') {
          setEmail(invitedEmail);
          setCareContact(true);
        }
      })
      .catch(() => undefined);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, motherName, accountType: careContact ? 'care_contact' : 'mother' }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create account');
      }

      const supabase = createClient();
      await supabase.auth.signInWithPassword({ email, password });
      const requestedNext = new URLSearchParams(window.location.search).get('next') || '';
      router.push(careContact && requestedNext.startsWith('/care-circle/accept?') ? requestedNext : '/onboarding');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoSignIn() {
    setError('');
    setDemoLoading(true);

    try {
      initializeDemoData();

      const res = await fetch('/api/auth/demo', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Demo init failed');

      const supabase = createClient();
      await supabase.auth.signInWithPassword({ email: '0608saketkumar@gmail.com', password: 'fantastic4' });
      window.location.href = '/dashboard';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with demo account.');
      setDemoLoading(false);
    }
  }

  return (
    <div className="min-h-screen py-8 px-4 flex items-center justify-center selection:bg-[#F3DCE1]">
      <div className="w-full max-w-4xl rounded-[40px] glass-panel p-6 md:p-10 border border-white/90 shadow-[0_24px_80px_rgba(140,110,120,0.08)] grid md:grid-cols-2 gap-8 items-center">
        
        {/* Left Ethereal Brand Showcase */}
        <div className="rounded-[32px] bg-gradient-to-tr from-[#E8DDF0]/80 via-[#F3DCE1]/70 to-[#E7D0AA]/60 p-8 flex flex-col justify-between min-h-[380px] border border-white/90 relative overflow-hidden">
          <div className="relative z-10 space-y-3">
            <div className="h-12 w-12 rounded-full orb-glow shadow-[0_8px_30px_rgba(217,126,139,0.4)] mb-4" />
            <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#C9969A]">Begin Your Journey</span>
            <h2 className="text-3xl font-bold text-[#292628] font-serif leading-tight">
              A gentle start to maternal &amp; infant nutrition.
            </h2>
            <p className="text-xs text-[#4E4445] leading-relaxed">
              Create your profile to start tracking your postpartum recovery and baby solid food milestones.
            </p>
          </div>

          <div className="relative z-10 pt-6 border-t border-white/60 flex items-center gap-2 text-[11px] font-semibold text-[#4E4445]">
            <ShieldCheck className="h-4 w-4 text-[#C9969A]" />
            Strict Privacy • USDA Nutrition Engine
          </div>
        </div>

        {/* Right Form Card */}
        <div className="space-y-6">
          <div>
            <h3 className="text-2xl font-bold text-[#292628] font-serif">Create Account</h3>
            <p className="text-xs text-[#827779] mt-0.5">Enter details or preview immediately in demo mode.</p>
          </div>

          {/* Quick Demo Button */}
          <div className="rounded-2xl border border-white bg-white/70 p-4 text-center space-y-2 shadow-xs">
            <p className="text-xs font-bold text-[#292628]">Want to explore without setup?</p>
            <button
              type="button"
              disabled={demoLoading || loading}
              onClick={handleDemoSignIn}
              className="w-full flex items-center justify-center gap-2 rounded-full bg-[#292628] py-3 text-xs font-bold text-white shadow-sm hover:bg-[#4E4445] transition active:scale-95 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#EBC5D7]" />
              {demoLoading ? 'Launching Demo...' : '✨ One-Click Demo Mode — Enter Instantly'}
            </button>
            <p className="text-[10px] text-[#827779]">0608saketkumar@gmail.com.com / fantastic4</p>
          </div>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-stone-200/80 w-full" />
            <span className="bg-[#F7F4F2]/90 px-3 text-[10px] font-bold uppercase tracking-wider text-[#827779]">or create with email</span>
          </div>

          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4E4445] mb-1">Your Name</label>
              <input
                type="text"
                required
                value={motherName}
                onChange={(e) => setMotherName(e.target.value)}
                placeholder="e.g. Maya"
                className="w-full rounded-2xl border border-white/90 bg-white/80 px-4 py-2.5 text-xs text-[#292628] focus:bg-white focus:outline-none shadow-xs transition"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4E4445] mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maya@example.com"
                className="w-full rounded-2xl border border-white/90 bg-white/80 px-4 py-2.5 text-xs text-[#292628] focus:bg-white focus:outline-none shadow-xs transition"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4E4445] mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-2xl border border-white/90 bg-white/80 px-4 py-2.5 text-xs text-[#292628] focus:bg-white focus:outline-none shadow-xs transition"
              />
            </div>

            <button
              type="submit"
              disabled={loading || demoLoading}
              className="w-full flex items-center justify-center gap-2 rounded-full bg-[#292628] py-3 text-xs font-bold text-white shadow-md transition hover:bg-[#4E4445] active:scale-95 disabled:opacity-50"
            >
              <span>{loading ? 'Creating...' : careContact ? 'Create account and accept invite' : 'Continue to Onboarding'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>

          <div className="text-center text-xs text-[#827779]">
            Already have an account?{' '}
            <Link href="/auth/sign-in" className="font-bold text-[#C9969A] hover:underline">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
