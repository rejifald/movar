# @movar/audit-engine

## 0.2.1

### Patch Changes

- 3fe61af: The audit no longer mistakes an answer to `Accept-Language: en` for what a site shows by default. A site that opens in Ukrainian and switches to English on request used to fail `ua/state-language-not-default` or `ua/state-language-absent`; those rules now judge only what the site served to a request that stated no language and carried no cookies, at the address the audit was given. An English page the audit reached by following the site's own link to `/en/` is no longer reported as the default either; for this, evidence now records which addresses the audit was asked for (`requestedUrls`, `schemaVersion` 7), and older evidence is judged as before. `ua/state-language-not-default-by-ip` compares the same kind of response between network locations, and now also notices a site that redirects each location to a different language. Rules that follow a declared language link (`core/hreflang-target-wrong-language`, `core/hreflang-not-reciprocal`, `core/switch-no-effect` and the volume check in `ua/state-language-version-lesser`) read the page that link opens by default, not the first one the audit happened to collect there. `core/switch-bounces` and `core/hreflang-target-unresolvable` likewise read the request that stated no language, so a redirect given to a stated preference is no longer reported as a language version nobody can reach.
- a7580b3: A saved Movar Audit report no longer contains cookie values or other response headers that describe whoever ran it, and the command-line report prints the audited site's text without control characters.
- 2ff8bdd: Movar Audit now reads no more than 4 MB of a page and says so when a page is larger, and the command-line audit no longer follows a site's redirects or language links to addresses on your own machine or local network.
- Updated dependencies [c09932d]
- Updated dependencies [c51b1c9]
- Updated dependencies [3fe61af]
- Updated dependencies [c586b6e]
- Updated dependencies [a7580b3]
- Updated dependencies [3f5f64d]
- Updated dependencies [beff57a]
- Updated dependencies [af87b13]
- Updated dependencies [f22f1b5]
- Updated dependencies [c4f0e5c]
- Updated dependencies [2ff8bdd]
  - @movar/audit@0.2.3

## 0.2.0

### Minor Changes

- a04a49b: The Safari app becomes one list instead of three tabs. On iPhone it opens on «Мовар»:
  the Safari setup card until you confirm it, then Movar Audit with this session's audits,
  then your language settings, each opening its own screen. On Mac the same list is the
  window's sidebar, and its status row shows whether the extension is on, with a button
  that opens Safari's settings. The language Detector is removed from the app, and the
  engine drops its `detect.*` messages.

## 0.1.3

### Patch Changes

- Updated dependencies [9922003]
  - @movar/lang-detect@0.0.2
  - @movar/audit@0.2.2
  - @movar/settings@0.0.3

## 0.1.2

### Patch Changes

- @movar/audit@0.2.1

## 0.1.1

### Patch Changes

