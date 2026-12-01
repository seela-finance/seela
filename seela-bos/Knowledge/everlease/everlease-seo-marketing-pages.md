---
name: everlease-seo-marketing-pages
description: "Where the everlease.fr SEO/GEO marketing pages live and how they're built; the planned next steps (secteurs, blog)"
---

Everlease ran a SEO/GEO session (started 2026-06-30) to rank everlease.fr on intentional queries for its B2B equipment-leasing targets. Architecture decided & built:

- **Marketing/SEO pages live in `seela-app/app/(marketing)/`** (route group), separate from the landing (`app/page.tsx`) and the authenticated app (`app/app/`). They are **server components (SSG)** for crawlability — unlike the landing which is `'use client'`.
- They **reuse the landing `.lp` design system** (`app/landing.css`), wrapped in `<div className="lp">` via `app/(marketing)/layout.tsx`. This is allowed because they're public marketing pages; the CLAUDE.md rule forbidding landing↔app CSS sharing still holds for the authenticated app.
- **Content is data-driven**: `lib/seo/solutions.ts` holds one object per financing type (definition, steps, pros/cons, facts, FAQ, comparison matrix). `components/marketing/SolutionView.tsx` renders any solution identically → consistent SEO structure, differentiated content. Route: `/solutions` (hub) + `/solutions/[slug]` (5 pages: location-financiere, credit-bail, lld, loa, leaseback).
- **Technical foundation**: `app/sitemap.ts`, `app/robots.ts`, `metadataBase` + Organization JSON-LD in `app/layout.tsx`, helpers in `lib/seo/jsonld.tsx` (Service/FAQPage/BreadcrumbList/Breadcrumb), `lib/seo/site.ts` constants. Root layout uses a `title` template `%s | Everlease` — so page `metaTitle` values must NOT include the suffix.

**Secteur pages — BUILT (same session):** `app/(marketing)/secteurs/` hub + `[slug]` for 6 sectors (chr-hotellerie-restauration, sante-cabinets-medicaux, btp-construction, commerce-retail, industrie-production, transport-logistique), data in `lib/seo/sectors.ts`, rendered by `components/marketing/SectorView.tsx`. The solution×secteur angle is the centrepiece: each page maps the sector's equipment → best-fit financing with contextual links to `/solutions/[slug]`. Photo placeholders via `components/marketing/ImageSlot.tsx` — 3 per page; drop a stock image by setting `src` on the photo object in the data (alt/hint already written). Nav has Solutions + Secteurs dropdowns; footer + sitemap include both.

**Canonical domain:** `SITE_URL` in `lib/seo/site.ts` = `https://www.everlease.fr` (the apex `everlease.fr` 308-redirects to www, so www is the indexable host). All canonical tags / sitemap / JSON-LD derive from `SITE_URL` — change it there only.

**Static rendering note:** the `(marketing)/layout.tsx` is deliberately kept free of server cookie reads so all marketing pages prerender (hubs = Static ○, detail pages = SSG ●). The logged-in user pill is fetched client-side inside `MarketingNav` (client component) via `lib/supabase/client`. Don't reintroduce `supabase.auth.getUser()` into the marketing layout — it would force the whole subtree dynamic. The **landing `/` also uses `MarketingNav` + `MarketingFooter`** (its old inline Nav/Footer/Logo were removed) and `app/page.tsx` no longer reads cookies → landing is now Static too.

**Crawlable internal links:** the nav dropdown links render only on open (client state) → NOT in static HTML. The **footer (`MarketingFooter`) is what provides crawlable links** to every solution/secteur from every page (incl. the homepage). If redesigning the footer, keep those links in the SSR output.

**Block alignment convention:** every marketing section uses the full-width `.lp-wrap` (one shared left gutter). Prose-only blocks (hero, intro, FAQ) are width-capped but LEFT-aligned via `.mk-measure` (860px) / `.mk-measure--sm` (760px) — NOT a reduced-width centered `.lp-wrap` (that caused the misaligned left edges bug). Centered CTAs use `.mk-cta-center`.

`npm run build` passes clean (37 static pages). Note: `.next/` can accumulate iCloud `" 2"` duplicate files that break `next build`'s type-check — `rm -rf .next` before building if that happens.

**Secteur set extended to 10 (2026-06-30):** added boulangerie-patisserie, salles-de-sport-fitness, securite-surveillance, audiovisuel-production (verticals validated by Grenke / Crédit Mutuel Leasing competitor analysis). Agriculture was considered but NOT added.

**Matrix `/solutions/[solution]/[secteur]` — AGREED, next to build (Étape B).** 12 curated combos, vague 1: crédit-bail×{santé, industrie, BTP, boulangerie, CHR}, LLD×{transport, BTP}, location-financière×{commerce, fitness, sécurité, audiovisuel}, leaseback×industrie. LOA excluded (weak equipment intent). Build = new `lib/seo/matrix.ts` + `MatrixView` + route + cross-linking + JSON-LD; generateStaticParams only on the 12. Deferred to vague 2: location-financière×boulangerie, and the **equipment-type axis** (`crédit-bail machine-outil`, `location financière informatique`, etc. — often higher volume than sector queries).

