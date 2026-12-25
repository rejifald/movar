---
'@movar/extension': patch
---

Safari: Movar no longer crashes on page load when the page has no body yet (the error
"MutationObserver.observe must be an instance of Node"); it now watches the whole page
instead. The Accept-Language rule also stops failing with "Rule 1 does not have a unique
ID": rule updates run one at a time, and if Safari still refuses a one-step update, the
rule is removed and re-added in two steps.