- 1463e3b: Digest a redirect's destination with the destination's own headers, and let the request budget end a chain instead of the audit.

  Two defects in the redirect-walking collector, landed together because they are the same seam: `probe()` records one observation about **two resources**, and each caller has to name which one it means.

  **A redirect's `Link` header was stamped onto the page it points at.** `ProbeEvidence.responseHeaders` is deliberately the **first** response's — `core/serving-vary-missing` asks about the resource a shared cache stores for the probed URL, and a locale-autodetect `302` at `/` is that resource, while the `/uk/` page behind it is a fixed-locale URL that correctly does not vary. That field stays exactly as it is. It was simply the wrong field to read the _destination document's_ declarations from: `addPage` handed it to `createPageSet`, which parsed its `Link: …; rel="alternate"` and its `Content-Language` into the digest of the page at the **end** of the chain. Two resources' declarations in one `DocumentEvidence`, and `core/inventory-sources-disagree` then published the collector's own merge as a defect of the site — a `302` carrying `hreflang="de"` in front of a page declaring only `hreflang="uk"` failed **twice**, once per direction, about two resources neither of which disagrees with itself. That is a false `fail` naming a real site, produced entirely by the collector.

  `ProbeEvidence.finalResponseHeaders` (`EVIDENCE_SCHEMA_VERSION` 6, additive and optional) now records the destination's, and `documentHeadersOf` in `collect/assemble.ts` is the one place the pair is read back — beside `finalUrlOf`, which answers the same question about the URL. It is written **only where the chain redirected**: on an empty chain the first response _is_ the serving one, so a byte-for-byte second copy on every probe of every bundle ever stored would say nothing new — the same reasoning that keeps `redirectChainTruncated` out of every untruncated probe. Where a chain redirected and no destination headers were recorded — a pre-v6 bundle, or `AuditProbe.swift`, which sends only the first response's today — the helper answers `undefined` and the document is digested with **no** header declarations. That is the honest degradation: an alternate the collector did not collect is a gap, one taken off another resource is an accusation. It lives in `assemble.ts` rather than in each collector for the reason that module exists — two runtimes answering "which headers are this document's?" differently report different findings about the same site — so `@movar/audit-engine`'s WebView collector is fixed by reading the same helper, with no protocol change and no native work.

  **A budget reached mid-chain killed the audit instead of ending the walk.** `spend()` sits inside the per-hop fetch, so one `probe()` costs anywhere from 1 to `maxHops + 1` requests and a redirecting target can hit the ceiling on a hop nobody could have predicted; `RequestBudgetExhaustedError` then came out through `collectNetwork` and took the whole run with it. Measured across 1080 randomized configurations during the #481 review, it threw on 119 — a user who set a tight `--budget` on a site with a redirecting alternate got a crash instead of a partial report. The error's own sentence is the argument against that: an audit must _state_ what it did not fetch, and a crash states nothing at all. `walk` now stops at the budget exactly as it stops at `maxHops`, answering with the chain it has and the last 3xx it really got.

  **One flag for both ceilings, not a sibling.** A budget-ended chain sets `redirectChainTruncated`, the vocabulary #482 established. What a rule needs to know is whether the walk saw where the chain ended, and neither ceiling did; a second flag would mean every reader has to remember to ask twice, and the reader that forgot would publish `pass` off a chain nobody saw the end of — the exact defect #482 closed, reopened on the budget path. _Why_ the walk stopped is the operator's business (raise `--budget`, raise `maxHops`) and not a different fact about the site — and no reader needs to know: the bundle deliberately does not say, since `maxHops` is not on the wire and a bundle is adjudicated by a kernel that never saw the collector that wrote it. So `core/switch-bounces` publishes it as the same `observed` `warn`, naming the hops it did see and never claiming to know where the chain landed.

  **Finishing the run means every rule now answers about a chain nobody walked to its end, and one of them was accusing the site for it.** `core/hreflang-target-unresolvable` resolves a declared target against the collected page set, and a truncated chain produces no page — nobody fetched the URL the last hop named — so it published a `declared` **fail**, _"the declared alternate cannot be reached"_, in the same report as the `core/switch-bounces` warn saying reachability _was not determined_. Two findings contradicting each other about one site, and the accusing one carried the verdict; before this change the crash meant no report existed to contain them. It withholds that finding on the flag now, so the warn is the only thing said about such a target. **Withholding is not passing**: the page reads `not-applicable` rather than `pass`, and nothing in the report claims the target resolves. The same defect was older than the budget path — an 11-hop chain sets the same flag and failed here too — and the one check covers both ceilings.

  The **first** hop of a probe still throws. Asking for a probe the budget cannot pay for at all is a caller that did not read `remaining()`, not an observation about a site, so the graceful stop never degrades into the silent cap `RequestBudgetExhaustedError` exists to prevent — and `collectNetwork` and `followDeclared` both check the ceiling before they ask.

