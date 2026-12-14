-- Lot 2 « Fondations » du cadrage plateforme (10/12/2026). Ajout seul, rejouable.
-- 1. Pièces : relevés bancaires, période couverte, validité, contrôle IA (servent au lot 3).
-- 2. Stockage par société : `companies/<company_id>/...` lisible et inscriptible par les membres de la société,
--    pour que l'équipe puisse déposer à la place du client. Les fichiers existants restent sous `<user_id>/`.
-- 3. Dossier : responsable (reply-to et signature des emails), pause des relances.
-- 4. Journal des emails envoyés au client, lu par l'admin seulement.

ALTER TABLE public.company_documents ADD COLUMN IF NOT EXISTS period_end date;
ALTER TABLE public.company_documents ADD COLUMN IF NOT EXISTS valid_until date;
ALTER TABLE public.company_documents ADD COLUMN IF NOT EXISTS ai_check jsonb;

ALTER TABLE public.company_documents DROP CONSTRAINT IF EXISTS company_documents_kind_check;
ALTER TABLE public.company_documents ADD CONSTRAINT company_documents_kind_check
  CHECK (kind IN ('kbis', 'liasse', 'situation', 'statuts', 'previsionnel', 'identite', 'rib', 'releves'));

DROP POLICY IF EXISTS documents_company_select ON storage.objects;
CREATE POLICY documents_company_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND (storage.foldername(name))[1] = 'companies'
    AND (storage.foldername(name))[2] = public.current_company_id()::text);

DROP POLICY IF EXISTS documents_company_insert ON storage.objects;
CREATE POLICY documents_company_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'documents' AND (storage.foldername(name))[1] = 'companies'
    AND (storage.foldername(name))[2] = public.current_company_id()::text);

DROP POLICY IF EXISTS documents_company_delete ON storage.objects;
CREATE POLICY documents_company_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'documents' AND (storage.foldername(name))[1] = 'companies'
    AND (storage.foldername(name))[2] = public.current_company_id()::text);

ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS reminders_paused_at timestamptz;

CREATE TABLE IF NOT EXISTS public.email_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid REFERENCES public.financing_requests(id) ON DELETE CASCADE,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  template text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  reply_to text,
  status text NOT NULL,
  provider_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.email_log ADD CONSTRAINT email_log_status_check CHECK (status IN ('sent', 'failed', 'redirected'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS email_log_request_id_idx ON public.email_log (request_id, created_at DESC);

ALTER TABLE public.email_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_log FROM anon, authenticated;
