---
'@movar/extension': patch
'@movar/audit': patch
'@movar/audit-engine': patch
---

Movar Audit now reads no more than 4 MB of a page and says so when a page is larger, and the command-line audit no longer follows a site's redirects or language links to addresses on your own machine or local network.
