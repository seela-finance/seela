-- Email de contact d'un membre de l'équipe (17/12/2026) : affiché aux financeurs sur le lien de partage et utilisé en
-- réponse des emails client. Sans valeur, l'email de connexion sert. Rejouable.

ALTER TABLE public.admins ADD COLUMN IF NOT EXISTS contact_email text;
