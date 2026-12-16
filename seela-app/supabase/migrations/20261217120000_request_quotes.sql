-- Plusieurs devis par dossier (cadrage validé par Louis le 16/12/2026, cas L'Appart Fitness). Ajout seul, rejouable.
-- 1. `request_quotes` : un devis (ou une facture) du dossier, avec son fichier et son fournisseur. Un devis
--    qu'un financeur refuserait est écarté (date, auteur, motif) sans être supprimé.
-- 2. `line_items.quote_id` : chaque ligne connaît son devis, donc son fournisseur.
-- 3. Reprise : chaque dossier existant qui a un document, un fournisseur ou des lignes reçoit un devis avec ses
--    valeurs actuelles, et toutes ses lignes y sont rattachées. Aucun montant n'est recalculé.
-- `financing_requests.document_url` et `supplier_*` restent : copie du premier devis retenu, pour le code d'avant.

CREATE TABLE IF NOT EXISTS public.request_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.financing_requests(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  -- Chemin dans le bucket privé `documents` (null : devis lu sans fichier gardé, ou joint comme pièce du dossier)
  document_path text,
  -- Devis joint comme pièce d'un dossier préparé par l'équipe
  company_document_id uuid REFERENCES public.company_documents(id) ON DELETE SET NULL,
  document_type text NOT NULL DEFAULT 'devis',
  supplier_name text,
  supplier_address text,
  supplier_siren text,
  document_number text,
  document_date date,
  excluded_at timestamptz,
  excluded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  excluded_reason text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  ALTER TABLE public.request_quotes ADD CONSTRAINT request_quotes_document_type_check CHECK (document_type IN ('devis', 'facture'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS request_quotes_request_id_idx ON public.request_quotes (request_id, position);

-- Le client lit les devis de ses dossiers ; toute écriture passe par le serveur (service role)
ALTER TABLE public.request_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_quotes FROM anon, authenticated;
GRANT SELECT ON public.request_quotes TO authenticated;
DROP POLICY IF EXISTS request_quotes_owner_select ON public.request_quotes;
CREATE POLICY request_quotes_owner_select ON public.request_quotes
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.financing_requests r WHERE r.id = request_quotes.request_id AND r.user_id = auth.uid()));

ALTER TABLE public.line_items ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES public.request_quotes(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS line_items_quote_id_idx ON public.line_items (quote_id);

-- Reprise : un devis par dossier qui n'en a pas encore
INSERT INTO public.request_quotes (request_id, position, document_path, document_type, supplier_name, supplier_address, supplier_siren, document_number, document_date, created_at)
SELECT r.id, 0,
  NULLIF(split_part(r.document_url, '/storage/v1/object/public/documents/', 2), ''),
  CASE WHEN r.document_type = 'facture' THEN 'facture' ELSE 'devis' END,
  r.supplier_name, r.supplier_address, r.supplier_siren, r.document_number, r.document_date, r.created_at
FROM public.financing_requests r
WHERE NOT EXISTS (SELECT 1 FROM public.request_quotes q WHERE q.request_id = r.id)
  AND (r.document_url IS NOT NULL OR r.supplier_name IS NOT NULL OR EXISTS (SELECT 1 FROM public.line_items l WHERE l.request_id = r.id));

-- Lignes sans devis : rattachées au premier devis de leur dossier
UPDATE public.line_items l
SET quote_id = (SELECT q.id FROM public.request_quotes q WHERE q.request_id = l.request_id ORDER BY q.position, q.created_at LIMIT 1)
WHERE l.quote_id IS NULL
  AND EXISTS (SELECT 1 FROM public.request_quotes q WHERE q.request_id = l.request_id);
