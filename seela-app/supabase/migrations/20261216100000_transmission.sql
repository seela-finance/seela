-- Lot 5 « Transmission » (docs/transmission.md) : accord du client, envoi d'un dossier à chaque financeur
-- par un lien de partage que l'équipe envoie elle-même, suivi des ouvertures et des téléchargements.
-- Rejouable. Aucune donnée existante n'est modifiée.

ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS consent_at timestamptz;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS consent_version text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS consent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.leasers ADD COLUMN IF NOT EXISTS transmission_channel text NOT NULL DEFAULT 'link';
DO $$
BEGIN
  ALTER TABLE public.leasers ADD CONSTRAINT leasers_transmission_channel_check CHECK (transmission_channel IN ('link', 'portal', 'api'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.request_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.financing_requests(id) ON DELETE CASCADE,
  leaser_id uuid NOT NULL REFERENCES public.leasers(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'link',
  status text NOT NULL DEFAULT 'pending',
  sent_at timestamptz,
  sent_by uuid,
  responded_at timestamptz,
  response_note text,
  external_ref text,
  credit_note_path text,
  credit_note_name text,
  share_analysis boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, leaser_id)
);

DO $$
BEGIN
  ALTER TABLE public.request_submissions ADD CONSTRAINT request_submissions_status_check
    CHECK (status IN ('pending', 'sent', 'accepted', 'more_info', 'refused'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.request_submissions ADD CONSTRAINT request_submissions_channel_check
    CHECK (channel IN ('link', 'portal', 'api'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS request_submissions_request_idx ON public.request_submissions (request_id);
CREATE INDEX IF NOT EXISTS request_submissions_status_idx ON public.request_submissions (status);

CREATE TABLE IF NOT EXISTS public.share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.request_submissions(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_links_submission_idx ON public.share_links (submission_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.share_link_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.share_links(id) ON DELETE CASCADE,
  kind text NOT NULL,
  document_id uuid,
  label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.share_link_events ADD CONSTRAINT share_link_events_kind_check CHECK (kind IN ('open', 'download'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS share_link_events_link_idx ON public.share_link_events (link_id, created_at DESC);

ALTER TABLE public.request_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_link_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_submissions FROM anon, authenticated;
REVOKE ALL ON public.share_links FROM anon, authenticated;
REVOKE ALL ON public.share_link_events FROM anon, authenticated;
