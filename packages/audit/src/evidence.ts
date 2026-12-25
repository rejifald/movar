/**
 * `Evidence` — the serializable structural digest a collector produces and
 * {@link ../evaluate.ts | evaluate()} consumes.
 *
 * Four properties are load-bearing and must survive every future edit:
 *
 * 1. **Never raw HTML.** A collector extracts the declared `lang`, the hreflang
 *    alternates, the picker model, link targets, text-node samples with node
 *    paths, and the response status / headers / redirect chain. It never hands
 *    the kernel a document to re-parse. That is what keeps `evaluate()` free of
 *    `jsdom`, free of I/O, and replayable from a stored bundle.
 * 2. **Attachments are citable, never readable.** {@link Attachment} carries a
 *    hash, a size and a media type — and deliberately **no content field**. A
 *    rule can point a reader at a screenshot or a stored body; it structurally
 *    cannot adjudicate on one, so a report replays identically when payload
 *    capture was off.
 * 3. **`source` is a discriminated union.** {@link ProbeEvidence} lives on the
 *    `network` branch only, so `http` / `matrix` / `multi-vantage` rules are
 *    structurally `not-collected` on `filesystem` evidence — no rule remembers
 *    to check.
 * 4. **`schemaVersion` is on the wire.** Schema growth is additive by
 *    discipline; a field added in v2 is simply absent from a v1 bundle and the
 *    rules that need it degrade to `not-collected` instead of crashing. Where a
 *    field's *meaning* sharpens instead of a new one arriving — v5, below — the
 *    version is what tells the two contracts apart, since a stored bundle keeps
 *    the one it was written under.
 */

/** The most of one body a collector reads, in MiB; a longer one is not parsed. */
export const BODY_CEILING_MIB = 4;

/**
 * The `Evidence` wire-format version. Bump on every additive change; a stored
 * bundle carries the version it was written with and replays against it.
 *
 * - **v2** added {@link DocumentEvidence.head}. It is optional, so a stored v1
 *   bundle still parses and the rules that read the head report
 *   `not-applicable` naming the schema rather than crashing or, worse, passing.
 * - **v3** added {@link DocumentEvidence.textSampling}. Optional for the same
 *   reason: on a v1/v2 bundle the denominator falls back to the sample count it
 *   can see, which is what it quoted before the field existed.
 * - **v4** added {@link ProbeEvidence.redirectChainTruncated}. Optional again:
 *   a bundle written before it recorded an over-long chain as `error` and no
 *   rule ever saw one, so absent reads as "this chain reached its own end"
 *   exactly where it used to.
 * - **v5** is the one change that is not a new field: a {@link TextNodeSample}'s
 *   {@link TextNodeSample.nodePath} now points at the **passage**, where before
 *   it pointed at the element around it and every passage under one element
 *   shared a path. Nothing recomputes a stored bundle's paths, so a v4 bundle
 *   replays exactly as it always did — this version is what tells a reader
 *   which of the two contracts the paths in front of them were written under,
 *   and therefore whether two equal paths mean one passage or several.
 * - **v6** added {@link ProbeEvidence.finalResponseHeaders}, the headers of the
 *   response that actually served the body — {@link ProbeEvidence.responseHeaders}
 *   being deliberately the **first** response's. Optional, and written only on a
 *   chain that redirected, so absent means one of two things a reader can tell
 *   apart from `redirectChain` alone: an empty chain, where the first response
 *   *is* the serving one, or a pre-v6 collector that never recorded the
 *   destination's. In that second case a destination document's own header
 *   declarations are simply not collected, which is the honest degradation —
 *   before this field they were collected from the wrong resource.
 * - **v6** added {@link NetworkSource.cookies}, the run's cookie posture.
 *   Optional, and absent means "this collector declared none" rather than
 *   "cold": every probe has always carried its own {@link CookieState}, so a
 *   pre-v6 bundle still says what each request was — what it cannot say is what
 *   the run *asked for*, which is the difference between a cold run and a warm
 *   one whose warm leg came back blocked.
 *
 * - **v7** added {@link NetworkSource.requestedUrls}, the URLs the run was asked
 *   to audit. Optional, and absent means "this collector did not record them",
 *   never "it was asked for nothing": a pre-v7 bundle cannot say which of its
 *   pages it reached only by following a declared link, so the rules about what
 *   loads by default judge every default response in it, as they did before.
 * - **v8** added {@link DocumentEvidence.listSampling}, {@link ProbeEvidence.refused},
 *   {@link ProbeEvidence.bodyTruncated} and {@link NetworkSource.declaredTargetsCut}:
 *   what a collector chose not to keep, request or read. All optional, and absent
 *   means nothing was recorded.
 *
 *   Note the rules that read these fields fork on the field being `undefined`,
 *   not on this number — nothing in the package branches on `schemaVersion`.
 *
 * The sibling constant `REPORT_SCHEMA_VERSION` deliberately does **not** follow
 * this rule, and the divergence is intentional rather than an oversight: a
 * bundle is written by every runtime's own collector, so its version is the one
 * claim about shape that does not depend on which collector wrote it, whereas a
 * report has exactly one producer and its fields are already their own
 * provenance. See that constant for the full argument.
 */