- 54f925d: Stop the Safari collector throwing away a redirect chain that one of its ceilings cut short, so the app and the CLI adjudicate the same site the same way.

  #482 fixed this in the Node collector: falling out of `walk`'s hop loop used to answer no response at all, which `resolveOutcome` read as `error` and `adjudicableProbes` dropped before anything — capability derivation included — saw it. Eleven requests spent against a live third-party site, the whole chain sitting in `redirectChain`, and `core/switch-bounces` — the rule the walk exists for — handed nothing. `AuditProbe.swift` is a conformer to the same wire contract and still did the old thing, so the same site audited from the app and from the CLI produced different verdicts on the most pathological chain there is, and neither report said which collector's ceiling was responsible.

  What made it plainly a bug rather than a policy is unchanged from #482 and holds identically in Swift: a **cyclic** chain exits through the `seen` check with a live response and stays fully adjudicable, so a 2-hop loop was evidence and an 11-hop chain was discarded.

  The ceiling now keeps the last 3xx the walk actually got — `status` is that 3xx rather than a `0` claiming no response at all, which is false of eleven of them — sets `outcome: "ok"`, and emits `redirectChainTruncated`. A challenge asserted by that last redirect still wins and yields `blocked`, matching what `resolveOutcome` does with the same headers. The flag is written only when true, as `omittableFields` writes it: absent is already the wire's "this chain reached its own end", and a `false` on every other probe would say the same thing at the cost of a field on every bundle ever stored.

  **The request budget running out mid-chain is the same fact and now exits the same way.** It is the walk's other stopping condition, and it used to record `error` / `status: 0` on the grounds that `probe.ts` raised `RequestBudgetExhaustedError` out of the whole probe and left nothing to conform to. #500 ended that: `hops.length > 0 && spent >= budget` now returns through the same `finish(lastResponse, null, { truncated: true })` the hop cap does, because throwing out of a hop nobody could have predicted killed a run that had already collected most of a site. A chain the budget ended is precisely the shape the hop cap already had — a chain with an end this probe never reached — and which ceiling stopped the walk is a difference between two audits, not between two sites, which is why **one flag answers both** and the wire has never had a field naming the ceiling.

  That is not an edge case here. `MATRIX_HEADERS` is five legs against an `AUDIT_BUDGET` of 40, and a chain of `h` hops costs `h + 1` requests per leg, so `5(h + 1) > 40` stops an ordinary site from **eight** hops on — under a `maxHops` of ten, where the hop cap never fires at all. Left as it was, the app would have gone on dropping exactly the chains the CLI keeps, and `outcome: 'error'` there is what `adjudicableProbes` drops before capability derivation, which is how a probe becomes `null` and a rule reasoning about a chain that never finished accuses instead.

  **A probe whose FIRST request the budget cannot pay for still refuses outright**, matching the only case `probe.ts` still throws for: that is a caller that did not read `remaining()`, not an observation about a site. It cannot reach the branch above. `claim()` grants only when `spent < budget` and sets `inFlight` inside the same serial `state` queue that `spendOne()` mutates from, so nothing can spend between the grant and the walk's first spend and a concurrent probe is refused rather than queued — the first `spendOne()` after a grant always succeeds. Failing it therefore implies `depth >= 1`, with a 3xx already in `redirectChain`, `status` already holding it and `lastRedirectHeaders` already its headers, which is exactly Node's `hops.length > 0`.

  **The kernel needed no change, but the bridge did.** `core/switch-bounces` already keys on the flag rather than on the schema version, so it publishes a truncated chain as an `observed` `warn` naming the hops it did see — never saying where the chain lands, never grading it a bounce, never letting it settle into `pass`. But `@movar/audit-engine`'s `collect.ts` narrows every field off the native reply before it reaches `Evidence`, and an unlisted field is dropped: a probe emitting the flag natively and a bridge silently discarding it is the same silence one layer further out. It is narrowed on `=== true` rather than on truthiness, because the reply is untrusted and a host sending `"false"` has not said the chain was cut short.

  This closes the last capability divergence behind `EVIDENCE_SCHEMA_VERSION` 5: Safari stamps 5 and can now carry every field 5 promises. Safari's old behaviour degraded in the SAFE direction — the chain was dropped, never misread — which is why this was not urgent the way #482 was.

  Verified by compiling `AuditProbe.swift` against the Command Line Tools SDK and driving the real `URLSession` walk at a loopback server: an endless chain records 11 hops with `status` 302, `outcome` `ok` and the flag set, pointing at the URL nobody fetched; a chain that closes its own loop and one that reaches a real page both leave the flag absent; and an endless chain behind a `cf-mitigated` header comes back `blocked` and truncated. The budget branch was driven the same way, with a budget of 5 against the same endless chain so it stops well before `maxHops`: 5 hops, `status` 301, `outcome` `ok`, the flag set and `finalUrl` naming the sixth URL nobody fetched — `blocked` instead when the same chain answers `cf-mitigated` — while a second probe on the same spent `runId` still comes back `error` / `status: 0` with `refused: "budget-exhausted"` and no flag.

