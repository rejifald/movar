//
//  AuditProbe.swift
//  Shared (App)
//
//  The HTTP tier of Movar Audit's WebView collector.
//

import Foundation
import CryptoKit

/// Movar Audit's second collector, and the app's ONLY egress.
///
/// The host screen runs under `default-src 'self'` from a `file://` URL, so the
/// React layer cannot fetch anything itself. It digests HTML and adjudicates
/// rules; every byte that leaves the device leaves through here. That is the
/// point of the arrangement — one auditable place, reviewable in one file.
///
/// This is a **conformer to an existing contract**, not its definition. The
/// wire shape it returns is the one `packages/audit/src/collect/probe.ts`
/// already emits, so the same `Evidence` — and therefore the same findings —
/// comes out of the CLI and out of this app. The network posture is
/// `docs/movar-audit.md` §6, and it is the spec rather than a later hardening
/// pass because this is pointed at real third-party websites:
///
/// - **A declared, non-browser `User-Agent`.** A site owner reading their logs
///   must be able to find out what hit them and why. Spoofing a browser UA
///   would make this bot-protection evasion — an abuse posture, and a
///   store-listing risk for an app whose entire pitch is that it behaves.
/// - **Redirect chains are walked, not delegated.** `URLSession` follows
///   redirects transparently by default, which would erase the very thing
///   `core/switch-bounces` — the rule this product exists for — is adjudicated
///   from. `urlSession(_:task:willPerformHTTPRedirection:…)` answers `nil` to
///   refuse the automatic hop, and the walk is done by hand. A chain that
///   outruns `maxHops` **or the request budget** is recorded and **marked
///   truncated**, never discarded: the most pathological chain there is, is the
///   one that rule most needs to see.
/// - **`blocked` is first-class.** A challenge interstitial answers **HTTP 200**
///   with its own `<html lang>` and body text. Digesting one would manufacture a
///   false accusation about a named company, so a challenged response yields
///   `blocked` and its body is **withheld** from the digest tier entirely.
/// - **Cold by default.** No cookie storage unless a warm run is asked for, and
///   the choice is stamped on every probe.
/// - **A hard, sequential request budget**, enforced here rather than trusted to
///   the web layer. A probe the budget cannot start at all is *refused* by name,
///   never a quietly-shortened run: an audit that silently stops fetching reads
///   as "covered everything". A budget reached **mid-redirect-chain** is not a
///   quiet stop either — the walk ends there and says so on the evidence
///   (`redirectChainTruncated`), exactly as the hop ceiling does.
/// - **Bounded answers.** A body is read up to `maxBodyBytes` (decompressed) and
///   a leg past that is `error`; `timeout` bounds each request as a whole, not
///   only its quiet spells; a redirect's body is not read at all.
/// - **A public site does not lead inside.** Every redirect target passes the
///   first URL's scheme and host check, and a chain that began at a public host
///   stops, marked truncated, before a loopback, private, link-local,
///   unique-local, unspecified or `.local` destination.
/// - **No crawling.** This fetches a URL it is handed and never discovers one.
nonisolated enum AuditProbeLimits {
    /// Identifies the tool and links to what it does (ADR §6).
    ///
    /// Hand-synced with `AUDIT_USER_AGENT` in
    /// `packages/audit/src/collect/probe.ts` — the Swift target can't import the
    /// TS package, exactly as `HostActions.feedbackURLString` cannot import `@movar/brand`.
    /// The version is the audit package's, not the app's.
    static let userAgent = "Movar-Audit/0.0.0 (+https://movar.fyi)"

    /// Ceiling the web layer cannot raise. It may ask for less; it may not ask
    /// for more, which is what makes the budget a property of the app rather
    /// than of whatever called it.
    static let maxRequestBudget = 60
    /// Matches `DEFAULT_REQUEST_BUDGET`.
    static let defaultRequestBudget = 40
    /// Matches `DEFAULT_MAX_HOPS` — hops beyond this are a pathological chain.
    static let maxHops = 10
    /// Matches `DEFAULT_TIMEOUT_MS`. The whole of one request, body included.
    static let timeout: TimeInterval = 15
    /// The most of one response body that is held, counted after decompression.
    static let maxBodyBytes = 4 * 1024 * 1024

    /// How long a walk waits to learn where a host name points.
    static let lookupTimeout: TimeInterval = 5

    /// RFC 9110 redirect statuses that carry a `Location`.
    static let redirectStatuses: Set<Int> = [301, 302, 303, 307, 308]

    /// How much of a body is scanned for challenge markers. They sit in the head.
    static let challengeScanChars = 20_000

    /// Body markers that identify a bot-challenge interstitial.
    ///
    /// Hand-synced with `CHALLENGE_BODY_MARKERS` in `probe.ts`. Deliberately
    /// body-based: `server: cloudflare` is **not** here and must never be, as a
    /// large share of the web sits behind Cloudflare while serving perfectly
    /// ordinary pages. A missed challenge costs a false finding about a named
    /// company; a false `blocked` only costs coverage — so the bar is a positive
    /// marker of the challenge itself.
    static let challengeBodyMarkers = [
        "__cf_chl",
        "cf-browser-verification",
        "challenge-platform",
        "cf_chl_opt",
        "just a moment",
        "attention required!",
        "ddos-guard",
        "checking your browser before accessing",
        "enable javascript and cookies to continue",
        "why have i been blocked",
        "g-recaptcha",
        "h-captcha",
    ]

    /// Response headers that assert a challenge outright.
    static let challengeHeaders = ["cf-mitigated", "x-ddos-guard"]
}

