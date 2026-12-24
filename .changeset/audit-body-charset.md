---
'@movar/extension': patch
'@movar/audit': patch
---

Movar Audit reads pages in the encoding they were written in. A page in windows-1251, still common on older Ukrainian sites, was read as if it were UTF-8 by the command-line audit, and by the Safari app when only the page's own markup named the encoding, so its text came out as unreadable characters and its language could not be judged. Both now check the byte-order mark, the response header and the page's `<meta>` tag, in that order, before falling back to UTF-8. A redirect to an address with unencoded Cyrillic in it is followed correctly too.
