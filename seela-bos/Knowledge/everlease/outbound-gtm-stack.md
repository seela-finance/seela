---
name: outbound-gtm-stack
description: "Chosen outbound/cold-email stack and ICP for everlease (Lemlist + Mailpool, independent French hoteliers)"
---

everlease's outbound motion (decided June 2026):

**ICP (first target):** independent French hoteliers (non-chain hotels) who may need to finance equipment — bedding/literie, furniture, coffee machines, AV. Reachable decision-makers are the owner/gérant ("Propriétaire", "Gérant", "Directeur d'hôtel"). Lemlist's people DB has ~2.7k such contacts and ~15k small French hospitality companies, but **no buying-intent filter** — "needs to finance now" must be proxied via triggers (recent opening, renovation, ownership change). Note: tiny independent hotels are poorly covered on LinkedIn-derived DBs (Lemlist *and* Apollo); a local source (Google Maps / Pappers-SIREN / Booking) may beat both.

**Tool choices:**
- **Sequencer/data: Lemlist** (kept over Apollo — better FR fit, RGPD, the user already knows it and likes the Claude skills). Plan: Multichannel Expert (~$87/mo annual) for the 450M DB + LinkedIn; Email Pro (~$63) only if data is sourced elsewhere.
- **Sending infra: Mailpool** (chosen over Zapmail — cheaper at low volume ~$2.50–4/inbox vs Zapmail's $39 for 10, and avoids Zapmail's India-reseller IP deliverability concern for FR/EU).
- **Warmup: lemwarm** (bundled in Lemlist → skip Mailpool's warmup add-on).
- Send from **secondary lookalike domains** (e.g. everlease-finance.fr), never from everlease.fr.

Status: stack chosen, not yet built. Next steps pending: buy secondary domains, DNS (SPF/DKIM/DMARC + 301 redirect), provision Mailpool inboxes, build first 30–50 hotelier list. Related: [brand-rebrand-everlease](brand-rebrand-everlease.md).