export const EVIDENCE_SCHEMA_VERSION = 8;

/**
 * A stable pointer to one place inside a collected page (a CSS-ish path).
 *
 * Deliberately a named alias rather than a bare `string`: it is a field of the
 * permanent `Evidence` contract, and every collector must produce the same
 * shape for it.
 *
 * Two shapes exist, both built by `collect/digest-dom.ts`:
 *
 * - an **element**: lower-cased tag names from `<html>` down, joined by ` > `,
 *   each with `:nth-of-type(n)` where it has same-tag siblings;
 * - a **passage** (a {@link TextNodeSample}): that path, plus ` :: text(n)`
 *   where the element holds more than one text node, since otherwise every
 *   passage under one element carries the same pointer.
 *
 * The suffix appears only where it disambiguates, so an unambiguous passage
 * keeps a path that is still a CSS selector.
 */
// eslint-disable-next-line sonarjs/redundant-type-aliases -- names a wire-format field of a permanent public contract; see above
export type NodePath = string;

/** How the audit reached a page. */
export type PageReach = 'requested' | 'declared-target';

/** Whether the collector's cookie jar was empty for a probe. */
export type CookieState = 'cold' | 'warm';

/**
 * The network location an observation is made *from*: which egress IP, and
 * therefore which country the site thinks you are in. Part of a finding's
 * identity — the same rule legitimately passes from one vantage and fails from
 * another.
 */
export interface Vantage {
  /** Stable id; two probes share an id iff they share an egress. */
  readonly id: string;
  readonly kind: 'local' | 'proxy' | 'relay';
  /**
   * The country this vantage *claims*. Never a measurement — see
   * {@link VantageCountry}. Absent when the collector makes no claim.
   */
  readonly country?: VantageCountry;
}

/**
 * A vantage's country is a **claim, not a measurement**. A mock vantage must be
 * able to say "I am Germany" while egressing from Kyiv, and a future paid relay
 * is no different. The field is named `claimed` so a geo-dependent finding
 * cannot accidentally present it as an observed fact; `verified` is set only
 * when the collector independently confirmed the egress country.
 */
export interface VantageCountry {
  /** ISO 3166-1 alpha-2, as claimed by whoever configured the vantage. */
  readonly claimed: string;
  /** `true` only when the claim was independently confirmed. Default: false. */
  readonly verified?: boolean;
}

/** How `robots.txt` was treated for this run. */
export type RobotsPosture = 'honoured' | 'ignored' | 'not-applicable';

/**
 * What this run *asked* of cookies — the run-level twin of {@link RobotsPosture},
 * and not a summary of {@link ProbeEvidence.cookieState}.
 *
 * `'cold'` is the posture ADR §4 requires by default: no jar anywhere in the
 * run, so "everything else identical" is true of the response matrix by
 * construction rather than by inspection. `'warm'` says the operator opted in,
 * and the run therefore carries a warm leg **alongside** its cold one — a leg
 * is `(url, vantage, cookieState)`, so the two are different legs and a warm
 * run never replaces the cold observations it is read against.
 *
 * It says what was asked for, never what came back, exactly as
 * `robots: 'honoured'` does not claim every target was permitted. That is the
 * whole reason it is not derived from the probes: a warm leg that met a
 * challenge interstitial, or ran out of budget, leaves a bundle whose probes
 * are all cold — and reading "this was a cold run" off that would attribute the
 * collector's bad luck to an operator who asked for the opposite.
 */