- Updated dependencies [82a55ff]
- Updated dependencies [1463e3b]
- Updated dependencies [eb7469c]
- Updated dependencies [a46a5cf]
- Updated dependencies [2d99090]
  - @movar/audit@0.2.0

## 0.1.0

### Minor Changes

- 0fc5446: Rebuild the Safari host app's Audit tab in SwiftUI, over the headless engine. Detector is the only web tab left.

  This was the slice `docs/native-shells.md` predicted would collect the most: "an expandable list of rule results is a native list, and it is what users spend their time in". 1,700 lines of React — a composer, a full-screen acknowledgement, and a 1,064-line report — become a stock `List` of `DisclosureGroup`s. The prediction held; what it did not anticipate is written up in the ADR.

  **Nothing native adjudicates anything.** `engine.js` now runs in a `WKWebView` that never draws, so every verdict, count and downgrade still comes out of `evaluate()`, the same pure kernel the CLI runs. That is what makes a native renderer safe at all: consistency was never a property of two runtimes drawing the same pixels, and a Swift reimplementation would have been a second adjudicator. The Swift side decodes a `Report` and lays it out.

  The engine had to answer two questions a `Report` cannot. A `RuleResult` carries no family, so a shell has no way to know which section `core/switch-bounces` belongs in — the React report reconstructed it by importing `CORE_RULESET`, and a native table hardcoding it would have silently mis-filed every rule added after this binary shipped, into no section at all. And a shell must never grow its own artifact renderer, because the exported file is the thing a site owner re-runs, so all of them and the CLI have to emit the same bytes. Hence `catalogue.describe` (structure, not strings — the ADR's line that native owns display copy still holds) and `audit.artifact`. Both additive; the protocol version did not move. `dispatch` also gained an unknown-kind branch: `handle` never rejects, so a request this build cannot answer must produce a stated refusal rather than no event at all, which would strand a caller on a reply that can never arrive.

  Three things the port taught about hosting an engine in a WebView. **It has to be IN the view hierarchy**, at zero size — a `WKWebView` with no window is a suspendable web process on iOS, and an audit stalled mid-matrix would read as a site that stopped answering, which is a false observation about a named company. "Never displayed" survives; "never attached" does not. **The two big payloads travel as text**: `audit.complete` hands `report` and `evidence` over pre-stringified, so Swift keeps exactly the bytes it re-sends for an export while decoding only the thin slice the screen draws — a bundle is mostly sampled text nodes, and materialising those per remembered run is the difference between a session of audits fitting on a phone and not. And **every request must end**: the engine failing to load, or its web process being jetsammed, both used to leave a button reading "Auditing…" until the app was force-quit. Both now fail loudly, and a crash costs the run in flight rather than the rest of the session.

  Two controls changed rather than ported. **Removal lost its confirmation**, correctly: the web list had to ask because its `×` was one stray tap from spending another full matrix of requests against somebody else's server, and swipe-to-delete charges that same deliberation without a second screen — the system control doing the same job, which is the only ground the About slice allowed for replacing a hand-rolled one. And **the filter pills became a `Menu`**, because the web bar wrapped and on a 390pt phone six pills hid their own last two options behind an invisible scrollbar; a menu states the active filter on its own row and keeps each option's count, which was always the useful part of a pill.

  i18n took its first generated step. The 46 Ukrainian rule titles and 6 family headings are written into `Localizable.strings` by `scripts/gen-audit-strings.mts`, which runs as part of the host app's build beside the bundle sync — those tables already carry a drift guard on the TypeScript side, and hand-copying the output would have put a second, unguarded copy one commit behind the guarded one. The ~70 prose strings stay hand-written: the native screen's wording deliberately differs from the web's in places (a filter row that needs a label, no per-row "Remove &lt;target&gt;" because swipe-to-delete names its own row), and a generator would have to encode which. Plurals are the one grammar rule still in Swift — English needs two forms and Ukrainian three, and a `.stringsdict` means a new localized variant group in the Xcode project for both app targets, which is a bigger change than the strings it would carry.

  `AuditTab.tsx` and `AuditReport.tsx` stay in `apps/safari-host-app` for the standalone web build, exactly as the Settings and About panels did. The bridge's `exportReport` case stays too, now delegating to the same `HostActions` the native button calls.

  Both schemes build clean, and the tab was exercised end to end on an iPhone 17 Pro simulator against a live site: the acknowledgement, a real run through the Swift prober, the response matrix, the Ukrainian rule titles, a disclosure's missing-capability sentence, the jurisdiction pack producing a cited finding under its own family heading, and an export rendering a 210 KB artifact into the share sheet.

- 00d61b3: Start the native shells: render the About tab in SwiftUI, and move the audit into a headless engine every platform can host.

  The Safari wrapper app has been React in a `WKWebView` since it existed, which was right while it was mostly a launcher. It is becoming a tool a site owner runs against their own site, and two things follow. A WebView cannot render platform components — Liquid Glass, Fluent and Material are not CSS, and the tab bar was a `<div role="tablist">` with hand-rolled arrow keys. And an audit report is a long list of expandable rule results, which is the shape native list virtualization handles best and a deep DOM tree handles worst.

  The objection was that identical rendering across platforms is what proves "same evidence, same answer". It is not: that invariant lives in `evaluate()`, a pure function from `Evidence` to `Report` that `purity.test.ts` already enforces. It is a property of the data and it survives any renderer. So the UI goes native per platform and the kernel stays the single source of truth — the split is written up in `docs/native-shells.md`.

  `@movar/audit-engine` is the headless half: the collector, the DOM digest and the kernel in one bundle a shell loads into an offscreen WebView that never renders. It is a system WebView rather than an embedded JS engine because `digest-dom` needs a genuine `Document` — `@movar/lang-pickers` narrows with `instanceof HTMLAnchorElement` on globals, and a shim that is subtly unfaithful returns `not-applicable` on four rules instead of failing loudly, which is a false pass on somebody's audit. HTTP stays native, so `default-src 'self'` keeps forcing every byte of egress through one auditable file; that is now a property of Movar Audit on any platform rather than a quirk of Safari. Two things that were hardcoded to Safari became inputs: the probe is injected, and the collector id is declared by the host, because a run on Android has to say `okhttp` and mean it. The Safari host app is that engine's first consumer rather than a second copy of it: its Audit tab calls `runAudit`, so the collector, the probe contract and the collector's tests exist once — and its reports pick up the engine stamp for free, which a screen adjudicating on its own could not have done.

  Every report now names the build that produced it. `Report` gains an `EngineStamp`, written during `evaluate()` rather than patched on afterwards, because a report exists to be re-adjudicated and "run this evidence again" is unanswerable without knowing which engine judged it the first time. The stamp is optional on the type — `evaluate()` is pure and the CLI and its tests share no build identity, and a pure function cannot learn its own — so each runtime supplies it, which is also what lets one adopt it at a time. A report that carries none renders as _unknown_, never as a default: filling in the running build's version inside the one field whose job is to say which code to go back to would mint an identity nobody shipped, and a wrong answer that looks right sends a reader to the wrong commit.

  The bundle is built and synced into the app's resources by both Safari build paths, and referenced from the Xcode project. That is compliance, not convenience — every store forbids downloading and executing code at runtime, so a future change that fetched the engine from a CDN would be a violation on all three rather than an optimisation.

  Appearance is each platform's canonical stock look, and the drift between platforms is the deliverable rather than a defect. The brand surface that crosses is one accent and the mark; the UI face is the system face, because shipping Manrope would fight Dynamic Type and break the metric alignment stock layouts rely on next to SF Symbols. Two ADR assumptions did not survive contact: `.tint()` is macOS 12 against this app's macOS 11.0 floor, and `SettingsLink` cannot reach Safari's Extensions pane at all — both are corrected in the doc.

  Only About is native so far; Detector, Audit and Settings still render in the WebView behind a native `TabView`, and the web layer stopped drawing its own tab bar so the two do not both appear. **None of the Swift has been compiled or run** — it typechecks for macOS 11 and its localisation and project edits validate, but there is no Xcode on the machine this was written on, the iOS branches got syntax checking only, and re-parenting one `WKWebView` across three SwiftUI containers on tab change is unproven on a device. The VoiceOver announcement the web banner had via `aria-live` is dropped rather than hand-rolled, which is a real regression tracked separately.

### Patch Changes

- Updated dependencies [0150a77]
- Updated dependencies [00d61b3]
  - @movar/settings@0.0.2
  - @movar/audit@0.1.0
