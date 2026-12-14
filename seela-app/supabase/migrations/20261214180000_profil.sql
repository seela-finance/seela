-- Lot 3 « Mon profil » : activité de la société (renseignée par l'équipe, corrigée par le client) et analyse
-- publiée par l'équipe (étapes 3 et 4 de la progression). Ajout seul, rejouable.

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS main_clients text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS seasonality text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS profile_reviewed_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS profile_reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS profile_criteria text[];

-- Types de financeur seulement, jamais un nom
DO $$
BEGIN
  ALTER TABLE public.companies ADD CONSTRAINT companies_profile_criteria_check
    CHECK (profile_criteria IS NULL OR profile_criteria <@ ARRAY['banque', 'loueur_specialise', 'loueur_independant']::text[]);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
