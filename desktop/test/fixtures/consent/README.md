# Consent wall HTML snapshots (Piece 61 test data)

Captured on 2026-12-28 by loading the live URL in Chromium (Electron) and saving
`document.documentElement.outerHTML` after the consent script rendered. Stored gzipped.

| File | Live URL | Consent system seen |
|---|---|---|
| midas.html.gz | https://www.midas.com/ | OneTrust (`#onetrust-banner-sdk`, Cookie Settings) |
| onetrust.html.gz | https://www.onetrust.com/ | OneTrust (`#onetrust-banner-sdk`, Reject All) |
| quantcast.html.gz | https://www.quantcast.com/ | Quantcast Choice (`#qc-cmp2-container`, Google consents) |
| trustarc.html.gz | https://www.trustarc.com/ | TrustArc (`#truste-consent-track`) |
| firestone.html.gz | https://www.firestonecompleteautocare.com/ | cookie notice footer ("This site uses cookies...") |

These are real rendered pages, not hand-made HTML.
