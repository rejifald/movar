---
'@movar/extension': patch
'@movar/audit': patch
'@movar/audit-engine': patch
---

A saved Movar Audit report no longer contains cookie values or other response headers that describe whoever ran it, and the command-line report prints the audited site's text without control characters.
