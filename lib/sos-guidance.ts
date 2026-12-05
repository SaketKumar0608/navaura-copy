export const SOS_EMERGENCY_NUMBER = '112';
export const SOS_CALL_HREF = `tel:${SOS_EMERGENCY_NUMBER}`;
export const SOS_DISCLAIMER =
  "Mom's Magic is a healthcare assistance platform, not a medical diagnosis or treatment service. In an emergency, contact emergency services or seek immediate medical care.";

// Danger signs adapted from India's NHM SSBSK Operational Guideline (2026),
// for children aged 2 months to 5 years. This is a short, incomplete checklist.
export const SOS_WARNING_SIGNS = [
  { id: 'unable_to_feed', label: 'Unable to feed or drink' },
  { id: 'vomits_everything', label: 'Vomits everything repeatedly' },
  { id: 'lethargy', label: 'Very drowsy, unusually limp, or difficult to wake' },
  { id: 'convulsions', label: 'Convulsing now or had a convulsion' },
  { id: 'breathing_difficulty', label: 'Difficulty breathing, fast breathing, or severe chest indrawing' },
  { id: 'dehydration', label: 'Sunken eyes or skin pinch returns slowly with diarrhoea' },
  { id: 'blood_in_stool', label: 'Blood in stool' },
] as const;

export function isSosProviderSearchConfigured(apiKey: string | undefined) {
  const key = apiKey?.trim() ?? '';
  return Boolean(key && !key.startsWith('your-') && key !== 'replace-me');
}

export function getSosGuidance(parentReportsImmediateDanger: boolean, selectedWarningSigns: string[] = []) {
  if (parentReportsImmediateDanger) {
    return 'You marked this as an immediate emergency. Call 112 now or seek immediate medical care. Do not wait for this app or an AI response.';
  }
  if (selectedWarningSigns.length > 0) {
    return 'A warning sign is selected. Seek urgent assessment at a health facility now. If there is difficulty breathing, unconsciousness, convulsions now, or you believe there is immediate danger, call 112 now.';
  }
  return 'Mom’s Magic cannot assess symptoms or tell you that a concern is harmless. If you are unsure, contact a qualified healthcare professional promptly. If you believe there is immediate danger, call 112 now.';
}
