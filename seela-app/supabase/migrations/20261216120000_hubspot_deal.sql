-- HubSpot ↔ admin (16/12/2026) : chaque dossier garde l'id de son affaire HubSpot (une affaire = un dossier au plus),
-- et la dernière étape que l'app y a posée. Rejouable.

ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS hubspot_deal_id text;
ALTER TABLE public.financing_requests ADD COLUMN IF NOT EXISTS hubspot_stage text;

-- Reprise : l'id se lit dans le lien collé à la création d'un dossier assisté (…/record/0-3/<id>).
-- Une affaire liée à plusieurs dossiers : seul le plus ancien reçoit l'id (les autres gardent leur lien).
UPDATE public.financing_requests r
SET hubspot_deal_id = x.deal
FROM (
  SELECT DISTINCT ON (deal) id, deal
  FROM (
    SELECT id, created_at, substring(hubspot_deal_url FROM '/record/0-3/([0-9]+)') AS deal
    FROM public.financing_requests
    WHERE hubspot_deal_url ~ '/record/0-3/[0-9]+'
  ) s
  ORDER BY deal, created_at, id
) x
WHERE r.id = x.id
  AND r.hubspot_deal_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.financing_requests o WHERE o.hubspot_deal_id = x.deal);

CREATE UNIQUE INDEX IF NOT EXISTS financing_requests_hubspot_deal_id_key
  ON public.financing_requests (hubspot_deal_id) WHERE hubspot_deal_id IS NOT NULL;
