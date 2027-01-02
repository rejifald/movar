---
'@movar/audit': patch
---

An alternate or a switcher entry in the declaring page's own language, or `x-default`,
that redirects back to that page now counts as a working self-reference and is no longer
reported as unresolvable. A link that promises another language and comes back still fails.