export type CookiePosture = 'cold' | 'warm';

/** A collected page fetched over the network. */
export interface NetworkSource {
  readonly kind: 'network';
  /** The vantage the run was launched from. Per-probe vantage wins. */
  readonly vantage: Vantage;
  /**
   * Every response observation. Lives here — not on `Evidence` — so filesystem
   * evidence structurally cannot carry probes.
   */
  readonly probes: readonly ProbeEvidence[];
  readonly robots: RobotsPosture;
  /**
   * The cookie posture the run was launched with. Optional: absent on a bundle
   * written before `schemaVersion` 6, where it means "this collector declared
   * none" and never "cold". See {@link CookiePosture}.
   */
  readonly cookies?: CookiePosture;
  /**
   * The URLs the run was asked to audit, as they were typed, before any
   * redirect. Everything else a run fetched, it reached by following a link the
   * site declares. `PageEvidence.reach` cannot tell the two apart: a requested
   * page that some link also declares reads `declared-target`.
   *
   * Added in `schemaVersion` 7. Absent means this collector did not record them.
   */
  readonly requestedUrls?: readonly string[];
  /**
   * Present only when the markup declared more targets than the run considers:
   * how many it declared, and how many were considered. Added in
   * `schemaVersion` 8.
   */
  readonly declaredTargetsCut?: { readonly declared: number; readonly considered: number };
}

/** A built `dist/` read off disk. A filesystem has no network location. */
export interface FilesystemSource {
  readonly kind: 'filesystem';
  /**
   * The build root every `path` is relative to, itself relative to the collector's
   * working directory, or only its name when it lies outside that directory.
   */
  readonly root: string;
}

export type EvidenceSource = NetworkSource | FilesystemSource;

/** Identifies the collector that wrote a bundle, for replay forensics. */
export interface CollectorStamp {
  /** e.g. `'node-undici'`, `'swift-urlsession'`, `'diagnostics-content-script'`. */
  readonly id: string;
  readonly version: string;
}

/** One hop of a redirect chain, in order. */
export interface RedirectHop {
  readonly url: string;
  readonly status: number;
  readonly location: string;
}

/**
 * Whether a probe produced something adjudicable. `blocked` is first-class: a
 * WAF or captcha interstitial returns HTTP 200 with its own `<html lang>` and
 * body text, so adjudicating it would manufacture a false accusation about a
 * named company. The kernel drops non-`ok` probes before any rule sees them.
 *
 * `ok` is about the **answer, not the status**: a `404` is `ok`, because the
 * site answered and that answer is evidence a rule may cite — see
 * `status`. What a non-2xx status does not yield is a `pageId`; a collector
 * never digests an error template into a page, so no rule can read its
 * `<html lang>` as a version of the page that was asked for.
 */
export type ProbeOutcome = 'ok' | 'blocked' | 'error';

/** Why a collector would not request a URL. */
export type ProbeRefusal = 'non-public-address' | 'unsupported-scheme';

