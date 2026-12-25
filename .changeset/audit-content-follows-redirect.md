---
'@movar/audit': patch
---

A declared hreflang or switcher target that redirects is now judged by the page the
redirect ends on. A redirect that ends on the wrong language, on a page that does not
link back, or on the site root was skipped by the rules that read the target, and now
draws their finding, which names both the declared address and the final one. A
redirect back to the declaring page reports as before.
