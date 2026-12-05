import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'Mom’s Magic AI Maternal & Infant Nutrition Companion',
    groqModel: process.env.GROQ_VISION_MODEL || 'qwen/qwen3.6-27b',
    hasSupabaseUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    hasSupabasePublicKey: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    hasGroqKey: Boolean(process.env.GROQ_API_KEY),
    voiceConfigured: Boolean(process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY && process.env.VAPI_ASSISTANT_ID),
    hasVoiceModelKey: Boolean(process.env.GROQ_API_KEY),
  });
}