/// What one probe observed. Mirrors the `ProbeResult` half of `probe.ts`: the
/// facts, plus the body the digest tier needs. The web layer adds the `id`,
/// the `vantage` and the `acceptLanguage` it asked for — this side reports only
/// what the network did.
private nonisolated struct ProbeObservation {
    var status = 0
    var outcome = "error"
    /// The **first** response's headers — see `AuditProber.walk`.
    var responseHeaders: [String: String] = [:]
    var redirectChain: [[String: Any]] = []
    /// The walk stopped at a ceiling of this prober's — `maxHops`, or the
    /// request budget running out mid-chain — with the chain still going.
    /// Distinct from every other exit, which reached an end the walk actually
    /// saw. One flag for both ceilings, as `probe.ts` writes it: which of them
    /// stopped the walk is a fact about the audit, and every rule that reads
    /// this has to say the same thing about either.
    var redirectChainTruncated = false
    var finalURL: String
    var bodyHash: String?
    var body: String?

    func asReply(cookieState: String) -> [String: Any] {
        var reply: [String: Any] = [
            "status": status,
            "outcome": outcome,
            "responseHeaders": responseHeaders,
            "redirectChain": redirectChain,
            "finalUrl": finalURL,
            "cookieState": cookieState,
        ]
        if let bodyHash { reply["bodyHash"] = bodyHash }
        // Written only when true, as `omittableFields` in `probe.ts` writes it:
        // absent already IS the wire's "this chain reached its own end", and a
        // `false` on every other probe would say the same thing at the cost of a
        // field on every bundle ever stored.
        if redirectChainTruncated { reply["redirectChainTruncated"] = true }
        // A blocked response's body is the interstitial's, not the site's.
        // Handing it to the digest tier is how a false accusation gets built.
        if let body, outcome == "ok" { reply["body"] = body }
        return reply
    }
}

/// What one request came back with.
private nonisolated enum FetchResult {
    /// The body is empty for a redirect, which is not read.
    case response(HTTPURLResponse, Data)
    /// The body passed `maxBodyBytes`; none of it is kept.
    case tooLarge(HTTPURLResponse)
    case failed
}