/** One response observation: the unit the response matrix is built from. */
export interface ProbeEvidence {
  readonly id: string;
  /** The page this probe produced, when it produced one. */
  readonly pageId?: string;
  readonly url: string;
  /**
   * The `Accept-Language` this probe sent, or `null` for the no-preference leg.
   * The matrix varies **only** this.
   */
  readonly acceptLanguage: string | null;
  /** Authoritative for this probe — `source.vantage` is only the run default. */
  readonly vantage: Vantage;
  readonly cookieState: CookieState;
  readonly outcome: ProbeOutcome;
  readonly status: number;
  /**
   * The **first** response's headers — the direct answer to the request at
   * {@link url}, before any redirect.
   *
   * This, not the destination's, is what caching semantics are about: a
   * locale-autodetect `302` at `/` is the response a shared cache stores for
   * `/`, so it is the one `core/serving-vary-missing` asks about. For the
   * headers of the response that served the body, see
   * {@link finalResponseHeaders}.
   */
  readonly responseHeaders: Readonly<Record<string, string>>;
  /**
   * The headers of the response that actually served the body — the end of
   * {@link redirectChain}, where {@link responseHeaders} is deliberately its
   * start.
   *
   * The two are different resources whenever the chain redirected, and a
   * document's own declarations — `Link: …; rel="alternate"`,
   * `Content-Language` — belong to the one that served it. Folding the first
   * response's into the destination's digest merged two resources'
   * declarations into one `DocumentEvidence`, and `core/inventory-sources-disagree`
   * then published the collector's own merge as a site defect: a `302` carrying
   * `hreflang="de"` in front of a page declaring only `hreflang="uk"` failed
   * twice, in both directions, though neither resource disagreed with itself.
   *
   * Written only when {@link redirectChain} is non-empty **and a body was
   * served**. On a chain that never redirected the first response *is* the
   * serving one, and a second copy of the same map on every probe ever stored
   * says nothing new. And a walk can end on a live response that served no
   * body at all — a ceiling (see {@link redirectChainTruncated}), a loop, an
   * unresolvable `Location` — where the last response is the last *redirect*:
   * writing its headers here would hand back exactly the `Link` and
   * `Content-Language` this field exists to keep out of a document's digest.
   * There is no document, so there are no document headers.
   *
   * So absent means "read {@link responseHeaders}" on an empty chain, "no body
   * to describe" on a chain that redirected and served none, and "this
   * collector did not record them" on a chain that redirected and did — where
   * a reader must fold in no header declarations at all rather than the wrong
   * resource's.
   *
   * Added in `schemaVersion` 6.
   */
  readonly finalResponseHeaders?: Readonly<Record<string, string>>;
  readonly redirectChain: readonly RedirectHop[];
  /**
   * The collector stopped following this chain at a ceiling of its own — the
   * hop cap, or the request budget running out mid-walk — so
   * {@link redirectChain} has an end this probe never reached.
   *
   * One flag for both ceilings, deliberately. What a rule has to know is
   * whether the walk saw where the chain ended, and neither ceiling did; a
   * second flag would mean every reader has to remember to ask twice, and the
   * one that forgot would publish `pass` off a chain nobody saw the end of.
   * *Why* the walk stopped is the operator's business (raise `--budget`, raise
   * `maxHops`), not a different fact about the site — and the bundle does not
   * say which ceiling it was. `maxHops` is not on the wire, and a bundle is
   * adjudicated by a kernel that never saw the collector that wrote it, so
   * "shorter than the hop cap, therefore the budget" reads one collector's
   * ceiling into another's evidence: a collector run with `maxHops: 3` records
   * a 4-hop cap truncation that recipe misreads as a budget stop. Nothing here
   * needs the distinction; the operator who set both limits already knows
   * which one they set.
   *
   * A chain that closed a loop, or whose `Location` could not be resolved,
   * reached an end and carries no flag — the difference is exactly what
   * `core/switch-bounces` must not guess at, since the last hop's `Location`
   * then names a URL nobody fetched. **Ask with the flag**: the ceiling is the
   * collector's, and the kernel adjudicates bundles from collectors it has
   * never seen, so counting hops against a constant here would be reading one
   * collector's limit into another's evidence.
   *
   * Added in `schemaVersion` 4. Absent means the walk ran to an end it saw.
   */
  readonly redirectChainTruncated?: boolean;
  /**
   * Hash of the response body's decoded text — its identity without storing it.
   * Decoded rather than raw, so the same document has the same hash whichever
   * collector read it.
   */
  readonly bodyHash?: string;
  /**
   * The collector would not request this probe's URL, or the next one of its
   * redirect chain — then the last hop's `location`. Added in `schemaVersion` 8.
   */
  readonly refused?: ProbeRefusal;
  /**
   * The body was longer than the collector reads, so it produced no page and no
   * hash. Added in `schemaVersion` 8.
   */
  readonly bodyTruncated?: boolean;
  /** Attachment id for the stored body, when payload capture was on. */
  readonly bodyAttachmentId?: string;
  readonly certificateChain?: readonly string[];
}

