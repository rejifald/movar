---
summary: Catalogue of recurring bug *classes* — recognise the signature, apply the guard.
---

# Pitfalls & recurring issue signatures

A catalogue of bug **classes** we've hit (or expect to hit) more than once. Unlike a
changelog of individual fixes, each entry describes a _pattern_: how to recognise it,
where it bites, why it happens, and the durable guard that prevents the whole class.

**Add an entry** when a fix turns out to be an instance of a general pattern rather than
a one-off — especially if the failure was silent (green tests, wrong behaviour in the wild).

**Each entry must be self-sufficient.** A reader should be able to **identify** the bug and
**tackle** it from the entry alone — without following any link, opening a PR, or reading the
implementation. Code paths are pointers to _where_ the pattern lives, never a substitute for
explaining _what_ it is and _how_ to fix it. Write the fix as a recipe, not a reference.

**Per-entry template**

- **Signature** — recognise it from the _symptom_, before you know the cause.
- **Blast radius** — every place in the codebase where the pattern can occur.
- **Root cause** — the underlying mechanism, stated in full.
- **Guard** — a concrete, implementable recipe that kills the class, not just the instance.
- **Instances** — concrete sightings (in-repo file + symbol; describe each self-containedly).
- **Review checklist** — what to ask when touching the blast-radius code.

---

## 1. Language detection fed non-content text ("sample contamination")

> _Tags: language-detection, content-filter, page-content, lang-detect_

**Signature.** A foreign-language item is **kept** (not hidden, not switched) even though a
human plainly reads it as the blocked language. Tell-tales: the item is **short**, and/or it
sits among host UI rendered in the _keep_ language (a "translate" link, store ratings, view
counts, badges). Unit tests stay green because synthetic fixtures use clean, single-language text.

**Blast radius.** Anywhere text is extracted and handed to a language classifier:

- Per-card content filtering — each site extractor serialises a card's text, which is then
  classified to decide hide/keep.
- Page-language detection's text fallback — a whole-page visible-text sample classified to
  decide a redirect, used only when the structural signals (active picker entry, `<html lang>`,
  subdomain, path, self-hreflang) all abstain. Those structural signals carry no free text and
  are immune; only the text fallback is exposed.
- Any new extractor, detector, or text-serialiser added later.

**Root cause.** The serialised sample includes text that is **not the item's own language**:
host-injected UI chrome rendered in the user's UI language (a "Translate this page" link, a
store-rating/delivery annotation row), platform-translated titles, boilerplate, nav/footer.
The classifier is **count-based and provenance-blind** — it cannot tell the site's content from
the platform's chrome — so a couple of keep-language tokens outvote a short blocked-language
body. Russian running text is especially exposed: its distinctive-vs-Ukrainian letters
(`ы`/`э`/`ъ`/`ё`) are rare, so a short Russian snippet may carry only one, which two words of
injected Ukrainian chrome cancel out — flipping the verdict to "Ukrainian, keep".

**Guard — classify the content, not the container.**

1. Serialise an **allow-list** of the item's _own_ content (its title + main snippet/body),
   **not** the whole element. Because an allow-list is a closed set, any chrome the host injects
   _later_ (new annotation rows, badges, links) is excluded automatically — there is no
   ignore-list to grow. This is the opposite of a "strip known chrome" block-list, which is an
   open set: every new chrome type is a silent miss until someone notices and adds a selector.
2. If the allow-list comes up short (a content anchor is missing or rotated, so you'd be
   classifying a bare title), **fall back** to the whole element with known-chrome subtrees
   pruned — but treat this as the rare safety net, not the default path.
3. Anchor every selector on **durable** signals — stable `data-*` attributes, ids, semantic
   tags. **Never** obfuscated/minified styling classes: they rotate without notice, so a
   class-based selector silently matches zero nodes after a redesign while unit tests stay green.
4. For a whole-page detector with no per-item anchor, scope to landmarks (`<main>`/`<article>`),
   treat the verdict as **coarse**, and never let it drive an irreversible action without a guard
   (loop-guard, mode gate).
5. **Validate with a real saved page**, never a synthetic single-language fixture — the bug only
   appears once real host chrome is in the sample. The versioned corpus of trimmed real captures
   lives at **`packages/page-content/fixtures/`**, one subdirectory per verdict surface
   (`google-serp/`, `youtube/`, `pickers/`, `redirect-sites/`). Each `NAME.fixture.html` has a
   sibling `NAME.expected.json` manifest pinning the fixture **shape** (durable selector → count)
   and the expected per-node verdict (`hide`/`keep` + `fromLang`). The fs-backed harnesses live in
   the extension app (which has the node types): `apps/extension/src/lib/corpus-content.test.ts`
   runs the extractor + `classifyBySnippet` over the content surfaces, and
   `apps/extension/src/lib/corpus-pickers.test.ts` routes the picker/redirect surfaces through
   `@movar/lang-pickers` + `getRuleForHost`. **To add a fixture:** save the page, trim it to the
   durable subtree the extractor walks (drop `<script>`/`<style>`/remote assets/PII, keep the
   contaminating chrome — see `fixtures/README.md` for the full recipe), drop it in the right
   surface dir with a manifest, and run the harness. The shape-pin guard makes a vacuous re-save
   that drops the contaminated card fail loudly instead of passing green.

**Instances.**

- **Google SERP** (`packages/page-content/src/google.ts`) — an injected "Translate this page"
  link plus a store-annotation row (rendered in the UI language) were swept into the whole-card
  text and flipped a short Russian shopping result to "Ukrainian", so it survived the filter.
  Fixed per the recipe: serialise the result's title + snippet via an allow-list of durable
  selectors, with a whole-card-minus-chrome fallback (`serializeContentText`).
- **Google AI Overview** (`packages/page-content/src/google.ts`, `AI_ANSWER_CHROME_SELECTOR`) —
  the answer is sampled from the region Google labels with `data-rl`, which looked like a
  chrome-free allow-list until Google moved its own Ukrainian header («Огляд від ШІ»), a hidden
  «Відповідь у режимі ШІ» `<h3>`, its buttons and the sources list inside that region. While the
  answer streamed, the header could be all the region held, and it outvoted a `ru` label.
  Fixed by pruning Google's own markers (`data-ignore-copy`, headings, buttons, source cards)
  from the region's sample, so a region with no answer yet samples empty and its label decides.
  The lesson for the class: a labeled region is not an allow-list — check what else the site
  puts inside it.
- **YouTube** (`packages/page-content/src/youtube.ts`) — already allow-list (video title +
  channel name only), so injected metadata (view counts, timestamps) never enters the sample;
  **not** exposed to this bug. _Adjacent, still open:_ YouTube sometimes **auto-translates the
  title itself** into the UI language — a different mechanism (the platform rewrites the content,
  not separate chrome), with no reliable DOM signal to recover the original yet.
- **Page-language text fallback** (`apps/extension/src/lib/page-text.ts`) — a coarse whole-page
  sample; shares the DNA but is gated behind the structural detector and a loop-guarded redirect,
  so it's by-design, not a defect.

**Review checklist** (when adding or maintaining an extractor or a detector):

- Does the serialised text include anything the _site_ renders in the UI language — links,
  badges, ratings, "translate", view counts, timestamps?
- Is the text an **allow-list** of content selectors (good), or a whole-element / whole-page
  grab (suspect)?
- Would a **short** blocked-language item survive being mixed with a couple of keep-language
  tokens of chrome?
- Are the selectors **durable** (`data-*`, ids, semantic tags) rather than obfuscated styling
  classes?
- Did you test with a **real saved page**, not a synthetic single-language fixture?

---

## 2. Overlay assumed a block-box target ("inline-target degeneracy")

> _Tags: curtain, overlays, content-filter, css, responsive_

**Signature.** A curtain (or any absolutely-positioned overlay) mounted over a target renders
wrong _only for some targets_ while working fine over big cards: the pill **escapes its target
and overlaps its neighbours**, or several overlays **pile into one spot**. Tell-tales — the
broken targets are **inline** (a bare `<a>`/`<span>` run) or **short** (a one/two-line row, e.g.
Google "People also ask"); the overlay is _not_ clipped to the target even though the code set
`overflow: hidden` on it.

**Blast radius.** Anywhere Movar covers a target with an `inset: 0` overlay whose fill/clip
assumes the target is a box:

- The content curtain's **cover** mode (`apps/extension/src/lib/curtain.ts` → `attachCurtain` /
  `applyCoverSideEffects`), used over every content card the filter conceals.
- Any future overlay positioned against a page element it did not itself create (tooltips,
  highlight rings, badges).

**Root cause.** Two CSS facts about **inline** boxes bite together: (1) a `position: relative`
inline element gives an absolutely-positioned child a **degenerate (often 0-width) containing
block**, so `inset: 0` doesn't cover the visible text; and (2) `overflow` is a **no-op on
non-replaced inline elements**, so the overlay is never clipped to the target. The overlay then
paints at the wrong size/place and can't be contained. Separately, a **short block** target _is_
a box but is shorter than a fixed-height overlay, so a vertically-stacked pill overflows and
collides with adjacent overlays.

**Guard.**

1. **Give the overlay a box.** Before applying cover side effects, if
   `getComputedStyle(target).display === 'inline'`, promote the target to `inline-block`
   (snapshot + restore the inline `display`, `!important` to defeat a site rule). inline-block
   establishes a content-sized box that `inset: 0` fills and `overflow: hidden` clips, while
   keeping the element inline in the surrounding flow.
2. **Make the overlay responsive to that box.** Don't hard-size the overlay content. Make the
   overlay a **named size container** (`container: <name> / size`) and let the inner card
   collapse via `@container` queries when the target is short/narrow — shed the description, then
   the secondary action, then the title. Keep the headline + primary action to the smallest size.
   Name the container so the rules can't be driven by a stray page container or leak to a sibling
   skin that has no such container.
3. **Keep the host inside the target.** Cover mode appends its host as a _child_ of the target so
   the page-wide reveal/hide sweeps (which scope to the target) find it. Don't "fix" inline by
   switching to a sibling host — promoting `display` keeps the host in place and the sweeps intact.

