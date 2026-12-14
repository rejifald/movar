---
'@movar/extension': patch
---

Chrome without site access: the popup's per-site actions (snooze, always skip, report) and the crash screen's "turn off for this site" work again, and the toolbar icon shows a snoozed or skipped site correctly. Chrome hides the tab's address without the optional grant, so the content script now reports the page's address itself.