/** An `<html lang>`-bearing element other than `<html>` itself. */
export interface LangAttribute {
  readonly nodePath: NodePath;
  /** The attribute value verbatim — never normalized by the collector. */
  readonly value: string;
}

/**
 * A declared alternate: `<link rel="alternate" hreflang>` or a `Link` header.
 * `'sitemap'` is part of the format, but no collector reads sitemaps yet.
 */
export interface AlternateLink {
  /** The `hreflang` value verbatim, or `'x-default'`. */
  readonly hreflang: string;
  readonly href: string;
  readonly source: 'link' | 'header' | 'sitemap';
  readonly nodePath?: NodePath;
}

/** One entry of an on-site language picker. */
export interface PickerOption {
  /**
   * The language this entry offers, exactly as the site expressed it — a code,
   * a `value` attribute, or the visible label. Normalization is the kernel's
   * job, never the collector's.
   */
  readonly label: string;
  readonly href: string | null;
  readonly active: boolean;
  readonly nodePath: NodePath;
}

/** The `@movar/lang-pickers` model, digested. */
export interface PickerEvidence {
  readonly nodePath: NodePath;
  /** The picker family the model matched (`'select'`, `'anchor-list'`, …). */
  readonly kind: string;
  /** The active entry's language as the site expressed it, when it has one. */
  readonly activeLabel: string | null;
  readonly options: readonly PickerOption[];
}

/** A navigable target discovered in the page's own markup. */
export interface LinkTarget {
  readonly href: string;
  readonly nodePath: NodePath;
  readonly rel?: string;
  readonly hreflang?: string;
}

/**
 * A sampled text node — the classifier's only input. The collector samples;
 * it never classifies, so stored evidence re-adjudicates against an improved
 * classifier years later.
 */
export interface TextNodeSample {
  /**
   * The passage's own pointer, disambiguated from its siblings — see
   * {@link NodePath}. On a bundle written before `schemaVersion` 5 this is the
   * parent element's path, so passages under one element are indistinguishable
   * there and a finding quoting one cannot say which it means.
   */
  readonly nodePath: NodePath;
  readonly text: string;
  /** The nearest ancestor's declared `lang`, when one exists. */
  readonly inheritedLang: string | null;
  /** e.g. `'nav'`, `'footer'`, `'main'` — lets chrome-vs-body rules split. */
  readonly region?: string;
}

/**
 * A language declaration carried in the document head, or in the response
 * header the head duplicates.
 *
 * `source` mirrors {@link AlternateLink.source}, and for the same reason: a
 * `Content-Language` response header and a `<meta http-equiv>` assert the same
 * thing through different carriers, so folding the header into the document
 * digest is what keeps the rule that reads it `static` — adjudicable against a
 * stored bundle, with no probe lookup and no second capability.
 */
export interface HeadLanguageDeclaration {
  readonly kind: 'og-locale' | 'og-locale-alternate' | 'content-language';
  /** The value verbatim — never normalized by the collector. */
  readonly value: string;
  readonly source: 'meta' | 'header';
  /** Absent on the `header` source, which has no element to point at. */
  readonly nodePath?: NodePath;
}

/**
 * A head field whose text may be classified. Closed on purpose: the head is
 * read for the language its text is in, never audited for metadata quality,
 * and an open string would invite the second thing.
 */
export type HeadTextField =
  | 'title'
  | 'meta-description'
  | 'og:title'
  | 'og:description'
  | 'twitter:title'
  | 'twitter:description';

/**
 * One head string, sampled verbatim — the head's analogue of
 * {@link TextNodeSample}, and deliberately **not** one of them.
 *
 * A `<title>` folded into `textNodes` would be one short string among up to a
 * thousand-odd: statistically invisible to the body-dominance rules, and
 * skewing their denominators on the way past. Kept apart, it is adjudicated as
 * its own sample against its own denominator.
 */
export interface HeadTextSample {
  readonly field: HeadTextField;
  readonly text: string;
  readonly nodePath: NodePath;
}

/**
 * The document head's language surface: what it *declares* the language to be,
 * and what its own text is written in.
 *
 * Added in `schemaVersion` 2. Absent means "this collector did not look",
 * which is not the same as an empty head and must never read as `pass`.
 */
