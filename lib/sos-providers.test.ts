import test from 'node:test';
import assert from 'node:assert/strict';
import { searchSosProviders } from './sos-providers.ts';

test('provider search refuses to invent results when the Maps key is missing', async () => {
  await assert.rejects(
    () => searchSosProviders({ area: 'sample area' }, ''),
    /PROVIDER_API_NOT_CONFIGURED/,
  );
});

test('provider cards are built only from Places API responses and include available real fields', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    const nearby = String(input).endsWith('searchNearby');
    const payload = nearby
      ? { places: [{ id: 'places/example-hospital', displayName: { text: 'Test Hospital from API fixture' }, formattedAddress: 'API supplied address', nationalPhoneNumber: '+911234567890', primaryType: 'hospital', types: ['hospital'], businessStatus: 'OPERATIONAL', googleMapsUri: 'https://maps.google.test/listing' }], routingSummaries: [{ legs: [{ distanceMeters: 3400 }], directionsUri: 'https://maps.google.test/directions' }] }
      : { places: [{ id: 'places/example-doctor', displayName: { text: 'Test pediatric search result' }, formattedAddress: 'Another API supplied address', primaryType: 'doctor', types: ['doctor'] }], routingSummaries: [{ legs: [{ distanceMeters: 5100 }] }] };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const result = await searchSosProviders({ latitude: 12.9, longitude: 77.6, radiusMeters: 10000 }, 'server-only-test-key', fetcher);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((request) => request.url.startsWith('https://places.googleapis.com/v1/places:')));
  assert.ok(requests.every((request) => (request.init?.headers as Record<string, string>)['X-Goog-Api-Key'] === 'server-only-test-key'));
  assert.equal(result.providers.length, 2);
  assert.equal(result.providers[0].name, 'Test Hospital from API fixture');
  assert.equal(result.providers[0].distanceMeters, 3400);
  assert.equal(result.providers[0].directionsUrl, 'https://maps.google.test/directions');
  assert.match(result.providers[1].category, /specialty not independently verified/);
  assert.equal(result.source, 'Google Maps Places API');
});

test('empty Places API results remain empty', async () => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ places: [], routingSummaries: [] }), { status: 200 });
  const result = await searchSosProviders({ area: 'sample area' }, 'server-only-test-key', fetcher);
  assert.deepEqual(result.providers, []);
});