**jsdom caveat.** Custom-element cards (`ytd-*`, `ytm-*`) default to `display: inline` in jsdom
(no site CSS), which would trip the inline promotion in tests and diverge from production (where
the site's own CSS makes them block). `apps/extension/src/lib/test-setup.ts` injects
`:not(:defined) { display: block }` to restore that fidelity, so tests exercise the real
block-card path; genuine inline HTML is `:defined`-inline and still promotes as in the browser.

**Instances.**

- **Content curtain over Google PAA rows + inline targets**
  (`apps/extension/src/lib/curtain.ts`) — a fixed ~260×90 vertical pill overflowed short
  `div.related-question-pair` rows (piling up, one overlay per row landing in the same strip) and
  escaped bare inline targets entirely (0-width host). Fixed with the `movar-cover` size container
  - `@container` collapse and the inline→inline-block promotion in `promoteInlineTarget`.

**Review checklist** (when adding or touching an overlay):

- Does the overlay assume the target is a **block box**? What happens over `display: inline`?
- Is the overlay a **fixed size**, or does it adapt to a short/narrow target?
- Is `overflow: hidden` relied on to clip — knowing it **no-ops on inline** targets?
- Is the overlay host a **child of the target**, so target-scoped sweeps still find it?

---

## 3. Emptied container left as a dangling shell ("orphaned wrapper")

> _Tags: content-filter, page-content, concealment, dom_

**Signature.** After concealment, a visibly empty box, list, or section remains on the
page — no text, no cards, sometimes just a lingering toggle or heading — where a group
of items used to be. Tell-tale: every item WITHIN a shared container got concealed
individually, but the container itself (a `<ul>`, a shelf wrapper, a sources-list
dialog) was never its own `ContentNode`, so nothing ever told it to go away.

**Blast radius.** Any container whose children are extracted and concealed as
independent nodes rather than as one unit:

- Any site extractor that emits per-item nodes for a list/shelf (Google's PAA rows, AI
  Overview citation cards, a YouTube shelf) instead of one node per whole shelf.
- Any future extractor with the same per-item-node shape.

**Root cause.** `PageContentModel` is a FLAT list of independent `ContentNode`s with no
parent/child relationship between them. Concealing node A has no way to know A was
container C's last visible child — C is simply never examined, so it is left in the DOM
exactly as before: present, in-flow, and now empty.

**Guard — climb and hide what's left empty, bounded by what's still visible.**

1. After concealing a node, walk up its ancestor chain and hard-hide any ancestor now
   left with no visible content of its own (`concealEmptyAncestors` in
   `apps/extension/src/lib/content-conceal.ts`).
2. "No visible content" must recurse through non-hidden descendants only (a
   `display:none` child — ours or the page's own — contributes nothing) AND must check
   inside any attached shadow root (`hasVisibleContent`) — Movar's own curtain renders
   its pill inside an `open` shadow root, invisible to a light-DOM-only walk, so
   skipping this check would misjudge a curtained-but-otherwise-full container as empty.
3. Stop at the first ancestor that still has visible content — everything above it is
   safe by construction (an ancestor of a non-empty element can't itself be empty).
4. Never climb to `<body>`/`<html>` — this is page-content cleanup, not page-chrome
   removal.
5. Mark the hidden container with the SAME `content-filter:` `HIDDEN_ATTR` reason prefix
   as a regular card hide, so the existing reveal sweeps (`revealAllNodes`,
   `hideAllConcealed`) pick it up for free — "Show everything" must restore an emptied
   section along with its cards, not leave it hidden.
6. This is a RUNTIME (DOM-state) rule, not an extraction-time one: it belongs in the
   concealment module (`content-conceal.ts`), not in `@movar/page-content` (which stays
   concealment-free per its own boundary), and it runs for every site automatically —
   no per-extractor wiring needed.

**Instances.**

- **Google AI Overview sources list** (`packages/page-content/src/google.ts`,
  `AI_SOURCE_CARD_SELECTOR`) — each citation card is its own `ContentNode`; when every
  card in the "N сайтів" list is in a blocked language, the surrounding `<ul>`/dialog
  wrapper would otherwise survive as an empty, useless shell. Fixed by
  `concealEmptyAncestors` in `content-conceal.ts`.

**Review checklist** (when adding an extractor, or touching the conceal path):

- Does this extractor emit MULTIPLE nodes per logical group (list rows, shelf items)?
  If so, its shared container needs no extra wiring — the empty-container climb handles
  it generically.
- After concealing every item in a group in a test, does the shared container's
  `display`/`HIDDEN_ATTR` state look right — hidden AND revealable?
- Does the emptiness check account for shadow-DOM content (curtains, tooltips), not
  just light-DOM text?

---

## 4. Opaque session token × forcing filter ("context-pinned empty SERP")

> _Tags: site-rules, search-params, redirects, google_

**Signature.** A search rewrite that adds a **hard result filter** (Google's `lr=lang_*`)
returns **zero organic results** — or an order-of-magnitude fewer — for a query that plainly
has plenty, while the same query without the filter is healthy. It masquerades as a
classifier gap ("the engine hasn't tagged enough pages in this language") or a broken filter
syntax; both were confidently diagnosed and both were wrong. Tell-tales: the failing URL (or
the request immediately before it) carried an opaque token minted **before** the rewrite ran;
reloading does not help; the same URL reads healthy again minutes-to-hours later with nothing
changed.

**Blast radius.** Any `enforce`-mode `searchParams` rule whose strategy sets a forcing
filter:

- Google's `lr` (`apps/extension/src/sites/google/index.ts`) — the only forcing filter today.
- Any future engine rule that adopts one. Bing's `setlang` and DuckDuckGo's `kl` bias without
  forcing, so those rules deliberately carry **no** strip lists — nothing exists for a stale
  token to catastrophically intersect with. Adding a forcing param to either changes that
  calculus; re-read this entry first.

**Root cause.** Search engines mint opaque, session-scoped tokens at **entry surfaces**,
before a content script can rewrite anything: the browser omnibox attaches its own
suggestion-session blob, and the engine's homepage/suggest box attaches a family of session
and interaction tokens. The serving stack computes a candidate set under that pre-rewrite
context — carried either **on the URL** (the token survives onto the rewritten URL) or **in
server-side session state** (the poisoned entry request is served before the rewrite's
redirect, and the pin stays hot on the session for a short window). Intersecting the pinned
candidate set with the freshly appended filter yields zero. Pins are **ephemeral** (they
decay in minutes to hours), which makes the class treacherous to test: a clean reading can
**convict but never acquit** a parameter.

**Guard — four layers, each matched to where the pin lives** (all on the Google rule; the
mechanisms are shared and rule-configurable):

0. **DNR pre-request redirect** (prevention; `buildGoogleSearchRedirectRule` /
   `syncGoogleSearchRedirectRule` in `apps/extension/src/lib/dnr.ts`) — a
   `declarativeNetRequest` dynamic rule rewrites the URL **inside the network stack, before
   the request leaves the browser**, so the poisoned entry request that seeds the
   server-side pin is never sent — and the entry double-load disappears with it.
   `queryTransform.addOrReplaceParams` writes the language params; `removeParams` drops the
   strip **and** scrub tiers together (a network redirect costs no page load, so the
   trigger-cost distinction that separates layers 1 and 2 has nothing to price) — but only
   by **exact name**: prefix scrubs don't exist at this layer, so the known `gs_*` members
   are enumerated (`GS_FAMILY_PARAMS`) and a novel one is still caught by layer 2. The
   condition mirrors every layer-1 gate (host predicate via `GOOGLE_REQUEST_DOMAINS`,
   `/search` path prefix, `q` present, `main_frame` only, allowlist/snooze excluded) and the
   transform is **idempotent** — a fixed point after one application — so the browser's
   same-URL-skip turns re-matches into no-ops instead of loops (Firefox documents the skip;
   Chrome is pinned by e2e). Chrome/Firefox only; Safari is compile-time excluded (open
   `queryTransform` bugs), where layers 1–3 carry the class alone. Layer 0 and layer 1 must
   compute **byte-identical** URLs (parity test in `lib/dnr.test.ts`), or the fallback
   re-navigates pages this layer already fixed.
1. **`stripParams`** (rewrite-triggering; `applySearchParams` in
   `apps/extension/src/lib/strategy.ts`) — for tokens **convicted by live testing**. Mere
   presence forces a rewrite, so a stuck URL is cleaned even when the language params already
   match. That trigger costs a navigation wherever the token appears — never put a param here
   that rides SERP-internal URLs (pagination/refinements), or every one of them double-loads.
2. **`scrubParams`/`scrubPrefixes`** (non-navigating hygiene, same applier) — dropped only
   when a navigation is already happening, never causing one. Safe for whole namespaces and
   suspected-but-unconvicted tokens. Entry URLs never carry the filter param, so they always
   rewrite — scrubs reliably cover exactly the URLs where pre-rewrite tokens are born, free.
3. **`emptyResultsRetry`** (`apps/extension/src/lib/empty-results-retry.ts`) — for the
   session-carried residual that URL surgery cannot reach: a settled page carrying the filter
   param with a rendered-but-empty results area is retried **exactly once** with the filter
   dropped (interface param stays). The retry itself is the test — a pinned query recovers, a
   legitimately-empty one stays empty and is never retried again (per-tab loop-guard marker).

Rules of the road: **never** strip or scrub user-facing state (`pws`, `tbs`, `udm`, `tbm`,
`start`, `oq`, `safe`, …) — that failure mode is _silent_, unlike this class's loud one; the
strategy must stay **stateless** (each rewrite derives from the current URL only — pinned by
the cross-call tests in `strategy.searchParams.test.ts` and
`google-rule.integration.test.ts`); and vet every new suspect with the live protocol in
[`google-search-url-params.md`](./google-search-url-params.md) (fresh same-session values,
extension off, baseline count alongside every batch).

**Instances.**

- **`sei`** — session-event token; carried prior-session locale bias over a freshly set
  `hl`/`lr`. First convicted instance; original `stripParams` entry.
- **`gs_lcrp`** — omnibox-session blob; isolated live by removing the single param (0 → ~1M
  results, everything else unchanged). Along the way, two wrong theories — a classifier gap
  and broken `lr` pipe-join syntax — were each disproven only by one-variable live tests.
- **Server-side session pin** — zero results on a fully cleaned URL (post-strip, `hl`/`lr`
  correct) that read ~1M in the same browser minutes later; every parameter on it acquitted
  individually. The pin rode the session, seeded by the entry request served before the
  rewrite could redirect. Recovered by `emptyResultsRetry`; the entry-request seeding vector
  itself is now closed network-side by layer 0 (proof:
  `apps/e2e/src/offline/google-search-dnr.spec.ts` — a raw omnibox navigation produces
  exactly one, already-rewritten request; the poisoned URL never leaves the browser). The
  retry stays: pins can be seeded by vectors layer 0 never sees (another device on the same
  account, pre-install browsing, non-entry surfaces, platforms without the rule).

**Review checklist** (when touching a `searchParams` rule or triaging a "no results" report):

- Does the rule force-filter results? If not (Bing/DDG today), strip lists are probably
  unnecessary — and this whole class is structurally absent.
- New strip candidate: convicted by a **live, fresh-value, one-variable** test, or merely
  suspected? Convicted → `stripParams`; same class/namespace but unproven → scrub tier;
  user-facing → keep, always.
- Does the candidate appear on SERP-internal URLs? Then `stripParams` would double-load every
  pagination/refinement — scrub tier or nothing.
- Triaging a zero-result report: capture the **full URL**, check whether the _exact_ URL
  still reproduces after a few minutes (URL-carried vs session-carried pin), and use
  param-position forensics — params the extension appended sit at the **end** of the query
  string, params the engine emitted sit mid-URL, so the URL itself tells you whether the
  rewrite fired.
- Anything memorized across queries? The strategy and retry state must key on exact full
  URLs (per-tab, TTL'd) so a changed query can never inherit a previous one's suppression.
- New strip/scrub entry: did its **exact name** also reach the DNR layer's `removeParams`?
  (Derived from `stripParams`/`scrubParams` automatically — but a token matched only by a
  `scrubPrefixes` prefix needs adding to `GS_FAMILY_PARAMS` by name.)
- Touching either rewrite layer: do layer 0 and layer 1 still compute the SAME URL for the
  same input, and is the DNR transform still idempotent (applying it to its own output must
  change nothing — that property is the loop safety)? Both are pinned in `lib/dnr.test.ts`;
  keep those tests honest.

## 5. Enforce rewrite fired on a pre-commit URL ("aborted SPA click")

> _Tags: site-rules, search-params, redirects, spa, youtube, wxt_

**Signature.** On an `enforce`-mode SPA search surface, **clicking a result flashes the page
and lands you right back where you were** instead of opening the result. On YouTube: every
video click on `/results?search_query=…` blinks and the video never opens. It looks like the
site's own router is broken, or like concealment is eating the click — both wrong. Tell-tale:
the surface is a search page carrying an `enforce` rule (`youtube.com`), the result is a
**same-document** navigation to another path on the same host (`/results` → `/watch`), and the
tab ends up back on the search URL (often with the forcing params freshly re-added).

**Blast radius.** Any `enforce`-mode `searchParams` rule on a host whose in-app navigation is
**same-document** (SPA) — today only **YouTube** (`sites/youtube/index.ts`, path-gated to
`/results`). Google/Bing/DDG result clicks are **cross-document** navigations to other origins,
so they unload this page and never hit this window. A future SPA search rule inherits the bug
unless this deferral holds.

**Root cause.** WXT's location watcher (`wxt/dist/utils/internal/location-watcher.mjs`) uses
the **Navigation API** where available — every modern Chromium, and YouTube's router navigates
through it — dispatching `wxt:locationchange` from the `navigate` event, which fires **before
the same-document navigation commits**. At that instant `location.href` still reads the URL
you're **leaving** (`/results`), while the event's `newUrl` is the destination (`/watch`).
`handleLocationChange` (`lib/content-runtime.ts`) then, on a path change, cleared the loop
guard and re-ran `applyOnce` — which reads the live `location.href` (still `/results`), matches
the `enforce` `searchParams` gate, re-adds `&hl=uk&gl=UA`, and `location.replace`s. That
brand-new full navigation **clobbers the in-flight same-document push**, so the click is
aborted and the search page reloads. (The docstring that claimed WXT "patches
`history.pushState`/`replaceState` and listens to `popstate`" was stale — that's only the
polling fallback path, which fires _post_-commit and never triggered this.)

**Guard.** `handleLocationChange` **defers the reset + re-apply until the navigation actually
commits** — i.e. until `location.href` catches up to `newUrl`. The pre-commit tell is
"`location.href !== newUrl.href`" — measured against the **destination**, never against the
event's `oldUrl`: WXT's watcher advances its `lastUrl` on every dispatched `navigate` event,
**including navigations that are later canceled and never commit**, so after a canceled nav the
next event's `oldUrl` names a page that was never visited, and an `oldUrl`-keyed tell falls
through to the synchronous branch — right back inside the click's dispatch (the drift hole,
closed 2026-08). While pre-commit, the handler captures `priorHref` (the page we are REALLY on)
and schedules a one-macrotask check: `location.href` updates synchronously once the
navigate-event dispatch unwinds, so by the next macrotask it reflects the destination, and
`applyOnce` then evaluates the page we're actually **on** (`/watch`, where the
`/results`-gated rule is a no-op), with `priorHref` — not the possibly-drifted `oldUrl` —
driving the reset comparisons. If `location.href` never left `priorHref` (a canceled/blocked
nav, or a cross-document nav already unloading this page), the deferred check is a no-op —
nothing changed here. A history/`popstate`/polling change already arrives post-commit
(`location === newUrl`) and runs synchronously, exactly as before. Pinned by three tests in
`content.spa-navigation.test.ts` ("defers the reset + re-apply until a pre-commit SPA navigation lands",
"skips the re-apply when a pre-commit navigation never lands", "defers when the watcher oldUrl
drifted after a canceled nav").

**Second instance — the drift hole in the synchronous branch (2026-12-02).** The deferral
above fixed the pre-commit branch, but the post-commit branch still took `oldUrl` from the
event. The drift has a second source beyond a canceled click: **Movar's own cross-document
`location.replace`** fires a `navigate` event too, WXT adopts its destination as `lastUrl`,
and that navigation never commits in this document. On testerscommunity.com (Next.js) the
ladder armed the loop guard on `/ru` and replaced to `/`; hydration's same-URL
`history.replaceState('/ru')` then arrived as `/ → /ru`, read as a pathname change, and
`clearAttempt()` wiped the guard the replace had just armed. The server 307'd `/` back to
`/ru`, the guard was empty, and the redirect **looped forever** (~2 reloads a second). Fix:
the runtime tracks `committedHref` — the page URL when the listener installs, then every URL
`applyRouteChange` ran for — and uses it instead of `oldUrl` everywhere: a dispatch whose
`newUrl` equals it is no change at all, and the reset comparisons run against it. **Never
read the watcher's `oldUrl` as "where we were".** Pinned by "a same-URL replaceState after our
own cross-document replace keeps the loop guard" (`content.spa-navigation.test.ts`).

**Companion guard — enforce-mode loop-guard retention.** `applyRouteChange` used to clear the
URL loop guard on every pathname change. On an enforce host that guaranteed the **return** trip
re-fired the rewrite: `/results` (marked) → click `/watch` (guard cleared) → back to `/results`
(guard empty → rewrite → `location.replace` → **full-reload blink on every results↔watch round
trip**). The route-change clear now skips enforce-mode hosts (`getRuleForHost(host)?.enforce !==
true`), mirroring the OK-page clear exception `applyOnceInner` has always carved out — the
bare-URL memory is precisely what keeps YouTube's `bare → params → bare` dance settled. Pinned
by "keeps the loop guard across pathname changes on an enforce-mode host".

**Rules of the road.** Anything in `handleLocationChange`'s path-change branch (the guard/
override/`enforceCheckedOnce` resets) and `applyOnce` itself must read the **committed** URL,
never the event's `newUrl` while the DOM still shows the old page — the URL and the DOM have to
agree, and they only do post-commit. Don't "optimize" by acting on `newUrl` directly: detection
would read the old page's DOM under the new page's URL.

**The general rule:** a navigation-triggering side effect (`location.replace`/`reload`, or a
guard reset that unblocks one) is only safe once it reads the URL it's acting on **from a
committed location**. Two safe shapes exist and a third is the trap:

- _Event-driven_ (`wxt:locationchange`) — MUST defer past commit, as above, because the
  Navigation-API event is pre-commit. This is the trap this entry exists for.
- _Timer-driven_ (`empty-results-retry.ts`, fired on a `setTimeout` after `load`) — safe by
  construction: a macrotask callback can never land inside a click's sub-millisecond pre-commit
  window, so by the time it runs `location.href` is committed, and its `isSuperseded`
  URL-equality check bails if a navigation moved us. **Do not convert it to fire from a
  navigation event** without adding the pre-commit deferral — that would reintroduce the class.
- _Mutation-driven_ (`applyOnce` via the debounced `MutationObserver`) — safe: SPA route DOM
  swaps land post-commit, and the 150 ms debounce is well past the synchronous commit.

---

## 6. A signal that fired on every candidate picked the first one ("DOM-order tiebreak")

> _Tags: lang-pickers, page-language, detection, redirects, corpus_

**Signature.** Movar reads a page as the **wrong language on a site whose markup is not
broken** — `<html lang="uk">`, Ukrainian title, Ukrainian body, and the popup still says
Russian. The tell is that the verdict is _stable and identical on every page of the site_,
including the genuinely Russian ones (where it looks correct, so nobody notices), and that it
flips if you reorder the language switcher's entries. Downstream, the wrong verdict marks the
page "blocked", the switch ladder engages, and the user's URL is replaced: **links that carry a
query string stop working** — a search loses its results, a product link loses its `?tab=` /
`?sort=` / `?series=`. Users report the navigation damage, not the detection bug, and usually
as "some links don't open" — _some_, because only query-carrying URLs differ from the
canonical alternate the ladder navigates to.

**Blast radius.** Every pass in `activeLanguageFromPicker`
(`packages/lang-pickers/src/active.ts`) — the aria pass, the `<option selected>` pass, the
"inactive switcher by construction" pass, and the active-class pass. More broadly: **any
predicate applied over a list of candidates where the code returns the first match and the
predicate is not guaranteed to match at most one.** `pickRedirectTarget`
(`lang-pickers/src/redirect.ts`) and `classifyLanguageElement`'s signal ladder
(`lang-pickers/src/classify.ts`) have the same shape and must be read with the same suspicion.

**Root cause.** The picker passes were written as "find the entry that carries signal X" and
implemented as `for (const link of links) if (X(link)) return link.language`. That is only
sound when X is a **discriminating** signal — one the page author puts on exactly one entry.
Several are not:

- _"This entry cannot switch anywhere, so it must be the one we're on"_ is an **inference about
  the absence of a capability**, and a JS-driven switcher gives every entry that same absence.
  hotline.ua renders both entries as bare, href-less `<div class="lang__link">` (Vue owns the
  click), so the inference fired on both and DOM order — `рус` first — decided.
- A class token like `active` is discriminating; an **inverted** convention is not visible to
  it at all. hotline marks the CURRENT language `lang__link--disabled` ("you cannot switch to
  the language you are already in"), which no `active|current|selected` pattern matches.
- `<option>` elements are all non-interactive, so the by-construction inference fires on the
  whole list.

When a non-discriminating signal fires on N entries, returning the first is not a heuristic —
it is **reading DOM order and calling it evidence**. It is silent by construction: the picker
"detected" fine, every classification assertion passed, and roughly half the sites in the wild
happen to list the blocked language first, so the wrong answer is right often enough to look
like it works.

**Guard.** _Every pass must single one candidate out or abstain._ Funnel each pass through a
helper that collects the matching **languages** into a set and returns a value only when the
set has exactly one member (`soleLanguage` in `active.ts`); on ambiguity return null so the
next signal gets its turn, and if none discriminates let the whole function abstain. Detection
then falls through to `<html lang>`, which is what an author actually declared. This mirrors
`buildPickerModel`'s existing `votes.size === 1` rule one level up, where two pickers
disagreeing already abstains — the same discipline simply had not been applied _inside_ a
picker. When you add a new pass, state in its docstring why the signal can only appear on one
entry; if you cannot, it is a non-discriminating signal and the set rule is load-bearing.

Beware the sibling trap when adding a pass: read the **attribute**, not the DOM property, for
anything the browser fills in. `<option selected>` is a genuine author statement, but
`option.selected` is true for the first option even when nobody marked one — the property
would smuggle the DOM-order guess back in through the pass meant to remove it.

**Companion guard — an inference must not authorize a destructive navigation.** Detection
accuracy is not a safety property; treat "the detector is wrong" as a permanent possibility and
cap what a wrong verdict can cost. In `attemptLanguageSwitch`
(`apps/extension/src/lib/language-switch.ts`), the generic (no-rule) ladder stands down when
the page's own explicit declaration already names the target: `<html lang>` is tier 2 of the
detection chain, so the only tier that can outrank it and still produce a _blocked_ `pageLang`
is tier 1, the picker — which makes the check exactly a picker-versus-declaration contradiction
guard. Refusing costs a switch that had nothing to gain (we are already at the best language on
offer); taking it costs the user their URL, because the generic redirects `location.replace` to
a **canonical, query-less** hreflang alternate. Keep it below the enforce and rule branches:
enforce rules (Google's `hl`/`gl`) legitimately fire on a page already declaring the target,
and hand-written rules exist precisely for hosts whose declaration lies (spizhenko.clinic
serves `<html lang="ru">` on every locale and its Ukrainian pages must stay rescuable).

**Instances.**

- **yato.com.ua** (2026-07-20) — OpenCart. Each option is an `<li>` wrapping a dead-href
  (`href="#"`) anchor; the active language lived only in the dropdown-toggle button's text. The
  by-construction pass fired on the first `<li>` (Русский), so the Ukrainian page read as
  Russian, the ladder followed the "Українська" switcher anchor, and with `<base href>` plus
  `href="#"` that resolved to the homepage — **throwing away the user's `/search/?search=…`
  results**. Patched at the time with `resolveSwitcher` (judge a wrapper by the lone
  interactive switcher inside it) — a shape-specific special case _inside_ the first-match-wins
  loop, which is why the class came back. See `yato-regression.test.ts`.
- **hotline.ua** (2026-08-22) — Vue price-comparison site. Both entries bare href-less
  `<div>`s, current language marked by the inverted `lang__link--disabled`. Every page on the
  site read as Russian; `?tab=` and `?sort=` were stripped off product links while
  `?series=true` survived, which is the "only _some_ links break" report. See
  `packages/page-content/fixtures/pickers/hotline-bare-div-picker`.
- **`<select>` pickers (near-miss, same day).** Applying the set rule made `select-cs-cart`
  abstain, because every `<option>` is non-interactive — revealing that `<option selected>`,
  the canonical marker of a `<select>` switcher, was never read at all. Previously the right
  answer came out only because the selected option happened to be listed first. Fixed by adding
  the `<option selected>` pass rather than by weakening the set rule.

**Review checklist.**

- Does this pass return the first match of a predicate? Can the predicate match two entries on
  a real site? If yes, it needs the set rule, not a tiebreak.
- Is the signal an author's positive statement ("this one is current") or our inference from an
  absence ("this one can't switch")? Inferences from absence are almost never discriminating.
- Could the site use the **inverted** convention — marking the current entry disabled/inert
  rather than marking it active?
- Reading a DOM property the browser populates by default (`option.selected`, `input.checked`)?
  Use the attribute.
- Does a wrong verdict here reach `location.replace` / `location.reload`? If so, what caps the
  damage when the verdict _is_ wrong — and does that cap survive the detector being broken?
- Would the change strip a query or hash off a URL the user is looking at?
- New picker fixture: does its manifest pin `activeLanguage`, `detectedLanguage`, and
  `expectNavigation` (`packages/page-content/fixtures/README.md`)? Classification alone would
  have passed green for both instances above.

---

## 7. One script's letters decide a question about another ("cross-script evidence")

> _Tags: lang-detect, content-filter, classifier, mixed-script_

**Signature.** A card whose text mixes Cyrillic and Latin gets the wrong verdict, and which
way it goes depends on the _proportion_ of the two scripts, not on what the Cyrillic says.
Two faces:

- **Under-hide:** a Russian title with a long Latin product name is kept as `en`
  («Самые дешевые в Украине | Victron Multiplus II 48V 6k5va»). The verdict carries
  `discriminating: false`, and the Cyrillic part alone classifies `ru`.
- **Over-hide:** an English title containing a short Ukrainian name is hidden as `ru`
  at rung 3 («Interview with Володимир Зеленський on CNN»). The name alone is too short to
  reach franc at all.

**Blast radius.** Everything that classifies snippet text: `classifyBySnippet` and its
callers (the extension worker, Movar Audit's `detect()`, the diagnostics panel, the Safari
host app's Detector tab), the declared-language fusion (`buildDeclaredClassifier`), and the
off-path franc callers (`francOracle`, `francResidualVerdict`). Also any code that _explains_
a verdict by re-deriving its scope with `scopeCandidates`.

**Root cause.** Two ways letters of the wrong script count as evidence:

1. **Scoping by letter count.** The classifier keeps only candidates in the text's dominant
   script. When that script holds a single candidate (Latin = `{en}` for a default user), the
   candidate can't lose, so its "win" only says Latin had more letters. Nothing downstream
   read the `discriminating: false` flag that says so.
2. **franc's floor measured on the whole string.** `RUNG3_MIN_LENGTH` (24) is a guard
   against trigram noise on short text. Measured on the mixed string, the Latin words lift a
   20-character Cyrillic name over it, and franc, restricted to `{uk, ru}`, misreads it.

**Guard.** Judge each script on its own evidence. This is langtell's `isolateScripts`,
applied once in `@movar/lang-detect` as `MOVAR_CLASSIFY_OPTIONS`:

- When the dominant script holds one candidate, and another script holds ≥2 candidates and
  ≥ `MINORITY_MIN_LETTERS` (8) letters outside quotations, classify that span alone with
  rungs 1–2. An abstention keeps the old verdict.
- The rung-3 resolver gets only the scope's own script (`textInScope`), and its floor is
  measured on that span. Single-script text is passed through untouched.
- Never call langtell's classifier directly from movar code: import `classifyBySnippet`
  from `@movar/lang-detect`, which carries the options. When explaining a verdict, describe
  the scope that decided it (scope the winner's alphabet), not the dominant script's.

**Instances.**

- Reported 2026-10-22 on Google: the Victron title above was kept for a Ukrainian user.
- Found while designing the fix: the Zelensky title above was hidden in production.
- Movar Audit's `detect()` (`packages/audit-engine/src/detect.ts`) re-derived the dominant
  scope to explain a verdict, so it would have reported `ru` winning while "not in scope".

**Review checklist.**

- Does this code count letters or characters across the whole string to decide something
  about one script?
- Does a length floor or ratio include text that can't vote for the candidates in question?
- Does a verdict from a one-candidate scope reach anything that treats it as evidence?
- Is a new classifier call site going through `@movar/lang-detect` rather than `langtell`?

## 8. A navigating side effect ran on a surface its rule was never vetted for ("scope leak")

> _Tags: site-rules, search-params, redirects, dnr, google, empty-results-retry, host-match_

**Signature.** A page Movar has a rule for, but which is **not** the page the rule was built
for, **blinks or reloads on its own**, and afterwards loses state or shows a blank or reset
view. A manual refresh then looks fine. Typical victims are a sibling surface on the same
host or path: an AI chat mode, a vertical tab (images, news, shopping), or a sibling product
on a subdomain (`news.`, `support.`). Signs that point here: the page shares the vetted
page's **path or host** but differs in a mode param (`udm=50`) or a subdomain, and the
reload happens **after load** (a timer) or on **every request** (the network layer), not
when you click something.

**Blast radius.** Any code that can navigate (`location.replace`/`reload`, a DNR redirect, a
synthetic click that navigates) and decides **where** it applies separately from the rule's
own scope:

- The `searchParams` rewrite's gates: `onlyOnPath`, `onlyWhenParam`, `onlyWhenParamValueIn`
  (`passesSearchParamsGates`, `lib/strategy.ts`).
- Rule-level companions that act on the same rule: `emptyResultsRetry`
  (`lib/empty-results-retry.ts`, called from `applyOnceInner` in `lib/content-runtime.ts`),
  and any future retry, fixup or cleanup hook on `SiteRule`.
- The DNR pre-request redirect (`buildGoogleSearchRedirectRule`, `lib/dnr.ts`). It is a
  **second copy** of the scope written in RE2, and RE2 can't express everything (no
  lookaround, so the `udm` allowlist isn't mirrored there).
- The rule's host scope (`SiteRule.match` / `matchHost`). Note that DNR `requestDomains`
  also matches **every subdomain** of the domains it lists.

**Root cause.** Each of these layers holds its own copy of "where does this apply", and the
copies drift. Two shapes:

1. **A narrowed rewrite, an unnarrowed companion.** The rewrite was scoped to plain results
   (`udm` absent, `14` or `web`), but the empty-results retry still ran on every page of the
   rule's host. The retry keys on "the filter param is present + a results container with
   zero cards". AI Mode gets that param from the network layer (the DNR rule can't mirror
   the `udm` allowlist), and its page has `#search` with no `#rso [data-hveid]` cards by
   design. So the retry reloaded the chat right before the answer streamed in.
2. **A path gate taken as a host gate.** "It's path/param-gated, so a broad host match is
   harmless" is false whenever a sibling product on the same registrable domain uses the
   **same path**. `news.google.com` serves `/search?q=`; Movar rewrote it to `hl=uk`, and
   when the URL names another edition (`ceid=US:en`) Google News 302s `hl` straight back, so
   Movar and the server fight over the URL.

The heuristics are not wrong where they were built. They are wrong on surfaces they were
never tested on, and nothing stopped them from running there.

**Guard.** One source of scope, reused by every layer:

1. **Companions ask the rule's own gates.** Gate any rule-level side effect on
   `isInSearchParamsScope(rule.strategy, url)` (`lib/strategy.ts`). It reuses
   `passesSearchParamsGates` and looks through `compound` strategies. Don't write a second
   copy of the path/param/mode check next to the side effect.
2. **Allowlist the vetted surface, don't blocklist the broken one.** Use
   `onlyWhenParamValueIn` (absent, or one of the listed values), not "skip `udm=50`". A
   vertical Google ships tomorrow is then out of scope by default.
3. **Host scope = the hosts actually tested.** Use a narrow predicate (`isGoogleSerpHost`:
   `google.<tld>` / `www.google.<tld>`), not "every subdomain of the brand". For DNR,
   `requestDomains` alone reaches all subdomains, so anchor the host in `regexFilter` as
   well (`^https?://(?:www\.)?google\.[^/?]+…`).
4. **When a layer can't mirror the scope** (RE2 limits), write the gap down beside the code
   _and_ make sure nothing downstream reads that layer's output as a signal. AI Mode carries
   `lr` because of the DNR gap, so every content-script mechanism keyed on `lr` must be
   gated by the content-script scope.
5. **Regression test on the sibling surface's real shape.** Copy the sibling page's DOM and
   URL as found live (`#search` present, zero cards, `udm=50` **with** `lr`), not just a
   plain-results fixture, and assert that no `location.replace` happens after the settle
   timer. For a host or DNR scope change, add the sibling host to the registry and coverage
   "no rule" lists and to the DNR `regexFilter` "does not match" list.

**How to find more instances quickly.**

- From the vetted page, list every tab and mode link (on Google: `a[href*="/search?"]`,
  grouped by `udm`/`tbm`) and each sibling subdomain that shares the path. Load each one
  **with the params Movar would add** and check (a) whether the server redirects them back
  (`performance.getEntriesByType('navigation')[0].redirectCount`), and (b) whether any
  companion heuristic's DOM condition holds there (e.g. `#search` present, zero
  `#rso [data-hveid]`).
- `rg -n "emptyResultsRetry|location\.(replace|reload)|redirect:" apps/extension/src`, then
  for each hit ask: which scope check does it run, and is it the rule's own?
- Headless Playwright gets Google's captcha (`/sorry`). Use a normal Chrome user-agent and
  the `build:e2e` variant (it holds host permissions), or probe in a real browser.

**Instances.**

- **Google AI Mode reload (2026-10-24).** In AI Mode (`/search?…&udm=50`) the page blinked
  right after "thinking" and the answer stayed blank until a manual refresh. Cause: the
  empty-results retry wasn't gated by the rewrite's `udm` allowlist, as described in Root
  cause shape 1. Fixed by gating the retry in `applyOnceInner` on `isInSearchParamsScope`.
  Test: `content.runtime-messaging.test.ts`, "never retries on Google AI Mode, even with lr present and no
  organic cards".
- **Google News `hl` fight (2026-10-24).** `googleRule` matched `isGoogleHost` (every
  subdomain) and the DNR rule matched all subdomains through `requestDomains`, so
  `news.google.com/search?q=…&ceid=US:en` was rewritten to `hl=uk` and Google 302'd it
  back. This was the "path-gated, so harmless" assumption from issue #372. Fixed by switching
  `matchHost` to `isGoogleSerpHost` and anchoring the DNR `regexFilter` host. Tests: in
  `registry.test.ts`, `coverage.test.ts` and `dnr.test.ts`.
- **Earlier sibling (pitfall-adjacent):** AI Mode's per-turn `replaceState` re-added `sei`
  and forced a reload on every chat turn, until `onlyWhenParamValueIn` scoped the rewrite
  itself (docs/google-search-url-params.md, "AI Mode chat").

**Review checklist.**

- Does this new side effect navigate? Which scope check does it run, and is it the rule's
  own (`isInSearchParamsScope`) rather than a second copy?
- Is the scope an allowlist of tested surfaces, or a blocklist of the ones that broke?
- Does the host predicate cover only hosts someone tested, including subdomains that share
  the path? For DNR, is the host anchored in `regexFilter` and not left to `requestDomains`?
- If one layer can't express the scope, is the gap written down, and does anything
  downstream treat that layer's additions (e.g. `lr`) as evidence?
- Is there a test on the sibling surface's real DOM/URL shape asserting that no navigation
  happens?

---

## 9. Two writers force the same param to different values ("redirect ping-pong")

> _Tags: dnr, redirects, search-params, google, extension-conflicts_

**Signature.** A search (or any page Movar rewrites) fails outright with Chrome's
**ERR_TOO_MANY_REDIRECTS** ("redirected you too many times"). Snoozing Movar on the site fixes
it at once, and the page works with Movar alone in a clean profile. The URL on the error page
carries a value for one of Movar's params that **Movar never writes** (Google
`lr=(-lang_ru)` instead of `lang_uk|lang_en`). The server log or a network capture shows
**zero** requests: the loop never leaves the browser.

**Blast radius.** Any network-layer rewrite Movar installs that **sets** a value rather than
just adding a missing one: today only the Google `/search` DNR redirect
(`buildGoogleSearchRedirectRule`, `lib/dnr.ts`). Content-script navigations
(`location.replace` from a `searchParams`/`query` strategy) can ping-pong too, but the
URL-keyed loop guard (`lib/loop-guard.ts`) bounds them to one wasted reload instead of a hard
failure.

**Root cause.** Another writer forces the same parameter to a different value: another
extension's DNR redirect, or a proxy. (A Chrome custom search-engine template only sets the
value once on the first request, so it does not loop by itself.) Chrome applies one
extension's redirect per request and then evaluates the **redirected** request again,
against every extension. Writer A rewrites `lr=X → Y`, writer B rewrites `Y → X`, and so
on. Movar's same-URL skip ("the transform is a fixed point, so a redirect to the identical URL
is skipped") only stops Movar looping on its own output. It cannot see a second writer.

**Guard.**

1. **Defer to a value that already does Movar's job.** Declare it on the strategy
   (`deferWhenParamIncludes: { name: 'lr', value: '-lang_ru' }`). The content-script gate
   (`passesSearchParamsGates`) skips the rewrite, and the DNR layer derives a
   higher-priority `allow` rule from the same declaration (`buildGoogleSearchDeferRule`). An
   `allow` rule only affects its own extension's rules, so it can stand Movar's redirect down
   without touching the other writer's.
2. **Keep the two layers in step.** Any URL where the content script stands down must also
   stand the DNR rule down, or the network layer keeps fighting. Pin this with a parity test
   that runs the same URLs through `applyStrategy` and the allow rule's regex.
3. **Never defer to a value that defeats the purpose.** A positive `lr=lang_ru` is exactly
   what Movar overrides. Defer only to values that already exclude the blocked language.
4. **Reproduce with a two-extension probe.** Load the `build:e2e` Movar build plus a stub
   MV3 extension whose static DNR rule forces the foreign value, and route `google.com` to a
   stub page. Before the fix `page.goto` throws `ERR_TOO_MANY_REDIRECTS` with zero routed
   requests; after the fix exactly one request arrives, carrying the foreign value.

**Instances.**

- **Google `lr=(-lang_ru)` (2026-11-12).** A user's Google searches failed with
  ERR_TOO_MANY_REDIRECTS on `…/search?q=…&hl=uk&lr=(-lang_ru)` and worked again after
  snoozing Movar on the site. Movar alone handled that exact URL fine, and adding a stub
  extension that forces `lr=(-lang_ru)` reproduced the loop. Fixed by
  `googleSearchStrategy.deferWhenParamIncludes` plus DNR rule 3. Tests: in `dnr.test.ts`
  (`buildGoogleSearchDeferRule`, including the layer-parity case) and in
  `strategy.searchParams.test.ts` (`deferWhenParamIncludes`).

**Review checklist.**

- Does this rule **set** a param (or header or cookie) that the user's own setup, or another
  extension, might also set? What happens when the two values disagree?
- Is there a value that already satisfies Movar's goal, and does the rule defer to it in
  **every** layer (content script and DNR)?
- Could the redirect target be re-matched by somebody else's rule? The same-URL skip only
  protects against our own rule.

---

## 10. Two writers interleave a read-then-write on extension storage ("lost first-run write")

> _Tags: storage, settings, safari, app-group, background, concurrency, dnr_

**Signature.** A setting or log entry the user definitely made is gone, but only sometimes:
the same steps work on one run and not the next. Typical shapes: on Safari, a choice made in
the host app before Safari's first launch (content hiding on) is back to the default once
the extension starts, and the host app now shows the default too; or two quick
`movar:logCorrections` messages leave one batch out of the log. Tests that run each writer
alone are green.

**Blast radius.** Every place that reads extension storage, decides, then writes the key it
read, while another async task in the same or another context can write that key in between:

- the background worker: first-run init (`ensureSettingsInitialised`: "empty → write
  defaults"), the Safari App Group reconcile (`reconcileNativeSettings`: adopt a newer
  host-app blob) and the push-back (`pushSettingsToNative`), all of which start from
  separate `void` chains (wake IIFE, `onInstalled`, `onStartup`, `onSettingsChange`);
- the correction log (`appendCorrectionEventsSerialized`, `lib/events.ts`);
- page contexts that change settings: the popup, the options page and the content script's
  "Hide all" (`persistConcealHide`). Each used to write a whole `MovarSettings` blob from an
  earlier read;
- the per-site snooze map (`lib/pause.ts`): the popup's snooze and resume against the worker's
  expiry sweep;
- the DNR dynamic rules (`resync()` in `entrypoints/background.ts`): each rule sync reads
  `getDynamicRules`, compares, then writes the rule id it read. Every wake trigger (wake
  IIFE, `onInstalled`, `onStartup`, a stand-down change, alarms) starts one, and the Google
  redirect suspension writes the same rules.

**Root cause.** `browser.storage` has no compare-and-set or transaction: a `get` and the
`set` that depends on it are two separate async steps. Anything that awaits between them —
another storage call, a native message, a DNR update — gives a concurrent writer a window.
The worst case is when a guard is recorded alongside the first write: the Safari adoption
records the App Group `rev` as seen, so when first-run init then writes the defaults over
the adopted blob, nothing ever re-adopts it, and the defaults write fires
`onSettingsChange` → push, which overwrites the host app's copy at a higher rev.

**Guard.**

1. **One writer per key per context, through one promise chain.** Route every
   read-then-write of a key in the background worker through a module-level queue
   (`createSerialQueue`, `lib/serial-queue.ts`): it chains each task onto `tail`, and the
   `catch` on the tail keeps one failure from wedging later tasks while callers still see the
   rejection. Today: `lib/settings-bootstrap.ts` (settings + App Group), `lib/pause.ts` (the
   snooze map) and `lib/events.ts` (correction log, its own copy of the chain).
2. **Prefer the user's choice over the defaults by ORDER, not by luck.** First-run init
   adopts any host-app blob before it fills gaps with defaults, so on that path no defaults
   write exists to be pushed over the App Group.
3. **Across contexts, move the write to the background.** A page context cannot join the
   worker's queue; send a message and let the worker do the read-then-write (what
   `logCorrections`, `updateSettings` and `setSnooze` do). Writing a whole blob from a
   snapshot read minutes ago is the widest form of this window: send only the changed field,
   and for a list the entries added and removed. If the write must survive a silent worker,
   the page may fall back to a direct read-merge-write, but the worker can still land the
   same request later: make it safe to apply twice, and replay the page's later changes on
   top so an old one can't undo them (`createSettingsWriter`, `lib/settings.ts`).
4. **Test the interleaving, not each writer.** Hold the first writer's read (a spy on
   `fakeBrowser.storage.*.get` that parks an empty read until the competing write lands,
   with a short timeout fallback), start both writers, and assert the competing write
   survives. Add a unit test that a second queued task does not start (no storage write,
   no native message) while the first is gated.

**Instances.**

- **Correction log (#310).** Two `movar:logCorrections` messages each read the log, appended
  and wrote it back; the later write dropped the earlier batch. Fixed by the background's
  serialised writer (`appendCorrectionEventsSerialized`).
- **Safari first run (2026-11-15).** The host app held `contentModification: true` at rev 1;
  the extension's wake reconcile and `onInstalled` init ran concurrently. Init either read
  an empty `storage.sync` before the adoption and wrote the defaults after it, or wrote the
  defaults first and their push reached the App Group before the reconcile read it. Either
  way the setting was lost in both places. Fixed by `lib/settings-bootstrap.ts`
  (`initialiseSettings`, `syncFromNative`, `syncToNative` on one queue, adoption before
  defaults). Tests: the "Safari first run" suite in
  `entrypoints/__tests__/background.lifecycle.test.ts` and `lib/settings-bootstrap.test.ts`.
- **Popup and options (#629).** Both wrote a whole blob from the snapshot they read on mount
  and never refreshed it, so a host-app edit or a synced change that landed while the page was
  open was reverted by the next toggle, and a toggle made before the first read reset
  everything. Fixed by `movar:updateSettings`: pages send one change, the worker merges it on
  the settings queue (on Safari after adopting a waiting host-app edit), and `useSettings`
  keeps the page current. The snooze map got the same treatment (`movar:setSnooze`). Tests:
  `popup/use-popup-controller.test.ts`, `options/App.test.tsx`, `lib/settings-bootstrap.test.ts`,
  `lib/pause.test.ts`.
- **Safari DNR rule writes (2026-12-02).** Safari's extension error list showed
  `updateDynamicRules()` failing with "Rule 1 does not have a unique ID": one worker wake
  started several `resync()` runs, which overlapped while reading and replacing rule 1.
  Fixed by putting `resync()` and the Google redirect suspension on one `createSerialQueue`
  (guard 1). Safari may also reject `removeRuleIds` + `addRules` for one id in a single call,
  which the API documents as a replace, so `syncAcceptLanguageRule` falls back to a remove
  call then an add call. Tests: "never runs two rule syncs at once" and "suspends the
  redirect after a resync already in flight" in `background.lifecycle.test.ts`, and the
  two-step replace in `lib/dnr.test.ts`.

**Review checklist.**

- Does this code `get` a storage key and then `set` the same key? What else can write that
  key between the two awaits, in this context and in others?
- Does it record a guard (a seen rev, a flag) that makes a lost write permanent?
- Is the write a whole blob built from a snapshot? How old can that snapshot be?
- In the worker, does the task go through the existing queue for that key?

---

## 11. A navigation waited on a best-effort stats write ("stalled switch")

> _Tags: redirects, language-switch, language-gate, background, messaging_

**Signature.** Movar visibly decides to switch (the loop guard in `sessionStorage` already
lists the target URL) but the page just sits in the blocked language. It happens sometimes,
more often on a busy machine or right after the browser has been idle. The switch fires a few
seconds later, or never if the user moves on.

**Blast radius.** Every path that logs a correction and then navigates or clicks — all of them
`await deps.record(...)` first: `tryStrategySwitch`, `tryBlockedLocaleParam`,
`tryAnchorRedirect`, `tryButtonRedirect` (`lib/language-switch.ts`), `trySatisfyLanguageGate`
(`lib/language-gate.ts`), and the empty-results retry (`lib/empty-results-retry.ts`). Their
`record` is content-runtime's, which ends in `logCorrections` (`lib/events.ts`).

**Root cause.** `logCorrections` posts `movar:logCorrections` to the background service
worker. It used to `await` the worker's reply, so every caller waited for it. A cold,
restarting or busy worker can take seconds to answer (11 s+ observed). A dashboard counter
was gating the user-facing switch.

**Guard.** Fix it once, at the sender: `logCorrections` posts the message (synchronously, so
it is out before a caller's `location.replace`) and resolves without awaiting the reply; a
rejection or a synchronous throw is swallowed, since it only drops a stats sample. Callers keep
their `await`, which now means "the sample is posted". Pinned by "resolves once the message is
posted, without waiting for the background reply" (`events.test.ts`). Any new best-effort
message a navigating path sends follows the same shape; never await a reply you don't need
before navigating.

**Instances.**

- **testerscommunity.com/ru (2026-12-02).** After the hreflang target bounced back, the
  footer picker's `/en` link was chosen and marked, but `tryAnchorRedirect` awaited the
  correction log first, and under load the tab stayed on `/ru`.

**Review checklist.**

- Does a new navigating or clicking path await a call that only feeds stats or telemetry?
- Does a new background message the content script awaits before navigating wait on a reply
  it doesn't use?

---

## 12. The tab's URL read as the page's address ("unreadable tab URL")

> _Tags: popup, toolbar-icon, permissions, chrome_

**Signature.** On Chrome, a user who skipped the onboarding access prompt sees Movar
working on the page (cards hidden, hero says "on"), but the popup's per-site actions
(snooze, always skip, the report link) are missing, or the toolbar icon ignores a
snooze or an exemption. Every unit test passes, because the fixtures give each tab a `url`.

**Blast radius.** Every extension-side reader of `tab.url`, `sender.tab.url` or
`changeInfo.url`: `activeTabUrl()` in `lib/active-tab.ts` (the popup controller and the
crash screen), `refreshTabIcon` / `refreshTabById` / `refreshActiveTabs` in
`lib/toolbar-icon.ts`, and the `tabs.onUpdated` + `movar:hiddenChanged` handlers in
`entrypoints/background.ts`.

**Root cause.** Movar holds no `tabs` permission, so a tab's URL is readable only where
it has explicit host access. On Chrome, `<all_urls>` is optional, but the content
script's `matches: ['<all_urls>']` still injects without the grant. Chromium treats
content-script hosts as scriptable, not explicit. The result is a page where the content
script runs while `tab.url` is `undefined`, so any code that reads "no URL" as "not a web
page" turns the per-site features off on pages where Movar is working. The same missing
access makes Chrome ignore the DNR `modifyHeaders` and `redirect` rules. Measured in
[`site-access-without-grant.md`](site-access-without-grant.md).

**Guard.**

1. Never derive "which site is this" from the tab URL alone. When `tab.url` is
   `undefined`, fall back to the content script's own address: `HiddenSummary.url`,
   set from `location.href` (top frame only, since the content script isn't
   `allFrames`). A readable URL stays authoritative, so a `chrome://` tab still reads
   as a non-web page.
2. Gate every source through one predicate, `webPageUrl()` in `lib/active-tab.ts`, so
   the popup and the toolbar agree on what counts as a web page.
3. In tests, cover each reader with a tab that has an `id` and no `url` while its
   content script answers.

**Instances.**

- **Popup per-site actions (2026-12-03).** `activeTabUrl()` returned null on Chrome without
  the grant, so `resolvePopupView` hid snooze and always-skip and the report mailto
  dropped the page. Fixed by the content-script fallback in `activeTabUrl()`.
- **Toolbar icon (2026-12-03).** `refreshTabIcon` computed the host from the tab URL
  before pulling the summary, so a snoozed or exempt site showed as active. It now pulls
  first and falls back to `summary.url`.
- **Open:** Chrome doesn't send `changeInfo.url` without host access, so the
  `tabs.onUpdated` URL trigger never fires there. Same-host SPA navigations don't change
  the icon state, and the `status: complete` refresh and the content script's push still
  run.

**Review checklist.**

- Does this code read a tab's URL? What does it do when the URL is `undefined` but the
  tab's content script answers?
- Does a test cover a tab with an `id` and no `url`?

---

## 13. The platform stored the rule and never applied it ("silent DNR no-op")

> _Tags: safari, declarativeNetRequest, accept-language, verification_

**Signature.** A `declarativeNetRequest` rule is installed, `getDynamicRules()` returns it,
nothing throws, and the request still leaves the browser unchanged. On Safari the extension's
toolbar state, the tests and the rule store all look healthy. The only symptom is on the wire:
the server sees the browser's own `Accept-Language` (for example `uk-UA,uk;q=0.9`), not
Movar's `uk,en;q=0.9`.

**Blast radius.** Every DNR rule the background installs: the `Accept-Language`
`modifyHeaders` rule (rule 1, `syncAcceptLanguageRule` in `apps/extension/src/lib/dnr.ts`)
on every browser, and any future `modifyHeaders`, `redirect` or `transform` rule. The Google
`/search` rewrite (rule 2) is already compile-time excluded on Safari for a related reason
(its `queryTransform` handling is buggy), and the content-script fallback carries that path.

**Root cause.** Accepting a rule and enforcing it are separate steps, and a platform can do the
first without the second. Safari on iOS 26.3 stores the rule in its own
`DeclarativeNetRequestRules.db`, compiles it into a WebKit content rule list
(`"action":{"type":"modify-headers",…}`) and still sends the request with the original
headers. That held for `Accept-Language` and for a plain `Cache-Control` probe, on
`http://127.0.0.1` and on HTTPS (httpbin.org), with Movar enabled and "All websites" set to
Allow. A second trap in the same place: in the same release, a rule naming a header outside
WebKit's known set (`X-Movar-Probe`) makes Safari reject the whole `updateDynamicRules`
call. The previous rule stays installed, so the update looks like a no-op rather than an
error. WebKit fixed custom header names upstream on 2026-10-28 (bug 290922). No WebKit change
for the headers-not-applied behaviour was found.

**Guard.** Judge a DNR rule by the request it changes, never by the rule store:

1. Serve a page that echoes its request headers (a ten-line local HTTP server is enough, and
   the iOS Simulator reaches the Mac's `localhost`).
2. Load it with the extension enabled and site access granted, and read the header the server
   logged.
3. To tell "this header is ignored" from "this action is ignored", add a second, standard
   header (`Cache-Control`) to the rule in the **built** bundle only
   (`apps/extension/safari/Movar/Shared (Extension)/Resources/background.js`, gitignored) and
   rebuild. Never name a custom header there: on Safari before the upstream fix it makes the
   whole update fail.
4. On the Simulator, Safari's state lives under the device's
   `Containers/Data/Application/<Safari>/Library/WebKit/com.apple.mobilesafari/WebExtensions/Default/<extension id>/`:
   `DeclarativeNetRequestRules.db` (table `dynamic_rules`) shows what the extension wrote, and
   `DeclarativeNetRequestContentRuleList.data` shows what WebKit compiled. If both hold the rule
   and the request is unchanged, the platform is the cause.

Re-run this on every new Safari major (iOS and macOS) before any copy claims that Safari asks
sites for the reader's language list. The redirect layer's other levers (picker, hreflang,
URL parts) do not depend on it and keep working.

**Instances.**

- **iOS 26.3 Safari, Movar 1.9.3 (2026-12-12).** The rule was stored and compiled, and neither
  `Accept-Language` nor the `Cache-Control` probe reached the server. macOS Safari 27.2 with the
  App Store build also sent the native header, but whether Movar had access to the test page
  there was not confirmed.

**Review checklist.**

- Does a new DNR rule have a check that reads the changed request, or only `getDynamicRules()`?
- Does any copy (store listing, privacy page, permission justification) say Safari sends the
  reader's language list? Has that been checked on the current Safari major?
- Does a rule name a header outside the standard set? On Safari before the upstream fix, that
  makes the whole update fail.

---

## 14. A verdict cached by element identity while the element's content changes ("first read is final")

> _Tags: content-filter, streaming, mutation-observer, google, youtube_

**Signature.** Content that should be hidden shows, but only sometimes: a reload, or arriving
on the page a moment later, hides it. The card was in the page model and the classifier is
right on its finished text. What differs is _when_ Movar first read it. Typical sightings: an
answer or feed item that streams in, a snippet that hydrates after first paint, an element a
single-page app recycles for new content.

**Blast radius.** Any per-element memo of a judgment: the content filter's `CHECKED` stamp
(`apps/extension/src/lib/content-conceal.ts`), which every extractor's cards share, and any
future "skip what we already processed" mark. The content filter re-runs on every DOM
change (a debounced `childList` MutationObserver in `content-runtime.ts`), so the repeat pass
happens; what decides whether it helps is the memo.

**Root cause.** A memo keyed on _which element_ answers "did we judge this?", while the
question that matters is "did we judge _this content_?". When the content can change after the
first look, the first read becomes final. On Google the AI Overview block exists before its
answer streams in: the first pass saw only Google's Ukrainian header, judged it Ukrainian,
stamped the block, and every later pass skipped it while a Russian answer filled in.

**Guard.**

1. Key the memo on the judgment's input, not the element: store a fingerprint of exactly what
   was judged (for the content filter, the declared language plus the sampled text, hashed by
   `judgmentKey`) and skip only when the current input has the same fingerprint. An unchanged
   card costs one hash per pass and never a classifier call.
2. Never re-judge what your own action changed. A concealed card reads differently because
   Movar concealed it (the curtain marks its children `aria-hidden`, hide mode sets
   `display:none`), so a concealed card stays settled. The one bounded exception is a card
   concealed on its declaration alone, before it had text: it is judged once more on its first
   text of its own, so a mislabeled block is not curtained for good on the label's word. After
   that its stamp is a text judgment and it is never judged again.
3. A superseded pass restores the previous fingerprint rather than clearing it, so the next
   pass still sees the change as unjudged.
4. Pin it with a replay test: drive the same elements through every stage of the stream (empty,
   chrome only, partial, complete), run the filter after each, and assert the final state for
   every possible first look, not only the finished page.

**Instances.**

- **Google AI Overview** (`content-conceal.ts` `collectScannableCards`, before 2026-12): the
  `CHECKED` mark was a bare `'true'`. A `data-rl="uk"` block whose Russian answer streamed in
  after the first pass was kept for good. The replay test is in
  `apps/extension/src/lib/content-filter.google.test.ts` ("streams in after the first look").
- The same mark covers every extractor's cards, YouTube's included: any card element a site
  reuses for new content is now judged on the new content, because its text no longer matches
  its stamp.

**Review checklist.**

- Does a new "already processed" mark record what was processed, or only that something was?
- Can the element's content change after the first pass (streaming, hydration, recycling)?
- Could the repeat pass read something your own earlier action produced? If so, is that card
  excluded from re-judging?
- Is there a test that takes the first look at every stage, not only at the end?

---

## 15. An unanswered question read as "nobody there" ("silent peer")

> _Tags: toolbar-icon, popup, messaging, safari_

**Signature.** In Safari the toolbar shows `!` ("this tab needs a click") on a page Movar is
visibly working on. A reload clears it, and it comes back while browsing, most often on a
site that changes pages without loading a new document (GitHub). The popup asks for a
reload on the same tab. Every unit test passes, because a mocked page always answers.

**Blast radius.** Every extension-side `browser.tabs.sendMessage` whose missing answer is
turned into a statement about the tab: the `movar:getHidden` pull in `lib/toolbar-icon.ts`
(`queryHidden`) and in the popup (`sendToActiveTab` in
`entrypoints/popup/use-popup-controller.ts`), and `contentScriptUrl` in `lib/active-tab.ts`.
The action messages (`movar:restoreHidden`, `movar:retrySwitch`, and the reveal shortcut
in `lib/commands.ts`) cross the same channel.

**Root cause.** "The content script did not answer" has three causes that look the same
from the worker: there is no content script (the tab was open before an install or
update, or Movar has no access), it has not started yet, or the browser did not deliver
the message to a script that is alive. The third was seen in Safari on a page that kept
sending its own messages without trouble. Code that maps silence straight to "needs a
reload" is right about the first cause only.

Why Safari left the question unanswered is not settled. Others report Safari losing
background-to-tab messages after a navigation. But the Safari it was seen in was running
two copies of Movar at once (the App Store build and a local Xcode build: Safari loads
every registered copy side by side, it does not replace one with another), and the two
were never told apart. Before reading a Safari report as a Movar bug, list the copies:
`pluginkit -mAvvv -p com.apple.Safari.web-extension`.

**Guard.**

1. Keep what a page last said about itself, per tab, and read a silent tab from that:
   `lib/heard-summary.ts` (`rememberHeard` on every answer and every push, `recallHeard`
   when a pull comes back empty).
2. Use a record only where it is still evidence: same tab, same origin as the page that
   reported, same Movar version, and not when `permissions.contains` says access is gone.
   Store it in `storage.session`, which is emptied when the extension updates or reloads.
   That is when content scripts are orphaned, so a tab that really needs a reload has no
   record.
3. Give every reader the same rule. The popup and the toolbar both fall back to the
   record, or the button and the popup disagree.
4. In tests, cover "reported once, then silent" beside "never answered". The second alone
   passes while the first is broken.

**Instances.**

- **Toolbar `!` on GitHub in Safari (2026-12-25).** The owner's Safari showed `!` on
  GitHub; a reload cleared it and browsing brought it back. `resolveState` painted
  `attention` whenever two pulls a second apart went unanswered. It now falls back to
  `recallHeard`. With the fix, on a Safari running that one copy of Movar, the owner
  browsed GitHub and saw no `!` (2026-12-25). No single-copy run was made without the
  fix, so which of the two causes above it was stays open.
- **Popup "reload" hero (2026-12-25).** The popup's own pull has the same blind spot.
  `usePopupSnapshot` now falls back to the same record.
- **Open:** the action messages have no fallback. If Safari drops one, "Show everything"
  does nothing on that tab until a reload. Not observed yet.

**Review checklist.**

- Does this code decide something from a message that got no answer? Which of the three
  causes does it assume?
- Has this tab's page been heard from before? Is that used?
- Is there a test where the page answers once and then stops?

---

## 16. A toolbar icon with no colour in it is repainted by the browser ("blue bird")

> _Tags: toolbar-icon, safari, icons, brand_

**Signature.** In Safari the toolbar button shows in the system accent colour (blue by
default) in a state where the packaged PNG is grey. It was seen on pages the extension can
read. Chrome and Firefox show the file as drawn. A screenshot of a Safari window that is
not in front shows the icon grey, so it proves nothing.

**Blast radius.** Every PNG handed to `browser.action.setIcon` or named by the manifest's
`action.default_icon`: `apps/extension/src/public/icon/default-*.png` and
`apps/extension/src/public/icon/state/*.png`, cut by `apps/extension/scripts/generate-icons.mts`
from the pictures of `packages/ui/src/action-icon-svg.ts`. The private diagnostics build
(`apps/diagnostics/src/public/icon/`) wears a grey head on purpose and is never published.

**Root cause.** Safari treats a toolbar icon whose pixels carry no colour as a template: a
shape to fill, not a picture. It fills it with the accent colour where the extension has
access to the page. A grey head has the same red, green and blue in every pixel, so it
qualifies, and "grey means Movar is not working here" turns into a blue bird that reads as
"on". Apple documents no threshold. What was measured on macOS 27.2 on 2026-12-25, as the
median gap between a pixel's strongest and weakest channel over the solid pixels of the
32 px file: 0 was repainted; 20 was shown as drawn.

Swapping files by light or dark appearance is no way out: variants for the action icon are
an open WebKit request, and one report says Safari always draws the light group of the
manifest's `icon_variants`.

**Guard.**

1. Give every toolbar picture colour. Movar shows the one colour head in every state and
   marks `paused` with a sign drawn on it, so no state depends on grey.
2. Measure the packaged files, not the source art:
   `apps/extension/src/lib/toolbar-icon-pictures.test.ts` decodes each PNG and fails one
   whose median channel gap is under 20.
3. A new state gets its look from shape (a sign, the browser's badge), never from draining
   the colour. If a grey picture is ever wanted again, it needs its own check in a real
   Safari build with Safari in front, by a person.

**Instances.**

- **The grey idle head (2026-12-25).** `paused`, `off`, `exempt` and `attention` wore
  `head-free-idle.svg`, pure grey, and the owner's Safari showed them as a blue bird. A
  first fix shipped a Safari-only cut with 40% of the colour head mixed in; it was no
  longer blue, and too close to the working head to tell apart. The grey head was then
  dropped in every browser for one colour head and a pause sign
  (`docs/design/kestrel-brand/anatomy.md`, decision 29).

**Review checklist.**

- Does this change add or recolour a toolbar picture? Does the picture test cover the new
  file?
- Is a state being told apart by colour alone? What will Safari do to it?
- Was the result looked at in Safari with its window in front?

---

## 17. A result that arrived after a wait is acted on without asking whether it still counts ("overtaken pass")

> _Tags: redirects, language-switch, content-filter, empty-serp, pause, spa_

**Signature.** Movar does something the user has just called off, or does it to the wrong
page: the tab navigates right after a pause, a snooze or "Show everything", or a page
reached inside a single-page app is switched by the language of the page before it. The
quiet twin is the opposite: after a settings change, blocked content stays visible until
the page itself changes. Both need an event to land inside a wait of 150 ms to a few
seconds, so they are rare, look random, and pass every test in which nothing happens during
the wait.

**Blast radius.** Every `await` in the apply pass that lets other events in, followed by a
navigation, a click, a loop-guard change or a hide: text detection, chunk loading and
presenter set-up in `lib/content-runtime.ts`, the classifier's round trip in
`lib/content-conceal.ts`, and the empty-results retry (`lib/empty-results-retry.ts`), which
runs on a timer after its pass has returned. Awaiting `record(...)` is not such a wait: it
posts a message and resolves at once (entry 11).

**Root cause.** Two halves, and fixing one exposes the other.

- A check made before a wait says nothing about the moment after it. Meanwhile the user can
  pause, the settings can change, and the address can become another page's.
- Dropping the outdated pass is only right if another one follows. Whoever changed the
  settings may have no reason of its own to ask for a pass (the change concerns another
  site, or hiding is off), so "drop it" alone turns "acts with the old settings" into "does
  not act at all" on a page that never changes again.

**Guard.**

1. One owner decides whether a pass may start, waits, is out of date or runs again:
   `lib/apply-pass.ts`. Listeners report what happened (`run`, `supersede`, `standDown`,
   `resume`). It always follows a superseded pass with a new one, on the latest settings it
   was given, unless Movar stands down or those settings turn it off here. "Show everything" needs
   no exception: the pass that follows sees the override and does nothing. An event that has to be
   looked up first (does this pause concern this host?) stops the passes before the lookup, and
   resumes them when the answer is no. The lookup asks for every reason to stop, not only the one
   that is new. It can fail, and then the event's own values decide. Before the page is parsed,
   nothing it resumes may run: `main()` starts the first pass. Ask
   `document.readyState` for that, not `DOMContentLoaded`, which a stopped load never fires.
2. A pass gets `isCurrent`. Ask it after every wait and before the first effect. One check
   covers everything up to the next real wait. It also compares the address with the one the
   pass started on, because the event that reports a change can be late: where the browser has
   no Navigation API, WXT looks at the address only once a second.
3. Put the wait before the bookkeeping. The retry waits for the worker, checks, and only
   then marks the loop guard and navigates; a mark left by a retry that never navigated
   would block it for the rest of the tab's life.
4. When an outdated pass cleans up, it undoes only what it made itself. What an earlier pass
   left on the page is still in use.
5. In tests, hold the reply, let the event land, then release the reply. Assert both halves:
   the old pass did nothing, and the page ends up right without another event. For a route
   change, also move the address without delivering the event.

**Instances.**

- **A switch after a pause (#669).** `applyOnceInner` waited for text detection and went
  straight into the switch ladder. The content pass and the retry had their checks; the
  ladder had none.
- **The empty-results retry (#669).** It checked, marked both URLs, waited for
  `movar:suspendGoogleRedirect`, then navigated without looking again.
- **A switch while the pause was being read.** The listener read storage first and stopped the
  pass after, so a detection answer in those milliseconds still switched the page.
- **An open tab that ignored "Always skip this site".** The settings listener dropped the running
  pass, but the page observer and the address listener went on asking for new ones, and a pass never
  looked at `enabled` or the allowlist. The gate is now where every pass starts.
- **A mark for a switch that never happened.** A tab turned on by the popup would switch while the
  popup's reload waited for the server. Chromium drops the page's own navigation then, unless the
  visitor has touched the page, but the loop-guard mark was set, so the reloaded page stayed as it
  was. `whenNotReloading` waits. Caught before it shipped. Counting that wait from the
  storage event was not enough: a read can return a value before its event arrives, so a tab that
  was already looking started at once. `whenWantedHere` wants two reads, a wait apart.
- **Content left visible (#669).** An "always skip" entry for another site, saved while the
  chunks loaded, dropped the pass, and the settings reaction asked for no new one.
  #288 was the same loss for a language change.

**Review checklist.**

- Does this change add an `await` to the pass? What can land during it, and is `isCurrent`
  asked before the next effect?
- Does a timer or a callback outlive the pass that set it? Does it ask too?
- Where a pass is dropped, what runs instead, and with which settings?
- Is anything written (a mark, a flag, a latch) before a wait that the action after the wait
  was supposed to justify?

---

## 18. A git hook's variables outlive the hook in a daemon it used ("hijacked index")

> _Tags: git-hooks, lefthook, nx, worktree_

**Signature.** After a commit or merge in a checkout (often a linked worktree), `git status`
fails with `unable to read <sha>`, `git ls-files` shows a few hundred paths that are not in this
repository (for example `generated/.agents/…`), or a hook fails with ENOENT on such a path. The
index holds far fewer entries than the repository has files. It looks random: it needs a command
in a hook to have used the Nx daemon, and Nx's config repository to have moved. Your working
files are untouched.

**Blast radius.** Every git hook command that reaches `nx`, directly or through a package.json
script: in `lefthook.yml`, lint, typecheck, test, build and e2e. More widely, any long-lived
process started from a hook keeps the hook's `GIT_DIR` / `GIT_INDEX_FILE`.

**Root cause.** Git exports `GIT_INDEX_FILE` (and friends) to its hooks. An Nx daemon started by
an `nx` command inside the hook inherits them. One that was already running, from your terminal
say, takes them on too: each `nx` command sends its environment, and the daemon copies it into its
own. Either way it keeps them until another command changes them or it stops. Its AI-agent
configuration check runs `git clone` of Nx's config repository with that environment, so the
clone writes its files into your index, during the hook or any time later (nrwl/nx#37436, fixed
in Nx 24.0.1).

**Guard.**

1. Every hook command that reaches Nx sets `env: NX_DAEMON: 'false'` in `lefthook.yml`. Nx then
   neither starts a daemon from the hook nor asks one for the check.
2. `scripts/check-hook-nx-daemon.mts` (in `pnpm test:scripts`) follows each hook command through
   the package.json scripts and fails one that reaches Nx without the setting. Its header lists
   what it does not follow (shell and TypeScript files that spawn Nx, among others), so set it by
   hand for those.
3. Once the repo is on Nx 24.0.1 or later, the setting and the guard can go.

**Repair** (run in the damaged worktree):

1. `pnpm exec nx daemon --stop`. A daemon that has the variables can overwrite the index again,
   whoever started it; the setting does not stop it.
2. `git read-tree HEAD`. It keeps your files and empties the staging area. If it fails, delete the
   index (`rm "$(git rev-parse --git-path index)"`) and run it again. Not `git reset`: during a
   merge that drops `MERGE_HEAD`, and the commit then loses its second parent.
3. If a merge, cherry-pick or rebase had conflicts, check each one before you stage. Step 2
   dropped git's record of them, so `git add -A` would stage conflict markers, keep our side of a
   conflicting binary and bring back a file that the other side deleted, and the commit would
   succeed. This lists the conflicting files again, resolved or not:

   ```bash
   # a merge
   git merge-tree --write-tree --name-only --no-messages HEAD MERGE_HEAD
   # a cherry-pick; in a rebase, REBASE_HEAD in both places
   git merge-tree --write-tree --name-only --no-messages --merge-base=CHERRY_PICK_HEAD^ HEAD CHERRY_PICK_HEAD
   ```

4. Stage again. **During a merge, cherry-pick or rebase, stage everything it changed, not only the
   files you resolved.** The files that merged cleanly are unstaged now too, and a commit without
   them silently undoes the other side's work. Read `git status`, move anything that is not part of
   it out of the way, then `git add -A`. Before you commit, compare with the automatic result. The
   first line that step 3's command prints is its tree (it prints one without conflicts too):

   ```bash
   git diff --cached --name-status <tree>
   git diff --cached --check HEAD
   ```

   In the first, only files from step 3's list may appear. Any other file was left out or changed by
   accident. A listed file that does not appear still has the automatic content: our side of a
   binary, or a file that the other side deleted. A file with its conflict markers does appear,
   because their labels differ, so the second command looks for those: it prints "leftover conflict
   marker" (and whitespace errors). Don't compare with `CHERRY_PICK_HEAD`: that also
   shows the picked branch's earlier commits, which our branch lacks, so a correct result looks like
   lost files.

**Instances.**

- **A merge commit in a linked worktree (2026-12-24).** The pre-commit `suppressions` command hit
  ENOENT on a `generated/.agents/…` path, `git status` then failed, and the index held 218 entries
  instead of 1807. Stopping the daemon, deleting the index and resetting repaired it. Not
  reproduced on purpose.

**Review checklist.**

- Does a new hook command reach Nx, through any script or file?
- Does a new hook command start a process that outlives it? Which `GIT_*` variables does that
  process keep?

---

## 19. A linked worktree rewrites the hooks every checkout shares ("borrowed hooks")

> _Tags: git-hooks, lefthook, pnpm, worktree_

**Summary.** Linked worktrees have no hooks of their own: they all use the primary checkout's
`.git/hooks`. lefthook writes the installing tree's `node_modules` path into those files. An
install from a worktree repoints every checkout's hooks at that tree, and they break when the
worktree is removed.

**Signature.** `Can't find lefthook in PATH` from a hook, or a hook under `.git/hooks` that names
a path under `.claude/worktrees/`. More widely, anything that writes a tree's own path into the
shared git directory.

**Root cause.** lefthook installs from three places, none of which asks which tree it is in:

- the `lefthook` package's own `postinstall` (`lefthook install -f`, outside CI);
- the root `prepare` script, which ran `lefthook install`;
- `lefthook run`, which reinstalls the hooks when `lefthook.yml` has changed since the last
  install.

A dependency install in a worktree reaches the first two, and pnpm 11 starts one by itself before
a script in a tree with no `node_modules`.

**Guard.**

1. `pnpm-workspace.yaml` sets `allowBuilds.lefthook: false`, so its `postinstall` never runs.
2. `prepare` runs `scripts/install-git-hooks.mts`, which skips a linked worktree (its git dir
   differs from the common one).
3. `lefthook.yml` sets `no_auto_install: true`. A hook type added to the file appears after the
   next `prepare` in the primary checkout.
4. `scripts/install-git-hooks.test.mts` (in `pnpm test:scripts`) covers the script and the two
   settings.

A worktree on a branch without this guard still rewrites the hooks.

**Repair.** In the primary checkout, on a branch with the guard: `pnpm exec lefthook install -f`.

**Instances.**

- **Shared hooks pointing into a removed worktree (2026-12-30).**

**Review checklist.**

- Does a new install step write to the git directory? What does it write from a linked worktree?
