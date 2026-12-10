-- Lot 1 (offres centrées sur le loyer) : conditions que le client compare entre les offres.
-- first_rent_amount : premier loyer majoré HT (null = identique aux suivants).
-- end_of_contract : 'option_achat' | 'restitution' | 'restitution_ou_rachat'.
-- purchase_option_pct : option d'achat ou prix de rachat en % du montant financé.
-- rent_covers : ce que couvre le loyer (texte court, « Matériel seul » par défaut côté affichage).
-- recommended / recommendation_reasons : l'offre que l'équipe recommande au client (une au plus par dossier) et ses raisons, une par ligne.
-- instant_response : le financeur a déjà donné son accord (réponse automatique ou par API).
-- Le taux reste en base (calcul interne) mais n'est plus lisible par le client.
-- Rejouable.

ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS first_rent_amount NUMERIC;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS end_of_contract TEXT;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS purchase_option_pct NUMERIC;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS rent_covers TEXT;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS recommended BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS recommendation_reasons TEXT;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS instant_response BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS offers_one_recommended_per_request ON public.offers (request_id) WHERE recommended;

DO $$ BEGIN
  ALTER TABLE public.offers ADD CONSTRAINT offers_end_of_contract_check
    CHECK (end_of_contract IS NULL OR end_of_contract IN ('option_achat', 'restitution', 'restitution_ou_rachat'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.offers ADD CONSTRAINT offers_first_rent_amount_check CHECK (first_rent_amount IS NULL OR first_rent_amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.offers ADD CONSTRAINT offers_purchase_option_pct_check CHECK (purchase_option_pct IS NULL OR (purchase_option_pct >= 0 AND purchase_option_pct <= 100));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT (first_rent_amount, end_of_contract, purchase_option_pct, rent_covers, recommended, recommendation_reasons, instant_response) ON public.offers TO authenticated;
