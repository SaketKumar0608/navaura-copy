export type SosProvider = {
  id: string;
  name: string;
  address: string;
  category: string;
  phone: string | null;
  businessStatus: string | null;
  distanceMeters: number | null;
  directionsUrl: string | null;
  listingUrl: string | null;
  pediatricianSearchMatch: boolean;
};

type Place = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  businessStatus?: string;
  googleMapsUri?: string;
};
type RoutingSummary = { legs?: Array<{ distanceMeters?: number }>; directionsUri?: string };
type PlacesResponse = { places?: Place[]; routingSummaries?: RoutingSummary[] };

const FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber',
  'places.primaryType', 'places.primaryTypeDisplayName', 'places.types', 'places.businessStatus',
  'places.googleMapsUri', 'routingSummaries',
].join(',');

function category(place: Place, pediatricianSearchMatch: boolean) {
  const types = new Set([place.primaryType, ...(place.types ?? [])].filter(Boolean));
  if (types.has('hospital') || types.has('general_hospital')) return 'Hospital (Google Maps category)';
  if (types.has('medical_clinic')) return 'Clinic (Google Maps category)';
  if (types.has('medical_center')) return 'Medical center (Google Maps category)';
  if (types.has('doctor')) return pediatricianSearchMatch
    ? 'Practitioner listing matching “pediatrician”; specialty not independently verified'
    : 'Doctor / practitioner (Google Maps category; specialty not verified)';
  return pediatricianSearchMatch
    ? 'Google Maps result matching “pediatrician”; provider type/specialty not verified'
    : place.primaryTypeDisplayName?.text || 'Healthcare listing (Google Maps type unavailable)';
}

async function requestPlaces(body: Record<string, unknown>, endpoint: 'searchNearby' | 'searchText', apiKey: string, fetcher: typeof fetch): Promise<PlacesResponse> {
  const fieldMask = body.routingParameters
    ? FIELD_MASK
    : FIELD_MASK.split(',').filter((field) => field !== 'routingSummaries').join(',');
  const response = await fetcher(`https://places.googleapis.com/v1/places:${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fieldMask },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error('Places provider unavailable');
  return await response.json() as PlacesResponse;
}

export async function searchSosProviders(input: {
  latitude?: number; longitude?: number; area?: string; radiusMeters?: number;
}, apiKey: string, fetcher: typeof fetch = fetch) {
  if (!apiKey.trim()) throw new Error('PROVIDER_API_NOT_CONFIGURED');
  const hasCoordinates = Number.isFinite(input.latitude) && Number.isFinite(input.longitude);
  const radius = Math.max(1000, Math.min(50000, Math.round(input.radiusMeters || 10000)));
  const requestBodies: Array<{ body: Record<string, unknown>; endpoint: 'searchNearby' | 'searchText'; pediatric: boolean }> = [];

  if (hasCoordinates) {
    const center = { latitude: input.latitude!, longitude: input.longitude! };
    requestBodies.push({ endpoint: 'searchNearby', pediatric: false, body: {
      includedTypes: ['hospital', 'general_hospital', 'medical_center', 'medical_clinic', 'doctor'],
      maxResultCount: 20, rankPreference: 'DISTANCE', regionCode: 'IN',
      locationRestriction: { circle: { center, radius } }, routingParameters: { origin: center },
    } });
    requestBodies.push({ endpoint: 'searchText', pediatric: true, body: {
      textQuery: 'pediatrician', maxResultCount: 10, regionCode: 'IN',
      locationBias: { circle: { center, radius } }, routingParameters: { origin: center },
    } });
  } else {
    const area = typeof input.area === 'string' ? input.area.trim().slice(0, 160) : '';
    if (!area) throw new Error('LOCATION_REQUIRED');
    requestBodies.push(...[
      { query: `hospitals near ${area}`, pediatric: false },
      { query: `medical clinics near ${area}`, pediatric: false },
      { query: `pediatricians near ${area}`, pediatric: true },
    ].map(({ query, pediatric }) => ({ endpoint: 'searchText' as const, pediatric, body: { textQuery: query, maxResultCount: 10, regionCode: 'IN' } })));
  }

  const responses = await Promise.all(requestBodies.map(async (request) => ({ ...request, result: await requestPlaces(request.body, request.endpoint, apiKey, fetcher) })));
  const providers = new Map<string, SosProvider>();
  for (const response of responses) {
    (response.result.places ?? []).forEach((place, index) => {
      if (!place.displayName?.text) return;
      const route = response.result.routingSummaries?.[index];
      const id = place.id || place.googleMapsUri || `${place.displayName.text}:${place.formattedAddress ?? ''}`;
      const next: SosProvider = {
        id, name: place.displayName.text, address: place.formattedAddress || 'Address not provided by Google Maps',
        category: category(place, response.pediatric), phone: place.nationalPhoneNumber || null,
        businessStatus: place.businessStatus || null,
        distanceMeters: typeof route?.legs?.[0]?.distanceMeters === 'number' ? route.legs[0].distanceMeters : null,
        directionsUrl: route?.directionsUri || null, listingUrl: place.googleMapsUri || null,
        pediatricianSearchMatch: response.pediatric,
      };
      const existing = providers.get(id);
      providers.set(id, existing ? { ...existing, pediatricianSearchMatch: existing.pediatricianSearchMatch || next.pediatricianSearchMatch } : next);
    });
  }
  return { providers: [...providers.values()], retrievedAt: new Date().toISOString(), source: 'Google Maps Places API' };
}
