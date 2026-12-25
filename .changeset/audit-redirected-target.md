---
'@movar/audit': patch
---

A declared target that redirects to a page the run collected is no longer reported
as never reached. The collector files a page under its final URL, so a moved
`/uk/`, or a `www` address that redirects to the bare domain, was published as an
alternate or a picker entry that cannot be reached, and as a Ukrainian version the
run did not collect. A redirect that comes back to the declaring page reports as
before.
