'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, MapPin, Phone, Save, Siren } from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { useChildren } from '@/components/child-context';
import { calculateBabyAge } from '@/lib/age';
import { getSosGuidance, SOS_CALL_HREF, SOS_DISCLAIMER, SOS_EMERGENCY_NUMBER, SOS_WARNING_SIGNS } from '@/lib/sos-guidance';
import type { SosProvider } from '@/lib/sos-providers';

type Contact = { memberId: string; name: string; relationship: string; phoneNumber: string; allowSmsAlerts: boolean };
type EventNote = { id: string; concern: string; child_name: string | null; created_at: string; follow_up_notes: string | null };
const fieldLabels: Record<string, string> = { child_name: 'Child name and age', concern: 'Concern', symptoms: 'Symptoms', allergies: 'Known allergies', medical_history: 'Medical history', medications: 'Current medications', location: 'Location', timestamp: 'Time noted' };

export default function SosPage() {
  const { children, selectedChild } = useChildren();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [events, setEvents] = useState<EventNote[]>([]);
  const [childId, setChildId] = useState('');
  const [concern, setConcern] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [immediate, setImmediate] = useState(false);
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [status, setStatus] = useState('');
  const [savedEvent, setSavedEvent] = useState<EventNote | null>(null);
  const [shareFields, setShareFields] = useState<string[]>([]);
  const [warningSigns, setWarningSigns] = useState<string[]>([]);
  const [providers, setProviders] = useState<SosProvider[]>([]);
  const [providerConfigured, setProviderConfigured] = useState<boolean | null>(null);
  const [providerRetrievedAt, setProviderRetrievedAt] = useState('');
  const [providerError, setProviderError] = useState('');
  const [providerConsent, setProviderConsent] = useState(false);
  const [providerLoading, setProviderLoading] = useState(false);
  const [providerRadius, setProviderRadius] = useState(10000);
  const [saveLocationWithNote, setSaveLocationWithNote] = useState(false);
  const [preparedShare, setPreparedShare] = useState<{ contact: Contact | null; channel: 'sms_composer' | 'device_share_sheet'; summary: string } | null>(null);

  useEffect(() => {
    fetch('/api/sos').then(async (r) => {
      const data = await r.json();
      if (r.ok) { setContacts(data.contacts ?? []); setEvents(data.events ?? []); }
      else setStatus(data.error || 'Emergency notes are unavailable until setup is complete.');
    }).catch(() => setStatus('Could not load saved contacts.'));
    fetch('/api/sos/providers').then((r) => r.json()).then((data) => setProviderConfigured(data.configured === true)).catch(() => setProviderError('Provider discovery status is unavailable. SOS calling remains available.'));
  }, []);

  const child = children.find((item) => item.id === childId) ?? selectedChild;
  const shareSummary = useMemo(() => {
    const lines: string[] = [];
    if (shareFields.includes('child_name') && child) lines.push(`Child: ${child.name}, ${calculateBabyAge(child.birthDate).formatted}`);
    if (shareFields.includes('concern') && concern.trim()) lines.push(`Concern: ${concern.trim()}`);
    if (shareFields.includes('symptoms') && symptoms.trim()) lines.push(`Symptoms: ${symptoms.trim()}`);
    if (shareFields.includes('allergies') && child?.allergies?.length) lines.push(`Known allergies: ${child.allergies.join(', ')}`);
    if (shareFields.includes('medical_history') && child?.complications && child.complications !== 'None') lines.push(`Medical history: ${child.complications}`);
    if (shareFields.includes('medications') && child?.medications) lines.push(`Current medications: ${child.medications}`);
    if (shareFields.includes('location')) lines.push(`Location: ${address || (location ? `${location.lat}, ${location.lng}` : '')}`);
    if (shareFields.includes('timestamp')) lines.push(`Time noted: ${new Date().toLocaleString()}`);
    return lines.join('\n');
  }, [address, child, concern, location, shareFields, symptoms]);

  async function saveNote() {
    setStatus('');
    const response = await fetch('/api/sos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ childId: child?.id || null, concern, symptoms, followUpNotes: followUp, locationLabel: saveLocationWithNote ? address : '', latitude: saveLocationWithNote ? location?.lat ?? null : null, longitude: saveLocationWithNote ? location?.lng ?? null : null }) });
    const data = await response.json();
    if (!response.ok) { setStatus(data.error || 'Could not save the note.'); return; }
    setSavedEvent(data.event); setEvents((current) => [data.event, ...current]); setStatus('Emergency note saved privately to your account.');
  }

  async function saveContact(contact: Contact, phoneNumber: string, allowSmsAlerts: boolean) {
    const response = await fetch('/api/sos/contacts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: contact.memberId, phoneNumber, allowSmsAlerts }) });
    const data = await response.json();
    if (!response.ok) setStatus(data.error || 'Could not update contact.');
    else { setContacts((items) => items.map((item) => item.memberId === contact.memberId ? { ...item, phoneNumber, allowSmsAlerts } : item)); setStatus('Emergency contact settings saved.'); }
  }

  async function findProviders() {
    setProviderError(''); setProviders([]); setProviderLoading(true);
    try {
      if (!providerConsent) { setProviderError('Please confirm before sending your location or entered area to Google Maps Places for this search.'); return; }
      if (!location && !address.trim()) { setProviderError('Choose Use my location or enter an area.'); return; }
      const response = await fetch('/api/sos/providers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(location ? { latitude: location.lat, longitude: location.lng } : { area: address }), radiusMeters: providerRadius }) });
      const data = await response.json();
      if (!response.ok) { setProviderError(data.error || 'Provider search is unavailable. No provider listings are shown.'); return; }
      setProviders(data.providers ?? []); setProviderRetrievedAt(data.retrievedAt ?? '');
    } catch { setProviderError('Provider search failed. No provider listings are shown. You can still call 112.'); }
    finally { setProviderLoading(false); }
  }

  async function prepareShare(contact?: Contact) {
    if (!savedEvent) { setStatus('Save an emergency note before preparing a share.'); return; }
    if (!shareFields.length) { setStatus('Choose at least one detail to share.'); return; }
    const channel = contact ? 'sms_composer' : 'device_share_sheet';
    const response = await fetch('/api/sos/consents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: savedEvent.id, memberId: contact?.memberId, channel, fields: shareFields }) });
    const data = await response.json();
    if (!response.ok) { setStatus(data.error || 'Could not prepare the share.'); return; }
    setPreparedShare({ contact: contact ?? null, channel, summary: shareSummary });
    setStatus('Share prepared. Nothing has been sent. Review the prepared summary and choose the next action.');
  }

  function openPreparedShare() {
    if (!preparedShare) return;
    if (preparedShare.contact) {
      window.location.href = `sms:${encodeURIComponent(preparedShare.contact.phoneNumber)}?body=${encodeURIComponent(preparedShare.summary)}`;
      return;
    }
    if (navigator.share) {
      void navigator.share({ title: 'Mom’s Magic emergency summary', text: preparedShare.summary }).catch(() => setStatus('Share cancelled or unavailable. Nothing was sent by Mom’s Magic.'));
      return;
    }
    void navigator.clipboard.writeText(preparedShare.summary).then(() => setStatus('Summary copied. Nothing was sent. Choose a recipient in your messaging app.')).catch(() => setStatus('Could not open sharing or copy the summary. Nothing was sent.'));
  }

  return <AppShell title="Mom’s SOS">
    <div className="mx-auto max-w-5xl space-y-6 pb-20">
      <section className="rounded-[30px] border border-red-200 bg-red-50 p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="max-w-2xl"><div className="mb-3 flex items-center gap-2 text-red-800"><Siren className="h-6 w-6"/><span className="text-xs font-bold uppercase tracking-widest">Emergency help</span></div><h2 className="text-2xl font-bold text-red-950">Need urgent help?</h2><p className="mt-2 text-sm text-red-900">If you believe there is immediate danger, call emergency services now. Do not wait for this app.</p></div>
          <a href={SOS_CALL_HREF} className="inline-flex min-h-16 items-center gap-3 rounded-2xl bg-red-700 px-7 py-4 text-xl font-bold text-white shadow-lg hover:bg-red-800"><Phone className="h-6 w-6"/>Call {SOS_EMERGENCY_NUMBER}</a>
        </div>
        <p className="mt-5 text-xs leading-relaxed text-red-900">{SOS_DISCLAIMER}</p>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-[28px] border border-white bg-white/80 p-6 shadow-sm">
          <h3 className="text-lg font-bold text-[#292628]">Find nearby healthcare providers</h3>
          <p className="mt-1 text-sm text-stone-600">Search current Google Maps Places listings. Listings do not confirm credentials, pediatric specialty, or appointment availability.</p>
          {providerConfigured !== true && <p role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Nearby provider search is not configured or is unavailable. Add <code>GOOGLE_MAPS_API_KEY</code> to the server environment and enable Places API (New). No provider listings are shown until live results are available. Calling 112 remains available.</p>}
          <label className="mt-4 block text-xs font-semibold text-stone-700" htmlFor="sos-address">Area or address (optional if location is used)</label>
          <input id="sos-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Enter a town, area, or address" className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { if (!navigator.geolocation) { setProviderError('Location permission is not available here. Enter an area instead.'); return; } navigator.geolocation.getCurrentPosition((p) => { setLocation({ lat: p.coords.latitude, lng: p.coords.longitude }); setProviderError('Location ready. Confirm below before sending it for the search.'); }, () => setProviderError('Location permission was denied or unavailable. Enter an area instead.'), { enableHighAccuracy: false, timeout: 10000 }); }} className="inline-flex items-center gap-2 rounded-full border border-stone-200 px-4 py-2 text-sm"><MapPin className="h-4 w-4"/>{location ? 'Location ready' : 'Use my location'}</button>
            <select aria-label="Provider search radius" value={providerRadius} onChange={(e) => setProviderRadius(Number(e.target.value))} className="rounded-full border border-stone-200 bg-white px-3 py-2 text-sm"><option value={5000}>5 km radius</option><option value={10000}>10 km radius</option><option value={25000}>25 km radius</option><option value={50000}>50 km radius</option></select>
            <button type="button" onClick={findProviders} disabled={providerLoading || providerConfigured !== true} className="rounded-full bg-[#292628] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{providerLoading ? 'Searching…' : providerConfigured === true ? 'Search providers' : 'Provider search unavailable'}</button>
          </div>
          <label className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-stone-700"><input type="checkbox" checked={providerConsent} onChange={(e) => setProviderConsent(e.target.checked)} className="mt-0.5"/>I agree to send my selected location or entered area to Google Maps Places for this provider search.</label>
          {providerError && <p role="status" className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{providerError}</p>}
          {providerRetrievedAt && <p className="mt-3 text-xs text-stone-600">Retrieved {new Date(providerRetrievedAt).toLocaleString()} · Source: Google Maps Places API. Provider listings are not independently verified. Please confirm details and availability by phone.</p>}
          {providers.length > 0 && <ul className="mt-3 space-y-3">{providers.map((provider) => <li key={provider.id} className="rounded-xl border border-stone-200 p-3">
            <p className="font-semibold text-stone-900">{provider.name}</p><p className="text-xs text-stone-700">{provider.category}</p><p className="mt-1 text-sm text-stone-700">{provider.address}</p>
            <p className="mt-1 text-xs text-stone-600">{provider.distanceMeters === null ? 'Distance not provided' : `${(provider.distanceMeters / 1000).toFixed(1)} km by road`}{provider.businessStatus ? ` · Google Maps status: ${provider.businessStatus.replaceAll('_', ' ').toLowerCase()}` : ' · Business status not provided'}</p>
            <p className="mt-1 text-xs text-stone-500">Google Maps listing; credentials and specialty are not verified by this app. Availability not confirmed.</p>
            <div className="mt-2 flex flex-wrap gap-3 text-sm">{provider.phone && <a className="font-semibold text-blue-800 underline" href={`tel:${provider.phone}`}>Call {provider.phone}</a>}{provider.directionsUrl && <a className="font-semibold text-blue-800 underline" href={provider.directionsUrl} target="_blank" rel="noreferrer">Directions</a>}{!provider.directionsUrl && provider.listingUrl && <a className="font-semibold text-blue-800 underline" href={provider.listingUrl} target="_blank" rel="noreferrer">Open Google Maps listing</a>}</div>
          </li>)}</ul>}
          {providerRetrievedAt && providers.length === 0 && !providerError && <p className="mt-3 rounded-xl bg-stone-50 p-3 text-sm text-stone-700">No matching provider listings were returned for this search. Try a wider radius or another area.</p>}
          <p className="mt-3 text-[11px] text-stone-500">Google Maps attribution · Search results may be incomplete or out of date.</p>
        </div>

        <div className="rounded-[28px] border border-white bg-white/80 p-6 shadow-sm">
          <h3 className="text-lg font-bold text-[#292628]">Care Circle emergency contacts</h3><p className="mt-1 text-sm text-stone-600">Add a number for an accepted Care Circle member. Messages open in your device’s messaging app; nothing is sent automatically.</p>
          {contacts.length ? <div className="mt-4 space-y-4">{contacts.map((contact) => <ContactEditor key={contact.memberId} contact={contact} onSave={saveContact}/>)}</div> : <p className="mt-4 rounded-xl bg-stone-50 p-3 text-sm text-stone-600">Add and accept trusted people in Care Circle first.</p>}
        </div>
      </section>

      <section className="rounded-[28px] border border-white bg-white/80 p-6 shadow-sm">
        <h3 className="text-lg font-bold text-[#292628]">Prepare an emergency note</h3><p className="mt-1 text-sm text-stone-600">Optional. This does not assess symptoms. Call emergency services directly if urgent.</p>
        {children.length > 0 && <label className="mt-4 block text-xs font-semibold text-stone-700">Child profile<select value={childId || selectedChild?.id || ''} onChange={(e) => setChildId(e.target.value)} className="mt-1 block w-full max-w-sm rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm">{children.map((item) => <option value={item.id} key={item.id}>{item.name} ({calculateBabyAge(item.birthDate).formatted})</option>)}</select></label>}
        {child && <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-stone-700"><strong>Saved health details:</strong> Allergies: {child.allergies?.join(', ') || 'none recorded'} · History: {child.complications || 'none recorded'} · Medications: {child.medications || 'none recorded'} <span className="block text-xs">Manage these details in Profile Settings.</span></div>}
        <label className="mt-3 flex items-start gap-2 text-xs text-stone-700"><input type="checkbox" checked={saveLocationWithNote} onChange={(e) => setSaveLocationWithNote(e.target.checked)} className="mt-0.5"/>Include my current location or entered area in this private saved note</label>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-stone-700">What is the concern?<textarea value={concern} onChange={(e) => setConcern(e.target.value)} rows={3} maxLength={500} className="mt-1 w-full rounded-xl border border-stone-200 bg-white p-3 text-sm" placeholder="Describe in your own words"/></label><label className="text-xs font-semibold text-stone-700">What have you noticed?<textarea value={symptoms} onChange={(e) => setSymptoms(e.target.value)} rows={3} maxLength={1200} className="mt-1 w-full rounded-xl border border-stone-200 bg-white p-3 text-sm" placeholder="Optional details"/></label></div>
        <label className="mt-3 flex items-center gap-2 text-sm font-medium text-red-800"><input type="checkbox" checked={immediate} onChange={(e) => setImmediate(e.target.checked)} />I think this may be an immediate emergency</label>
        <fieldset className="mt-4 rounded-2xl border border-red-200 p-4"><legend className="px-1 text-sm font-bold text-red-950">Urgent warning signs for children 2 months to 5 years</legend><p className="mb-3 text-xs text-stone-700">This short checklist is based on the Government of India NHM guide and is incomplete. It does not assess or rule out an emergency. For children outside this age range, or any serious concern, contact a healthcare professional.</p><div className="grid gap-2 sm:grid-cols-2">{SOS_WARNING_SIGNS.map((sign) => <label key={sign.id} className="flex items-start gap-2 text-sm text-stone-800"><input type="checkbox" checked={warningSigns.includes(sign.id)} onChange={(e) => setWarningSigns((items) => e.target.checked ? [...items, sign.id] : items.filter((item) => item !== sign.id))} className="mt-0.5"/>{sign.label}</label>)}</div><a href="https://www.nhm.gov.in/New-Update-2025-26/Guidelines/SSBSK/SSBSK_Operational%20Guidline_Final_06-08-2026.pdf" target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs font-semibold text-blue-800 underline">Source: National Health Mission, SSBSK Operational Guideline, danger signs (PDF)</a></fieldset>
        <p role="status" className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-900">{getSosGuidance(immediate, warningSigns)}</p>
        <label className="mt-3 block text-xs font-semibold text-stone-700">Follow-up notes (optional)<textarea value={followUp} onChange={(e) => setFollowUp(e.target.value)} rows={2} maxLength={1200} className="mt-1 w-full rounded-xl border border-stone-200 bg-white p-3 text-sm"/></label>
        <button onClick={saveNote} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#292628] px-5 py-3 text-sm font-bold text-white"><Save className="h-4 w-4"/>Save private note</button>
        {status && <p role="status" className="mt-3 text-sm text-stone-700">{status}</p>}
      </section>

      <section className="rounded-[28px] border border-white bg-white/80 p-6 shadow-sm">
        <h3 className="text-lg font-bold text-[#292628]">Choose what to share</h3><p className="mt-1 text-sm text-stone-600">Review the preview, then choose a Care Circle contact or your device share sheet. The app cannot confirm delivery.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">{Object.entries(fieldLabels).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" checked={shareFields.includes(key)} onChange={(e) => setShareFields((items) => e.target.checked ? [...items, key] : items.filter((item) => item !== key))}/>{label}</label>)}</div>
        <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-stone-50 p-4 text-sm text-stone-700">{shareSummary || 'Select details above to preview a message.'}</pre>
        <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => prepareShare()} className="rounded-full border border-stone-300 px-4 py-2 text-sm font-semibold">Prepare device share</button>{contacts.filter((c) => c.phoneNumber && c.allowSmsAlerts).map((c) => <button key={c.memberId} onClick={() => prepareShare(c)} className="rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-900">Prepare text for {c.name}</button>)}</div>
        {preparedShare && <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p className="text-sm font-semibold text-emerald-950">Prepared for {preparedShare.contact?.name ?? 'your device share options'} · not sent</p><pre className="mt-2 whitespace-pre-wrap text-sm text-stone-800">{preparedShare.summary}</pre><button type="button" onClick={openPreparedShare} className="mt-3 rounded-full bg-emerald-800 px-4 py-2 text-sm font-bold text-white">{preparedShare.contact ? 'Open messaging app' : 'Continue to sharing options'}</button></div>}
        {!savedEvent && <p className="mt-2 text-xs text-stone-500">Save a note first to prepare a share.</p>}
      </section>

      <section className="rounded-[28px] border border-white bg-white/80 p-6 shadow-sm"><h3 className="text-lg font-bold text-[#292628]">Saved notes</h3>{events.length ? <ul className="mt-3 space-y-3">{events.map((event) => <li key={event.id} className="rounded-xl bg-stone-50 p-3 text-sm"><strong>{event.child_name || 'Mother'} · {event.concern || 'Emergency note'}</strong><span className="block text-xs text-stone-500">Saved {new Date(event.created_at).toLocaleString()}</span>{event.follow_up_notes && <p className="mt-1">{event.follow_up_notes}</p>}</li>)}</ul> : <p className="mt-2 text-sm text-stone-600">No saved notes yet.</p>}</section>
      <p className="flex items-start gap-2 text-xs leading-relaxed text-stone-600"><AlertTriangle className="h-4 w-4 shrink-0"/>{SOS_DISCLAIMER}</p>
    </div>
  </AppShell>;
}

function ContactEditor({ contact, onSave }: { contact: Contact; onSave: (contact: Contact, phone: string, enabled: boolean) => Promise<void> }) {
  const [phone, setPhone] = useState(contact.phoneNumber);
  const [enabled, setEnabled] = useState(contact.allowSmsAlerts);
  return <form onSubmit={(e) => { e.preventDefault(); void onSave(contact, phone, enabled); }} className="rounded-xl border border-stone-200 p-3">
    <p className="text-sm font-semibold text-stone-800">{contact.name} <span className="font-normal text-stone-500">· {contact.relationship}</span></p>
    <div className="mt-2 flex gap-2"><input aria-label={`${contact.name} phone number`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone with country code" className="min-w-0 flex-1 rounded-lg border border-stone-200 px-3 py-2 text-sm"/><button className="rounded-lg bg-stone-800 px-3 py-2 text-sm font-semibold text-white">Save</button></div>
    <label className="mt-2 flex items-center gap-2 text-xs text-stone-600"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)}/>Allow this number to appear as an SOS text option</label>
  </form>;
}
