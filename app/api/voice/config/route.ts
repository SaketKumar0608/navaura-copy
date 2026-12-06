import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * GET /api/voice/config
 * Returns Vapi client-safe configuration to the browser.
 * The public assistant ID is returned so the browser can start the published
 * assistant. Private Vapi API keys and model configuration stay server-side / in
 * the Vapi dashboard and are never sent in a public-key call payload.
 */
export async function GET() {
  const assistantId = process.env.VAPI_ASSISTANT_ID || '';
  const publicKey = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY || '';

  if (!publicKey || !assistantId) {
    return NextResponse.json({
      publicKey,
      assistantId: '',
      configured: false,
    });
  }

  return NextResponse.json({
    publicKey,
    assistantId,
    configured: true,
  });
}
