---
name: brand-rebrand-everlease
description: "Seela is being rebranded to \"everlease\" — domain, brand mark, and where the icon asset lives"
---

Seela (the leasing/financing platform in this repo) is being rebranded to **everlease**. The CLAUDE.md brief still says "Seela" but the public brand/domain is now **everlease.fr** (registered on Hostinger; site/app hosted on Vercel, served at `www.everlease.fr`).

Brand assets: the design exports live in the untracked `Logos everlease/` folder as bloated Claude-Design HTML files (the real SVG path is buried inside ~1.4 MB of inline styles, and the black squircle background is CSS-only, not an SVG `<rect>`). A clean app icon was reconstructed and committed: `seela-app/public/everlease-icon.png` (+ `.svg`), served at `https://www.everlease.fr/everlease-icon.png`. The icon is a black rounded square (#1A1A18) with a white gauge/speedometer mark.

Email: `louis@everlease.fr` (Hostinger Standard Business Email, 10 alias, IMAP/SMTP via `imap.hostinger.com`/`smtp.hostinger.com`), used in Spark. A cross-client HTML email signature using the hosted icon is set up. Related: [outbound-gtm-stack](outbound-gtm-stack.md).
