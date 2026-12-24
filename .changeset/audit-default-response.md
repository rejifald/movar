---
'@movar/audit': patch
---

The audit no longer mistakes an answer to `Accept-Language: en` for what a site shows by default. A site that opens in Ukrainian and switches to English on request used to fail `ua/state-language-not-default` or `ua/state-language-absent`; those rules now judge only what the site served to a request that stated no language and carried no cookies. `ua/state-language-not-default-by-ip` compares the same kind of response between network locations, and now also notices a site that redirects each location to a different language. Rules that follow a declared language link (`core/hreflang-target-wrong-language`, `core/hreflang-not-reciprocal`, `core/switch-no-effect` and the volume check in `ua/state-language-version-lesser`) read the page that link opens by default, not the first one the audit happened to collect there.
