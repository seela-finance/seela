-- Lot 4 « Dossier assisté » du cadrage plateforme (maquette validée le 14/12/2026). Ajout seul, rejouable.
-- 1. Dossier créé par l'équipe après l'appel : besoin résumé, situations, contact invité, affaire HubSpot,
--    suivi de l'invitation et des relances. `assisted_at` n'est posé que par l'admin : les relances ne
--    concernent que ces dossiers, jamais les demandes existantes.
-- 2. Pièces demandées pour un dossier (selon sa situation, ou ajoutées par l'équipe).
-- 3. Pièces propres à un dossier dans `company_documents` (devis, plan de financement, facture d'origine…),
--    rattachées à la pièce demandée.

ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS assisted_at timestamptz;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS assisted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS asset_label text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS situations text[];
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS hubspot_deal_url text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS invited_name text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS invited_email text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS invited_at timestamptz;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS last_reminder_at timestamptz;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS completed_at timestamptz;

DO $$
BEGIN
  ALTER TABLE public.financing_requests ADD CONSTRAINT financing_requests_situations_check
    CHECK (situations IS NULL OR situations <@ ARRAY['gros_montant', 'jeune', 'lease_back', 'occasion', 'caution']::text[]);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS financing_requests_assisted_idx
  ON public.financing_requests (assisted_at) WHERE assisted_at IS NOT NULL;

-- Le navigateur ne crée jamais un dossier assisté : seul le serveur (service role) pose ces champs
DROP POLICY IF EXISTS requests_insert_not_assisted ON public.financing_requests;
CREATE POLICY requests_insert_not_assisted ON public.financing_requests AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (assisted_at IS NULL AND invited_at IS NULL);

CREATE TABLE IF NOT EXISTS public.request_pieces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.financing_requests(id) ON DELETE CASCADE,
  kind text NOT NULL,
  -- Libellé libre (pièce « autre »)
  label text,
  -- Motif montré au client
  reason text,
  source text NOT NULL DEFAULT 'equipe',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.request_pieces ADD CONSTRAINT request_pieces_source_check CHECK (source IN ('situation', 'equipe'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS request_pieces_request_id_idx ON public.request_pieces (request_id);

-- Serveur uniquement
ALTER TABLE public.request_pieces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_pieces FROM anon, authenticated;

ALTER TABLE public.company_documents ADD COLUMN IF NOT EXISTS request_piece_id uuid REFERENCES public.request_pieces(id) ON DELETE SET NULL;

ALTER TABLE public.company_documents DROP CONSTRAINT IF EXISTS company_documents_kind_check;
ALTER TABLE public.company_documents ADD CONSTRAINT company_documents_kind_check
  CHECK (kind IN ('kbis', 'liasse', 'situation', 'statuts', 'previsionnel', 'identite', 'rib', 'releves',
    'devis', 'plan_financement', 'cv_dirigeant', 'apport', 'facture_origine', 'inscriptions', 'photos',
    'caution_identite', 'caution_comptes', 'autre'));
