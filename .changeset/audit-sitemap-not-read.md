---
'@movar/audit': patch
---

The audit no longer says it checked a sitemap: no collector reads one. A language menu entry that no hreflang link or `Link` header declares (`core/picker-option-undeclared`) is now a warning, not a failure, because the site may declare that language in its sitemap.
