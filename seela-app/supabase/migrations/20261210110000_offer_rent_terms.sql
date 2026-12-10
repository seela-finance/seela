-- Lot 1 (offres centrées sur le loyer) : conditions que le client compare entre les offres.
-- first_rent_amount : premier loyer majoré HT (null = identique aux suivants).
-- end_of_contract : 'option_achat' | 'restitution' | 'restitution_ou_rachat'.
-- purchase_option_pct : option d'achat ou prix de rachat en % du montant financé.
-- rent_covers : ce que couvre le loyer (texte court, « Matériel seul » par défaut côté affichage).
-- Le taux reste en base (calcul interne) mais n'est plus lisible par le client.
-- Rejouable.

ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS first_rent_amount NUMERIC;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS end_of_contract TEXT;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS purchase_option_pct NUMERIC;
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS rent_covers TEXT;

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

GRANT SELECT (first_rent_amount, end_of_contract, purchase_option_pct, rent_covers) ON public.offers TO authenticated;
