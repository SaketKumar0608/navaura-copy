-- Trusted contacts can access only the care-circle summaries and conversations
-- that a mother explicitly shares. Invitations are stored separately so their
-- verification hashes are never visible to invitees.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS mother_complications TEXT;
ALTER TABLE babies ADD COLUMN IF NOT EXISTS complications TEXT;

CREATE TABLE IF NOT EXISTS care_circle_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  contact_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Care team',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked')),
  share_maternal BOOLEAN NOT NULL DEFAULT false,
  share_wellness BOOLEAN NOT NULL DEFAULT false,
  share_nutrition BOOLEAN NOT NULL DEFAULT false,
  share_baby BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS care_circle_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL UNIQUE REFERENCES care_circle_members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS care_circle_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES care_circle_members(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_care_circle_members_mother ON care_circle_members(mother_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_care_circle_members_contact ON care_circle_members(contact_user_id, status);
CREATE INDEX IF NOT EXISTS idx_care_circle_messages_member ON care_circle_messages(member_id, created_at);

ALTER TABLE care_circle_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_circle_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_circle_messages ENABLE ROW LEVEL SECURITY;

-- Keep owner edits limited to sharing flags and revocation. In particular, a
-- browser session cannot attach an unverified account as the accepted contact.
REVOKE ALL ON care_circle_members FROM anon, authenticated;
GRANT SELECT ON care_circle_members TO authenticated;
GRANT INSERT (mother_user_id, contact_name, contact_email, relationship, share_maternal, share_wellness, share_nutrition, share_baby)
  ON care_circle_members TO authenticated;
GRANT UPDATE (status, share_maternal, share_wellness, share_nutrition, share_baby)
  ON care_circle_members TO authenticated;

REVOKE ALL ON care_circle_invites FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON care_circle_invites TO authenticated;
REVOKE ALL ON care_circle_messages FROM anon, authenticated;
GRANT SELECT, INSERT ON care_circle_messages TO authenticated;

CREATE POLICY "Mothers manage their care circle"
  ON care_circle_members FOR ALL
  USING (auth.uid() = mother_user_id)
  WITH CHECK (auth.uid() = mother_user_id);

CREATE POLICY "Accepted contacts can view their membership"
  ON care_circle_members FOR SELECT
  USING (auth.uid() = contact_user_id AND status = 'active');

CREATE POLICY "Mothers manage care circle invitations"
  ON care_circle_invites FOR ALL
  USING (EXISTS (
    SELECT 1 FROM care_circle_members m
    WHERE m.id = care_circle_invites.member_id AND m.mother_user_id = auth.uid()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM care_circle_members m
    WHERE m.id = care_circle_invites.member_id AND m.mother_user_id = auth.uid()
  ));

CREATE POLICY "Care circle members can read messages"
  ON care_circle_messages FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM care_circle_members m
    WHERE m.id = care_circle_messages.member_id
      AND m.status = 'active'
      AND (m.mother_user_id = auth.uid() OR m.contact_user_id = auth.uid())
  ));

CREATE POLICY "Care circle members can send messages"
  ON care_circle_messages FOR INSERT
  WITH CHECK (
    sender_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM care_circle_members m
      WHERE m.id = care_circle_messages.member_id
        AND m.status = 'active'
        AND (m.mother_user_id = auth.uid() OR m.contact_user_id = auth.uid())
    )
  );
