---
'@movar/extension': patch
---

A setting changed just before you open a page now takes effect on that page. Movar read its settings when a page opened and started listening for changes a moment later, so a change that landed in between was missed until the page was reloaded. In Safari this could happen on the first page opened after turning on content hiding in the Movar app.
