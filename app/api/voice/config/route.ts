import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * GET /api/voice/config
 * Returns Vapi client-safe configuration to the browser.
 * VAPI_ASSISTANT_ID stays server-side; only the public key (already NEXT_PUBLIC_)
 * is truly needed client-side, but we expose the assistant ID from the server
 * so the private assistant ID never has to be a NEXT_PUBLIC_ variable.
 */
export async function GET() {
  const assistantId = process.env.VAPI_ASSISTANT_ID || '';
  const publicKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY || '';
  const publicBaseUrl = getPublicBaseUrl();
  const modelUrl = publicBaseUrl ? `${publicBaseUrl}/api/voice/chat/completions` : '';

  if (!publicKey || !assistantId) {
    // Return empty strings — client will fall back to demo/speech mode
    return NextResponse.json({
      publicKey: publicKey,
      assistantId: '',
      modelUrl,
      configured: false,
    });
  }

  return NextResponse.json({
    publicKey,
    assistantId,
    modelUrl,
    configured: true,
  });
}

function getPublicBaseUrl(): string {
  const configured = process.env.VOICE_PUBLIC_BASE_URL?.trim();
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const candidate = configured || (vercelHost ? `https://${vercelHost}` : '');
  if (!candidate) return '';

  try {
    const url = new URL(candidate.includes('://') ? candidate : `https://${candidate}`);
    if (url.protocol !== 'https:' || !url.hostname) return '';
    return url.origin.replace(/\/$/, '');
  } catch {
    return '';
  }
}
