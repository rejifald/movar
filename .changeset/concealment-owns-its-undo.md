---
'@movar/extension': patch
---

Showing hidden content now puts the page back exactly as the site had it. Cards, language switcher entries and their separators keep the site's own layout after "Show", "Show everything", a change of hiding mode or turning Movar off, where some used to come back out of place. Pressing "Show" on a covered card that holds another covered card now brings back everything in it, where the part around the inner card used to stay missing. "Hide all" is now remembered when you press it on a card that a change of hiding mode had just covered. And when a site adds text inside a card Movar has already looked at, Movar now looks again, instead of waiting for something else on the page to change.
