---
'@movar/extension': patch
---

Fix an endless reload loop on sites that send you back to the Russian page when Movar
follows their own language link (testerscommunity.com/ru, and other Next.js sites that
remember the last locale in a cookie). Movar now keeps track of where it already tried, so
the second attempt takes the site's language menu instead, and a slow background worker
can no longer hold up a language switch.
