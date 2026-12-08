---
name: supabase-sql-editor-quirks
description: "Comment faire passer du SQL à Louis dans le SQL editor Supabase prod sans erreurs fantômes (presse-papiers, pas de commentaires, wrapper pg_temp)"
---

Le SQL editor Supabase (prod everlease, projet pniqvqseijmohuuljppm) renvoie « relation "public" does not exist » sur de gros SELECT valides, et sur des requêtes précédées de commentaires.

**How to apply:** mettre le SQL dans le presse-papiers de Louis avec `LANG=en_US.UTF-8 pbcopy` (sans LANG, pbcopy casse les accents : « – » devient « ,Äì »), sans commentaires ; pour un gros SELECT, l'exécuter via une fonction `pg_temp.run_sql(q text)` (EXECUTE ... INTO, renvoie l'erreur en texte) — forme stockée dans `seela-app/supabase/export-baseline.sql`. Tester d'abord en local avec PGlite (`@electric-sql/pglite` installé dans le scratchpad). pg_dump local = 13.0 et Docker absent : pas de `supabase db pull`.

Lié : [autonomous-dev-agent](autonomous-dev-agent.md)