export interface HeadEvidence {
  readonly declarations: readonly HeadLanguageDeclaration[];
  readonly texts: readonly HeadTextSample[];
}

/**
 * How much of a page's body text the collector actually looked at.
 *
 * A collector caps how many text nodes it samples, so `textNodes` is a floor,
 * not a census. Without these counts nothing downstream can tell a 1500-node
 * page from a truncated 4000-node one, and every "N of M text nodes"
 * denominator quotes the cap as if it were the page — understating M and so
 * **inflating** the share the finding publishes.
 *
 * Added in `schemaVersion` 3.
 */
export interface TextSampling {
  /** Eligible text nodes the walker saw, cap or no cap. The honest `M`. */
  readonly examined: number;
  /** How many of them reached {@link DocumentEvidence.textNodes}. */
  readonly sampled: number;
  /**
   * The ceiling that bit, set **only** when the sample was truncated. Its
   * presence — not a comparison of the two counts — is how a rule asks "may I
   * still compare these pages by volume?".
   */
  readonly cappedAt?: number;
}

/** The lists of a {@link DocumentEvidence} a collector caps. */
export type CappedList =
  | 'links'
  | 'langAttributes'
  | 'alternates'
  | 'pickerOptions'
  | 'headDeclarations'
  | 'headTexts';

/** The structural digest of one document. Never the document. */
export interface DocumentEvidence {
  /**
   * `<html lang>` verbatim, or `null` when the attribute is absent. An empty
   * string means the attribute is present and empty — a different defect.
   */
  readonly htmlLang: string | null;
  /** Every *other* element carrying `lang`. Excludes `<html>` by construction. */
  readonly langAttributes: readonly LangAttribute[];
  readonly alternates: readonly AlternateLink[];
  readonly picker: PickerEvidence | null;
  readonly links: readonly LinkTarget[];
  /**
   * Body text only. The walker starts at `<body>`, so head strings are
   * structurally absent — see {@link HeadTextSample} for why that separation is
   * load-bearing rather than incidental.
   */
  readonly textNodes: readonly TextNodeSample[];
  /**
   * What {@link textNodes} is a sample *of*. Optional: absent on `schemaVersion`
   * 1 and 2 bundles. See {@link TextSampling}.
   */
  readonly textSampling?: TextSampling;
  /**
   * The lists a collector kept only in part, with the counts as
   * {@link TextSampling} states them for text; a list kept whole has no entry.
   * Optional: absent when nothing was cut, and on bundles older than
   * `schemaVersion` 8.
   */
  readonly listSampling?: Readonly<Partial<Record<CappedList, TextSampling>>>;
  /** Optional: absent on `schemaVersion` 1 bundles. See {@link HeadEvidence}. */
  readonly head?: HeadEvidence;
}

/** One page in the audited set. */
export interface PageEvidence {
  readonly id: string;
  /** Present on network evidence. */
  readonly url?: string;
  /** Present on filesystem evidence, relative to `FilesystemSource.root`. */
  readonly path?: string;
  readonly reach: PageReach;
  /** `true` when a rendered tier (a live DOM) produced this digest. */
  readonly rendered: boolean;
  readonly document: DocumentEvidence;
}

/**
 * Opt-in heavyweight payload. Carries **no content field on purpose**: rules
 * may cite an attachment, and structurally cannot read one.
 */
export interface Attachment {
  readonly id: string;
  readonly kind: 'response-body' | 'screenshot';
  readonly mediaType: string;
  readonly byteLength: number;
  readonly sha256: string;
  /** Screenshots only — the layout pass the regions were measured in. */
  readonly viewport?: ScreenshotViewport;
}

/** The geometry a screenshot's finding regions are measured against. */
export interface ScreenshotViewport {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly fullPageHeight: number;
  /** Set when a height cap was applied during capture. */
  readonly cappedAt?: number;
}

/** A rect in CSS pixels, document origin. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The complete, serializable record one audit run produced. */
export interface Evidence {
  readonly schemaVersion: number;
  readonly source: EvidenceSource;
  /** ISO 8601, from the collector's clock. */
  readonly collectedAt: string;
  readonly collector: CollectorStamp;
  readonly pages: readonly PageEvidence[];
  readonly attachments?: readonly Attachment[];
}
