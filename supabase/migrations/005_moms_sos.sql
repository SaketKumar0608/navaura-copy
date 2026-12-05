-- Mom's SOS: user-owned emergency notes, narrowly scoped sharing records, and
-- private emergency contact numbers. Calls and messages remain user-initiated.

ALTER TABLE babies ADD COLUMN IF NOT EXISTS allergies TEXT[] NOT NULL DEFAULT '{}'::TEXT[];
ALTER TABLE babies ADD COLUMN IF NOT EXISTS medications TEXT;

CREATE TABLE IF NOT EXISTS care_circle_emergency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_id UUID NOT NULL UNIQUE REFERENCES care_circle_members(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  allow_sms_alerts BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sos_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  child_id UUID REFERENCES babies(id) ON DELETE SET NULL,
  child_name TEXT,
  concern TEXT NOT NULL DEFAULT '',
  symptoms TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ,
  location_label TEXT,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  contacted_provider TEXT,
  follow_up_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sos_share_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES sos_events(id) ON DELETE CASCADE,
  recipient_member_id UUID REFERENCES care_circle_members(id) ON DELETE SET NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms_composer', 'device_share_sheet')),
  shared_fields TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'share_sheet_opened')),
  consented_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_circle_emergency_mother ON care_circle_emergency_contacts(mother_user_id);
CREATE INDEX IF NOT EXISTS idx_sos_events_user_created ON sos_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_share_consents_user ON sos_share_consents(user_id, consented_at DESC);

ALTER TABLE care_circle_emergency_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sos_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sos_share_consents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON care_circle_emergency_contacts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON care_circle_emergency_contacts TO authenticated;
REVOKE ALL ON sos_events FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON sos_events TO authenticated;
REVOKE ALL ON sos_share_consents FROM anon, authenticated;
GRANT SELECT, INSERT ON sos_share_consents TO authenticated;

CREATE POLICY "Mothers manage their SOS contact details"
  ON care_circle_emergency_contacts FOR ALL
  USING (auth.uid() = mother_user_id)
  WITH CHECK (
    auth.uid() = mother_user_id
    AND EXISTS (
      SELECT 1 FROM care_circle_members m
      WHERE m.id = care_circle_emergency_contacts.member_id
        AND m.mother_user_id = auth.uid()
    )
  );

CREATE POLICY "Mothers manage their SOS history"
  ON sos_events FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (child_id IS NULL OR EXISTS (
      SELECT 1 FROM babies b WHERE b.id = sos_events.child_id AND b.user_id = auth.uid()
    ))
  );

CREATE POLICY "Mothers view their SOS share consents"
  ON sos_share_consents FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Mothers record their SOS share consents"
  ON sos_share_consents FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM sos_events e WHERE e.id = sos_share_consents.event_id AND e.user_id = auth.uid())
    AND (recipient_member_id IS NULL OR EXISTS (
      SELECT 1 FROM care_circle_members m
      WHERE m.id = sos_share_consents.recipient_member_id
        AND m.mother_user_id = auth.uid()
        AND m.status = 'active'
    ))
  );