**Planned next steps (not built yet):** (1) The solution×secteur long-tail *matrix* pages (e.g. `crédit-bail restaurant`) — highest intent, but write real per-page content, no thin/templated doorway pages (Google scaled-content-abuse risk). (2) Blog with a Notion×Claude Code loop — must keep a **human review gate** before publish (auto-publishing AI content at volume = spam risk); aim 1-2 quality articles/week. Connect Google Search Console to pilot. See [brand-rebrand-everlease](brand-rebrand-everlease.md).

**BLOG — BUILT (session 2026-11-18, PR #130 `louis/seo-blog-maillage` → develop on seela-finance/seela):** data-driven like solutions/sectors. `lib/seo/blog.ts` (type `Article` + `PILLARS` [3: comprendre-comparer, financer-par-equipement, pratique-decision]), hub `app/(marketing)/blog/page.tsx` + `blog/[slug]`, `components/marketing/ArticleView.tsx` (TOC, inline `[label](/path)` link parser, table/callout blocks, BlogPosting JSON-LD via `blogPostingSchema`). **Human review gate = `published: boolean` on each Article: only `published:true` is rendered/listed/prerendered/sitemapped; a draft 404s (dynamicParams=false). Publish = flip to true.** First pillar article live: `credit-bail-ou-lld-differences-comment-choisir`. Full editorial map (15 articles across 3 pillars, to validate before mass redaction) in `seela-app/docs/blog-roadmap-seo.md`.

**MAILLAGE now two-way:** `getSectorsForSolution()` in sectors.ts powers a "Dans quels secteurs ?" section on every Solution page (was one-way secteur→solution only). Nav + footer now carry a Blog link.

**LEGAL pages created** (`/mentions-legales`, `/confidentialite`) to fix the footer's 404 links — **`noindex` + `[À compléter]` placeholders** (SIREN/RCS/siège/retention) until Louis validates; remove noindex after.

**VISUALS still missing:** 4 sectors have placeholders (no jpg in `public/secteurs/`): boulangerie-patisserie, salles-de-sport-fitness, securite-surveillance, audiovisuel-production → 12 photos (`<slug>-hero/-equipement/-ambiance.jpg`). Solution pages have NO images (SolutionView has no ImageSlot) — left as-is (design system avoids decorative photos); revisit if Louis wants hero images there.

**CONTENT MACHINE — Sprint 1 SHIPPED TO PROD (2026-11-24, PR #150 → develop, prod via #151).** Agreed architecture: 6 page families, data-driven factory + human gate + GSC/IndexNow. Built this sprint:
- **Pages money (head terms)** `lib/seo/pillars.ts` + `PillarView` + `pillarPage.tsx`: `/financement-materiel-professionnel`, `/leasing-materiel-professionnel`, `/courtier-financement-equipement-professionnel` (top-level URLs). Target "financement/leasing/courtier matériel pro".
- **Pages métier** (long-tail "financer le matériel de mon X") `lib/seo/metiers.ts` + `MetierView` + `/metiers` hub + `/metiers/[slug]`: studio-pilates-yoga, box-crossfit, hotel, institut-beaute-esthetique, salon-de-coiffure, cabinet-kinesitherapie, cabinet-veterinaire, garage-automobile. Each links up to its `parentSectorSlug`. `getMetiersForSector()` powers secteur→métiers.
- `ProseBlocks` factored out (shared by blog + pillars). Nav has a Métiers dropdown; footer is 5 cols (Financement incl. money pages, Secteurs, Métiers).
- **IndexNow**: key `public/19b28af812bd667e4ad49de3c1d65f01.txt` + `scripts/indexnow.mjs` + `npm run indexnow` (reads live sitemap, POSTs to Bing/Yandex). Run after each prod deploy. **llms.txt** at `public/llms.txt` (GEO).
- **Legal pages now real + indexable** (noindex removed): éditeur = SARL capital 1 000 €, RCS Paris 944 710 367, siège 78 av. des Champs-Élysées 75008 Paris, contact@everlease.fr — NO personal name / "Mojave" per Louis. Footer "© 2026 everlease".

**SEARCH CONSOLE: connected** (Domain property `everlease.fr`, Louis's account) — sitemap `www.everlease.fr/sitemap.xml` submitted (33 public URLs after this sprint). No GSC MCP available → to prioritise next content from real queries, Louis shares Performances→Requêtes. Bing Webmaster still to connect (import from GSC). Next waves (not built): équipement axis, solution×métier matrix, GEO blog articles, more métiers, the 4 missing sector photos.

Backlog des contenus (pages et articles à produire) : artefact https://claude.ai/artifact/ML5CE3pXYoyryTCqTvMUZt.