/// The delegate of one probe's session: reads one response at a time, up to
/// the byte ceiling, and follows no redirect.
///
/// Unchecked: its state is written before a task is resumed and then only from
/// the session's serial delegate queue.
private nonisolated final class BoundedFetch: NSObject, URLSessionDataDelegate, @unchecked Sendable {

    private var response: HTTPURLResponse?
    private var body = Data()
    /// Set when this delegate ended the task itself, so the cancellation that
    /// follows is not read as a failed request.
    private var decided: FetchResult?
    private var completion: ((FetchResult) -> Void)?

    /// Take the next request. Call before resuming its task; requests on one
    /// session are strictly sequential.
    func expect(_ completion: @escaping (FetchResult) -> Void) {
        response = nil
        body = Data()
        decided = nil
        self.completion = completion
    }

    /// Refuse every automatic redirect: the walk needs the 3xx itself, to record
    /// the hop before deciding whether to follow it. The task ends here, so the
    /// redirect's body is never read.
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        if isWalked(response) {
            decided = .response(response, Data())
            task.cancel()
        }
        completionHandler(nil)
    }

    /// A redirect the walk records and, perhaps, follows.
    private func isWalked(_ response: HTTPURLResponse) -> Bool {
        AuditProbeLimits.redirectStatuses.contains(response.statusCode)
            && response.value(forHTTPHeaderField: "Location") != nil
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let http = response as? HTTPURLResponse else {
            completionHandler(.cancel)
            return
        }
        self.response = http
        if isWalked(http) {
            decided = .response(http, Data())
            completionHandler(.cancel)
            return
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard decided == nil, let response else { return }
        guard body.count + data.count <= AuditProbeLimits.maxBodyBytes else {
            decided = .tooLarge(response)
            body = Data()
            dataTask.cancel()
            return
        }
        body.append(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        let result: FetchResult
        if let decided {
            result = decided
        } else if error == nil, let response {
            result = .response(response, body)
        } else {
            result = .failed
        }
        let done = completion
        completion = nil
        body = Data()
        done?(result)
    }
}

/// Carries a name lookup's answer back from the thread that made it. Read only
/// after that thread has signalled.
private nonisolated final class LookupAnswer: @unchecked Sendable {
    var isLocal = false
}

/// Performs one probe at a time, against a per-run request budget.
nonisolated final class AuditProber: NSObject {

    /// The run the current budget belongs to. The web layer mints one id per
    /// audit; a new id starts a fresh budget.
    ///
    /// This bounds one audit's traffic against one site, which is what ADR §6
    /// asks for. It is deliberately NOT a defence against a hostile caller
    /// minting ids in a loop — there is no hostile caller here: the only code
    /// that can reach this handler is the app's own bundle, loaded from
    /// `file://` under a CSP that permits no remote script. Claiming otherwise
    /// in a comment would be the kind of overreach the ADR warns about.
    private var runId: String?
    private var spent = 0
    private var budget = AuditProbeLimits.defaultRequestBudget
    private var inFlight = false
    /// Numbers the walks, so one a newer run has claimed over changes nothing.
    private var walk = 0
    /// The request on the wire, and the runs `stopRun` has ended.
    private var current: URLSessionTask?
    private var stoppedRuns: Set<String> = []

    /// Guards the counters above. Requests are strictly sequential — never
    /// concurrent — so a second probe arriving mid-flight is refused rather
    /// than queued behind an unbounded backlog.
    private let state = DispatchQueue(label: "fyi.movar.audit.prober")

    // MARK: - Entry point

    /// Handle one `probe` message. `completion` is always called exactly once,
    /// on the main thread.
    func handle(payload: Any?, completion: @escaping ([String: Any]) -> Void) {
        guard let request = payload as? [String: Any],
            let rawURL = request["url"] as? String,
            let url = Self.auditableURL(from: rawURL)
        else {
            completion(Self.refusal("invalid-url"))
            return
        }

        let acceptLanguage = request["acceptLanguage"] as? String
        // Cold unless a warm run was explicitly asked for. A warm, logged-in
        // session silently violates the response matrix's everything-else-
        // identical requirement, so it is never the default.
        let warm = (request["cookieState"] as? String) == "warm"
        let asked = (request["budget"] as? NSNumber)?.intValue

        switch claim(runId: request["runId"] as? String, budget: asked) {
        case .refused(let reason):
            completion(Self.refusal(reason))
        case .granted(let walk):
            let run = request["runId"] as? String
            walkChain(url: url, acceptLanguage: acceptLanguage, warm: warm, run: run, walk: walk) {
                [weak self] result in
                self?.release(walk)
                // The walk ends on the session's queue; the caller is UI code.
                DispatchQueue.main.async { completion(result) }
            }
        }
    }

    // MARK: - Budget

    private enum Claim {
        case granted(walk: Int)
        case refused(String)
    }

    /// Reserve the right to start a walk: nothing probing for a run still
    /// wanted, and budget left.
    private func claim(runId incoming: String?, budget asked: Int?) -> Claim {
        state.sync {
            if let incoming, stoppedRuns.contains(incoming) { return .refused("run-stopped") }
            // A stopped run's walk may still be winding down; it holds nobody up.
            if inFlight, !(runId.map(stoppedRuns.contains) ?? false) {
                return .refused("probe-in-flight")
            }
            if incoming != runId {
                runId = incoming
                spent = 0
                budget = min(asked ?? AuditProbeLimits.defaultRequestBudget,
                             AuditProbeLimits.maxRequestBudget)
            }
            if spent >= budget { return .refused("budget-exhausted") }
            inFlight = true
            walk += 1
            return .granted(walk: walk)
        }
    }

    private func release(_ finished: Int) {
        state.sync {
            guard finished == walk else { return }
            inFlight = false
            current = nil
        }
    }

    /// End the run now probing: cancel its request and refuse its later probes.
    /// The engine cannot be stopped, so this is what stops its traffic.
    func stopRun() {
        state.sync {
            if let runId { stoppedRuns.insert(runId) }
            current?.cancel()
        }
    }

    /// Resume `task`, unless its run has been stopped.
    private func start(_ task: URLSessionTask, run: String?) -> Bool {
        state.sync {
            if let run, stoppedRuns.contains(run) { return false }
            current = task
            task.resume()
            return true
        }
    }

    /// Spend one request against the budget. `false` means the walk must stop —
    /// loudly, as a refusal the report can state, never as a quiet short walk.
    private func spendOne(_ spender: Int) -> Bool {
        state.sync {
            if spender != walk || spent >= budget { return false }
            spent += 1
            return true
        }
    }

    // MARK: - The walk

    /// Fetch `url`, then follow its `Location` chain by hand, recording every
    /// hop in order.
    private func walkChain(
        url: URL,
        acceptLanguage: String?,
        warm: Bool,
        run: String?,
        walk: Int,
        completion: @escaping ([String: Any]) -> Void
    ) {
        // A fresh session per probe. For a cold probe cookies are off entirely;
        // for a warm one the ephemeral store lives and dies with this session,
        // so cookies carry across THIS chain's hops and nothing else — matching
        // the per-probe jar in `probe.ts`.
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = AuditProbeLimits.timeout
        // The one above restarts with every byte; this one does not.
        configuration.timeoutIntervalForResource = AuditProbeLimits.timeout
        configuration.httpShouldSetCookies = warm
        configuration.httpCookieAcceptPolicy = warm ? .onlyFromMainDocumentDomain : .never
        if !warm { configuration.httpCookieStorage = nil }
        // Ask the origin for what it would send a fresh visitor, not what this
        // device happens to hold.
        configuration.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        let fetch = BoundedFetch()
        let session = URLSession(configuration: configuration, delegate: fetch, delegateQueue: nil)
        var observation = ProbeObservation(finalURL: url.absoluteString)
        // The last redirect response's headers. `probe.ts` keeps the whole
        // response as `lastResponse` for the same one use: the hop ceiling
        // resolves its outcome against the last response the walk actually got,
        // and by then that response's own frame is gone.
        var lastRedirectHeaders: [String: String] = [:]

        func finish(_ result: ProbeObservation) {
            // URLSession retains its delegate until invalidated; without this
            // every probe leaks a session.
            session.finishTasksAndInvalidate()
            completion(result.asReply(cookieState: warm ? "warm" : "cold"))
        }

        func hop(_ current: URL, seen: Set<String>, depth: Int) {
            // A chain a ceiling cut short is EVIDENCE, not an error — and this
            // walk has two ceilings, this one and the budget below, which
            // answer identically. The hops recorded so far are exactly what
            // `core/switch-bounces` — the rule this walk exists for — is
            // adjudicated from, and `adjudicableProbes` drops an `error` probe
            // before anything, capability derivation included, sees it. Calling
            // a ceiling an error spent eleven requests against a live
            // third-party site and handed that rule nothing, while a 2-hop
            // *loop* stayed fully adjudicable through the `seen` exit below.
            // `probe.ts` stopped doing that; this conforms.
            //
            // `status` is deliberately left alone on both: only the redirect
            // branch recurses, so reaching either guard means it already holds
            // the last 3xx, and a `0` would claim no response at all — false of
            // eleven of them. The honesty that `0` was standing in for moves to
            // `redirectChainTruncated`, which is what the kernel asks with, and
            // which is ONE flag for BOTH ceilings by design: the last hop's
            // `Location` names a URL nobody fetched — the one `finalURL` then
            // reports — so the rule publishes a `warn` naming the hops it did
            // see, never says where the chain lands, and never lets it settle
            // into `pass`. A reader that could tell the two ceilings apart
            // would still have to say all of that about either.
            guard depth <= AuditProbeLimits.maxHops else {
                observation.redirectChainTruncated = true
                observation.finalURL = current.absoluteString
                // A challenge asserted by that last 3xx still wins, matching
                // `resolveOutcome`, which reads the last response's headers.
                observation.outcome =
                    Self.isChallenge(headers: lastRedirectHeaders, body: nil) ? "blocked" : "ok"
                finish(observation)
                return
            }
            // Running out of budget mid-chain is the other stopping condition,
            // and it ends the walk the same way for the same reasons — the
            // chain recorded so far, the last 3xx it answered, and the flag.
            // This branch recorded `error` / `status: 0` while `probe.ts`
            // raised `RequestBudgetExhaustedError` out of the whole probe and
            // so left no observation to conform to; #500 replaced that with
            // `hops.length > 0 && spent >= budget`, which returns through the
            // same `finish(lastResponse, null, { truncated: true })` the hop
            // cap does. A chain the budget ended is precisely the fact the
            // ceiling above already had a shape for: a chain with an end this
            // probe never reached. Which ceiling stopped the walk is a
            // difference between two audits, not between two sites, and the
            // wire has never had a field for it.
            //
            // The one case `probe.ts` still throws for — a probe whose FIRST
            // request the budget cannot pay for — cannot reach here. `claim()`
            // grants only when `spent < budget` and sets `inFlight` in the same
            // serial `state` queue `spendOne()` mutates from, so no second
            // probe can spend in between (it is refused, not queued) and the
            // first `spendOne()` after a grant always succeeds. Reaching here
            // therefore means `depth >= 1`: a 3xx is already in
            // `redirectChain`, `status` already holds it, and
            // `lastRedirectHeaders` are already its headers — exactly Node's
            // `hops.length > 0`. Node's throw maps to this side's
            // `.refused("budget-exhausted")` in `claim()`, which the web layer
            // still states as a refusal.
            guard spendOne(walk) else {
                observation.redirectChainTruncated = true
                observation.finalURL = current.absoluteString
                observation.outcome =
                    Self.isChallenge(headers: lastRedirectHeaders, body: nil) ? "blocked" : "ok"
                finish(observation)
                return
            }

            var request = URLRequest(url: current)
            request.httpMethod = "GET"
            request.setValue(AuditProbeLimits.userAgent, forHTTPHeaderField: "User-Agent")
            request.setValue("text/html,application/xhtml+xml", forHTTPHeaderField: "Accept")
            if let acceptLanguage {
                request.setValue(acceptLanguage, forHTTPHeaderField: "Accept-Language")
            }

            fetch.expect { result in
                let http: HTTPURLResponse
                let data: Data?
                switch result {
                case .response(let response, let received):
                    (http, data) = (response, received)
                case .tooLarge(let response):
                    (http, data) = (response, nil)
                case .failed:
                    // An ordinary network failure — DNS, TLS, timeout, or App
                    // Transport Security refusing a plain-http hop. Recorded as
                    // `error` with the chain so far; never thrown away.
                    observation.status = 0
                    observation.outcome = "error"
                    observation.finalURL = current.absoluteString
                    finish(observation)
                    return
                }

                let headers = Self.headerRecord(http)
                // The FIRST response's headers, not the destination's.
                //
                // This is what caching semantics are about. A locale-autodetect
                // `302` at `/` is the response a shared cache stores for `/`, so
                // it is the one that must carry `Vary: Accept-Language`; the
                // `/uk/` page it points at is a fixed-locale URL that correctly
                // does not vary. Read the destination's headers instead and
                // `core/serving-vary-missing` asks about the wrong resource —
                // a bug the Node collector shipped, caught only by running it
                // against a live site.
                if observation.responseHeaders.isEmpty, observation.redirectChain.isEmpty {
                    observation.responseHeaders = headers
                }

                let location = http.value(forHTTPHeaderField: "Location")
                    .map(Self.decodeHeaderValue)
                let redirecting =
                    AuditProbeLimits.redirectStatuses.contains(http.statusCode) && location != nil

                guard redirecting, let location else {
                    // Landed. This response is the page.
                    observation.status = http.statusCode
                    observation.finalURL = current.absoluteString
                    let body = data.map { Self.decode($0, response: http) }
                    // No body here means it passed the ceiling: a leg with
                    // nothing to adjudicate, not a page that was read.
                    observation.outcome =
                        Self.isChallenge(headers: headers, body: body)
                        ? "blocked" : body == nil ? "error" : "ok"
                    if let body {
                        observation.bodyHash = Self.sha256Hex(body)
                        observation.body = body
                    }
                    finish(observation)
                    return
                }

                observation.status = http.statusCode
                observation.redirectChain.append([
                    "url": current.absoluteString,
                    "status": http.statusCode,
                    "location": location,
                ])
                lastRedirectHeaders = headers

                // A loop, or a `Location` we cannot resolve, ends the walk here:
                // the chain recorded so far IS the finding, and
                // `core/switch-bounces` reads it.
                guard let next = URL(string: location, relativeTo: current)?.absoluteURL,
                    !seen.contains(next.absoluteString)
                else {
                    // Deliberately adjudicable, NOT an error: the chain recorded
                    // so far is exactly what `core/switch-bounces` reads, and
                    // marking it `error` would make the kernel drop the evidence
                    // for the one rule this product exists for. A challenge
                    // header still wins, matching `resolveOutcome` in probe.ts.
                    observation.outcome =
                        Self.isChallenge(headers: headers, body: nil) ? "blocked" : "ok"
                    observation.finalURL = current.absoluteString
                    finish(observation)
                    return
                }

                // Only what the first URL could have been is followed.
                guard Self.auditableURL(from: next.absoluteString) != nil else {
                    observation.outcome =
                        Self.isChallenge(headers: headers, body: nil) ? "blocked" : "ok"
                    observation.finalURL = current.absoluteString
                    finish(observation)
                    return
                }
                // A host this walk will not go to: the chain has an end nobody
                // fetched, which is what `redirectChainTruncated` says.
                // A target nobody can place in time is not gone to either.
                if Self.isLocalDestination(next.host ?? "", ifUnanswered: true),
                    !Self.isLocalDestination(url.host ?? "")
                {
                    observation.redirectChainTruncated = true
                    observation.outcome =
                        Self.isChallenge(headers: headers, body: nil) ? "blocked" : "ok"
                    observation.finalURL = next.absoluteString
                    finish(observation)
                    return
                }

                var walked = seen
                walked.insert(current.absoluteString)
                hop(next, seen: walked, depth: depth + 1)
            }
            guard start(session.dataTask(with: request), run: run) else {
                finish(ProbeObservation(finalURL: current.absoluteString))
                return
            }
        }

        hop(url, seen: [], depth: 0)
    }

    // MARK: - Helpers

    /// A URL this prober is willing to fetch: absolute `http`/`https` with a
    /// host. Everything else — `file:`, custom app schemes, relative strings —
    /// is refused.
    ///
    /// Deliberately wider than `HostActions.httpsURL(from:)`, which governs
    /// handing a URL to the SYSTEM browser and is right to insist on `https`.
    /// Auditing a plain-http site is legitimate, and an `http` → `https` upgrade
    /// is itself part of the redirect chain a finding may rest on. (App
    /// Transport Security may still refuse the hop; that lands as `error`.)
    private static func auditableURL(from raw: String) -> URL? {
        guard let url = URL(string: raw),
            let scheme = url.scheme?.lowercased(),
            scheme == "https" || scheme == "http",
            let host = url.host, !host.isEmpty
        else { return nil }
        return url
    }

    /// Whether `host` names, or resolves to, a loopback, private, link-local,
    /// unique-local or unspecified address, or a `.local` name.
    ///
    /// Blocks on name resolution for up to `lookupTimeout`, then answers
    /// `ifUnanswered`, so never call it on the main thread.
    static func isLocalDestination(_ host: String, ifUnanswered: Bool = false) -> Bool {
        var name = host.lowercased()
        while name.hasSuffix(".") { name.removeLast() }
        for suffix in ["localhost", "local"] where name == suffix || name.hasSuffix("." + suffix) {
            return true
        }
        // `getaddrinfo` takes no timeout, so another thread waits on it.
        let answer = LookupAnswer()
        let answered = DispatchSemaphore(value: 0)
        DispatchQueue.global(qos: .userInitiated).async { [name] in
            answer.isLocal = resolvesLocally(name)
            answered.signal()
        }
        guard answered.wait(timeout: .now() + AuditProbeLimits.lookupTimeout) == .success else {
            return ifUnanswered
        }
        return answer.isLocal
    }

    private static func resolvesLocally(_ name: String) -> Bool {
        var hints = addrinfo()
        hints.ai_socktype = SOCK_STREAM
        var list: UnsafeMutablePointer<addrinfo>?
        // `getaddrinfo` also reads every numeric spelling of an address.
        guard getaddrinfo(name, nil, &hints, &list) == 0 else { return false }
        defer { freeaddrinfo(list) }
        var entry = list
        while let info = entry?.pointee {
            if info.ai_family == AF_INET {
                let address = info.ai_addr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
                    $0.pointee.sin_addr
                }
                if isLocalIPv4(withUnsafeBytes(of: address) { Array($0) }) { return true }
            } else if info.ai_family == AF_INET6 {
                let address = info.ai_addr.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) {
                    $0.pointee.sin6_addr
                }
                if isLocalIPv6(withUnsafeBytes(of: address) { Array($0) }) { return true }
            }
            entry = info.ai_next
        }
        return false
    }

    private static func isLocalIPv4(_ byte: [UInt8]) -> Bool {
        switch (byte[0], byte[1]) {
        case (0, _), (10, _), (127, _), (169, 254), (172, 16...31), (192, 168): return true
        case (100, 64...127): return true  // carrier and VPN networks
        default: return false
        }
    }

    private static func isLocalIPv6(_ byte: [UInt8]) -> Bool {
        // An IPv4 address carried in IPv6: mapped, or behind NAT64.
        let mapped: [UInt8] = Array(repeating: 0, count: 10) + [0xFF, 0xFF]
        let nat64: [UInt8] = [0, 0x64, 0xFF, 0x9B] + Array(repeating: 0, count: 8)
        if byte.starts(with: mapped) || byte.starts(with: nat64) {
            return isLocalIPv4(Array(byte.suffix(4)))
        }
        // `::` and `::1`.
        if byte.dropLast().allSatisfy({ $0 == 0 }), byte[15] <= 1 { return true }
        // fc00::/7 and fe80::/10.
        return byte[0] & 0xFE == 0xFC || (byte[0] == 0xFE && byte[1] & 0xC0 == 0x80)
    }

    /// A refusal the web layer can state in the report. Never a silent no-op:
    /// "no silent caps" is the rule this shape exists to keep.
    private static func refusal(_ reason: String) -> [String: Any] {
        ["outcome": "error", "refused": reason, "status": 0,
         "responseHeaders": [String: String](), "redirectChain": [[String: Any]]()]
    }

    /// Lower-cased header map, matching `headerRecord` in `probe.ts` — the
    /// kernel indexes headers by lower-case name.
    private static func headerRecord(_ response: HTTPURLResponse) -> [String: String] {
        var record: [String: String] = [:]
        for (key, value) in response.allHeaderFields {
            guard let name = key as? String else { continue }
            record[name.lowercased()] = decodeHeaderValue(String(describing: value))
        }
        return record
    }

    /// Is this response a bot-challenge interstitial rather than the site's page?
    static func isChallenge(headers: [String: String], body: String?) -> Bool {
        for name in AuditProbeLimits.challengeHeaders where headers[name] != nil {
            return true
        }
        guard let body else { return false }
        let haystack = body.prefix(AuditProbeLimits.challengeScanChars).lowercased()
        return AuditProbeLimits.challengeBodyMarkers.contains { haystack.contains($0) }
    }

    /// Decode a response body in the order `decodeDocument` in `charset.ts`
    /// settles it, so both collectors read and hash the same text: a byte-order
    /// mark, the `Content-Type` charset, a `<meta>` in the first 1024 bytes,
    /// then UTF-8. An unknown label counts as no declaration, and bytes the
    /// encoding cannot hold become replacement characters rather than costing
    /// the page its encoding.
    private static func decode(_ data: Data, response: HTTPURLResponse) -> String {
        if data.starts(with: [0xEF, 0xBB, 0xBF]) {
            return String(decoding: data.dropFirst(3), as: UTF8.self)
        }
        // `.utf16` reads the byte order off the mark and consumes it.
        let utf16 = data.starts(with: [0xFE, 0xFF]) || data.starts(with: [0xFF, 0xFE])
        let encoding = utf16
            ? .utf16
            : encoding(named: response.textEncodingName) ?? markupEncoding(data) ?? .utf8
        if encoding == .utf8 { return String(decoding: data, as: UTF8.self) }
        if let text = String(data: data, encoding: encoding) { return text }

        var lossy: NSString?
        _ = NSString.stringEncoding(
            for: data,
            encodingOptions: [
                .suggestedEncodingsKey: [encoding.rawValue],
                .useOnlySuggestedEncodingsKey: true,
                .allowLossyKey: true,
            ],
            convertedString: &lossy, usedLossyConversion: nil)
        return lossy as String? ?? String(decoding: data, as: UTF8.self)
    }

    private static func encoding(named name: String?) -> String.Encoding? {
        guard let name else { return nil }
        let cfEncoding = CFStringConvertIANACharSetNameToEncoding(name as CFString)
        guard cfEncoding != kCFStringEncodingInvalidId else { return nil }
        let encoding = String.Encoding(
            rawValue: CFStringConvertEncodingToNSStringEncoding(cfEncoding))
        // The label alone means little-endian, as TextDecoder reads it; a
        // byte-order mark is handled before this.
        if encoding == .utf16 { return .utf16LittleEndian }
        // Every browser reads both labels as windows-1252.
        return encoding == .isoLatin1 || encoding == .ascii ? .windowsCP1252 : encoding
    }

    /// The encoding the document's own `<meta charset>` or `http-equiv` names.
    /// Comments are dropped and other tags stepped over whole, so a declaration
    /// inside either is not read as one.
    private static func markupEncoding(_ data: Data) -> String.Encoding? {
        let markup = (String(data: data.prefix(1024), encoding: .isoLatin1) ?? "")
            .replacingOccurrences(
                of: "<!--[\\s\\S]*?(?:-->|$)", with: "", options: .regularExpression)
        let attributes = #"(?:"[^"]*"|'[^']*'|[^"'>])*"#
        let label = #"charset\s*=\s*["']?\s*([^\s"',;>]+)"#
        for tag in captures(of: "(<[a-z]\(attributes)>)", in: markup)
        where tag.range(of: #"^<meta[\s/]"#, options: [.regularExpression, .caseInsensitive]) != nil {
            let pragma = tag.range(
                of: #"http-equiv\s*=\s*["']?\s*content-type"#,
                options: [.regularExpression, .caseInsensitive]) != nil
            let name = captures(of: #"^<meta\#(attributes)?[\s/]\#(label)"#, in: tag).first
                ?? (pragma ? captures(of: label, in: tag).first : nil)
            guard let encoding = encoding(named: name) else { continue }
            // Markup readable as ASCII is not UTF-16, whatever it says.
            return [.utf16, .utf16LittleEndian, .utf16BigEndian].contains(encoding)
                ? .utf8 : encoding
        }
        return nil
    }

    /// The first group of every match, ignoring case.
    private static func captures(of pattern: String, in text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive)
        else { return [] }
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
            .compactMap { Range($0.range(at: 1), in: text).map { String(text[$0]) } }
    }

    /// A header sent as raw UTF-8 arrives one character per byte; read it back
    /// as UTF-8, as `decodeHeaderValue` in `charset.ts` does, or a
    /// `Location: /укр/` resolves to a URL the site never named.
    private static func decodeHeaderValue(_ value: String) -> String {
        value.data(using: .isoLatin1).flatMap { String(data: $0, encoding: .utf8) } ?? value
    }

    /// SHA-256 of the DECODED text, as lower-case hex.
    ///
    /// Hashes the decoded string's UTF-8 bytes rather than the raw response
    /// bytes, because that is what `sha256(body)` in `probe.ts` hashes. The same
    /// page collected by either runtime must produce the same body identity, or
    /// the page-dedupe key differs between the CLI and this app.
    private static func sha256Hex(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}
