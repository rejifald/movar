---
'@movar/audit': patch
---

Every classification in the audit now runs against every language the classifier has a profile for. The serving, switch and `ua/state-language-not-default` rules used to limit it to the languages a site declares, which read Russian text on a Ukrainian and English site as Ukrainian. A language the site does not declare is now reported as that language, and `inventoryCandidates` is no longer exported. `core/serving-declared-never-served` now names only the languages its own requests were answered in, not every language the page served.
