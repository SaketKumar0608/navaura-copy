import { NextResponse } from 'next/server';
import { searchSosProviders } from '@/lib/sos-providers';
import { isSosProviderSearchConfigured } from '@/lib/sos-guidance';
import { createClient } from '@/lib/supabase/server';

export async function GET() {
  return NextResponse.json({ configured: isSosProviderSearchConfigured(process.env.GOOGLE_MAPS_API_KEY) });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in to search for healthcare providers.' }, { status: 401 });

  const apiKey = process.env.GOOGLE_MAPS_API_KEY ?? '';
  if (!isSosProviderSearchConfigured(apiKey)) {
    return NextResponse.json({ code: 'PROVIDER_API_NOT_CONFIGURED', error: 'Nearby healthcare search is not configured yet. Add GOOGLE_MAPS_API_KEY to the server environment. Emergency calling to 112 remains available.' }, { status: 503 });
  }

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const latitude = typeof body?.latitude === 'number' ? body.latitude : undefined;
  const longitude = typeof body?.longitude === 'number' ? body.longitude : undefined;
  if ((latitude === undefined) !== (longitude === undefined)
    || (latitude !== undefined && (latitude < -90 || latitude > 90))
    || (longitude !== undefined && (longitude < -180 || longitude > 180))) {
    return NextResponse.json({ error: 'Location coordinates are invalid.' }, { status: 400 });
  }
  const area = typeof body?.area === 'string' ? body.area.trim().slice(0, 160) : '';
  if (latitude === undefined && !area) return NextResponse.json({ error: 'Allow location for nearby results or enter an area.' }, { status: 400 });

  try {
    const result = await searchSosProviders({ latitude, longitude, area, radiusMeters: typeof body?.radiusMeters === 'number' ? body.radiusMeters : undefined }, apiKey);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'LOCATION_REQUIRED') return NextResponse.json({ error: 'Enter an area or choose location to search.' }, { status: 400 });
    return NextResponse.json({ error: 'Google Maps provider search is temporarily unavailable. No provider listings are shown. Call 112 for an emergency.' }, { status: 502 });
  }
}
