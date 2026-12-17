---
'@movar/extension': patch
---

Google's AI Overview in Russian is hidden again, including when it appears after the page loads. Movar used to make up its mind about a card the first time it saw it. Google writes its AI Overview while the page is already open, so Movar often caught only the Ukrainian «Огляд від ШІ» header, kept the block, and never looked again while the Russian answer filled in. Movar now judges a card again whenever what it says changes. It reads the answer's own words, leaving out Google's header, buttons and sources list. It also recognises the newer layout where the sources sit inside the answer, which had hidden the answer from Movar altogether; each source is still judged on its own. An answer Google labels Russian but writes in Ukrainian is shown once its text arrives.
