---
'@movar/extension': patch
---

Snoozing a site, or turning it off from the crash screen, now covers the site's subdomains everywhere. Before, a break on `example.com` stopped Movar asking `news.example.com` for your language, yet Movar went on switching and hiding there, and the popup and the toolbar button said nothing about a break. Now `news.example.com` rests too, both say so, and "Resume now" or "Turn on for this site" pressed there ends the break for `example.com` as well. A break on `news.example.com` still leaves `example.com` working. A site turned off from the crash screen is also left alone from the very next request; before, Movar could keep asking it for your language until something else changed.
