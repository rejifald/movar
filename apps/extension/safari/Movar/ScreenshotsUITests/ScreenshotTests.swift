//
//  ScreenshotTests.swift
//  MovarScreenshotsUITests
//
//  Capture the macOS host app's App Store screenshots from the app that ships.
//
//  WHY A UI-TEST TARGET AND NOT A SCRIPT. `capture-host-app-screenshots.mts`
//  drives the iOS simulator with `simctl`, which can boot, launch and
//  screenshot but cannot TAP — so its two host-app scenes are an operator's
//  manual step, and it says so. macOS has no `simctl` at all, and the obvious
//  substitutes do not work from an automation context: `screencapture -R`
//  photographs whatever Space the display is showing (the app's window is
//  routinely not on it, and you get wallpaper at the exact right size, which
//  looks like success), and `screencapture -l<windowid>` is refused outright
//  with "could not create image from window". A UI test runs inside the app's
//  own session, so `XCUIElement.screenshot()` returns the window's real
//  pixels and needs no Accessibility grant, no Space juggling, and no human.
//
//  SIZE. The Mac App Store accepts 1280x800, 1440x900, 2560x1600 and
//  2880x1800 — all 16:10, and the app's default window (940x668pt) is none of
//  them. `XCUIScreenshot` renders at the display's native scale, so on a 2x
//  Retina display a window resized to 1280x800 POINTS comes out at exactly
//  2560x1600 pixels. `resize(_:to:)` below drags the window's bottom-right
//  corner by the measured difference rather than assuming a starting size, so
//  it lands on the target whatever the window was restored to.
//
//  The run FAILS rather than writing an off-size image: a screenshot that is
//  quietly the wrong size is rejected by App Store Connect long after the fact,
//  which is precisely the sort of late, quiet failure this repo gates against.
//
//  Locale comes from the MOVAR_SHOT_LOCALE environment variable and is passed
//  to the app as `-AppleLanguages`, so one scheme captures both listings.
//  `scripts/capture-macos-screenshots.mts` runs it once per locale and lifts
//  the attachments out of the .xcresult bundle.
//

import XCTest

final class ScreenshotTests: XCTestCase {
    /// Window size in POINTS. At 2x this is 2560x1600 — an accepted Mac App
    /// Store size. Keep it 16:10 or App Store Connect will reject the upload.
    private let targetSize = CGSize(width: 1280, height: 800)

    /// Pixel sizes the Mac App Store accepts, to check the shot before it ships.
    private let allowedPixelSizes: Set<[Int]> = [
        [1280, 800], [1440, 900], [2560, 1600], [2880, 1800],
    ]

    override func setUpWithError() throws {
        continueAfterFailure = false

        // macOS turns itself dark in the evening, and the committed set is light.
        // Capturing the other one produces a listing that is half and half — which
        // is exactly what happened the first time this ran after sunset. There is
        // no reliable way to pin an app's appearance from the outside:
        // `-AppleInterfaceStyle` in NSArgumentDomain is ignored here (tried; the app
        // came up dark regardless), so the honest move is to refuse rather than mix.
        let wantDark = ProcessInfo.processInfo.environment["MOVAR_SHOT_APPEARANCE"] == "Dark"
        let systemIsDark = UserDefaults.standard.string(forKey: "AppleInterfaceStyle") == "Dark"
        let want = wantDark ? "dark" : "light"
        let have = systemIsDark ? "dark" : "light"
        try XCTSkipIf(
            systemIsDark != wantDark,
            "The system is in \(have) mode but this run wants \(want); capturing now would "
                + "leave the listing with a mixed set. Switch the appearance in System "
                + "Settings, or set MOVAR_SHOT_APPEARANCE=\(systemIsDark ? "Dark" : "Light").",
        )
    }

    func testCaptureStoreScreenshots() throws {
        let locale = ProcessInfo.processInfo.environment["MOVAR_SHOT_LOCALE"] ?? "en"

        let app = XCUIApplication()
        // `-AppleLanguages` as a launch argument lands in NSArgumentDomain,
        // which wins over the user's own setting for this process only — the
        // machine's language is left alone.
        app.launchArguments += ["-AppleLanguages", "(\(locale))", "-AppleLocale", locale]
        app.launch()

        let window = app.windows.firstMatch
        XCTAssertTrue(window.waitForExistence(timeout: 30), "the app never showed a window")

        // The resize is a real mouse drag, which goes to whatever window is on
        // top at that point, so bring the app forward first. It is not always
        // enough: another app's window can stay on top, and XCUITest then logs
        // it as an "interrupting element".
        app.activate()
        Thread.sleep(forTimeInterval: 1)

        resize(window, to: targetSize)

        // The sidebar rows carry accessibility IDENTIFIERS (set in
        // `MacSidebarShell`), because their labels are localized: a label lookup
        // would pass in one locale and fail in the other, which is the whole
        // reason this test runs twice.
        //
        // The Audit pane is the «Новий аудит» form, deliberately NOT run: a run's
        // results come from actually fetching a site, and a screenshot test that
        // needs the network fails on a plane. A finished report stays an
        // operator's step, the same bargain `capture-host-app-screenshots.mts`
        // documents for iOS.
        let scenes: [(name: String, rowID: String)] = [
            ("01-audit", "sidebar.newAudit"),
            ("02-settings", "sidebar.priority"),
            ("03-about", "sidebar.about"),
        ]
        for scene in scenes {
            let row = app.descendants(matching: .any)
                .matching(identifier: scene.rowID).firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 10), "sidebar row \(scene.rowID) never appeared")
            row.click()

            // Let the pane settle before the shutter: SwiftUI swaps the detail
            // view a frame after the click, and a screenshot taken into that
            // gap catches the OUTGOING pane — a wrong picture that still has
            // the right dimensions and so passes every other check here.
            Thread.sleep(forTimeInterval: 1.5)

            capture(window, named: "\(locale)-\(scene.name)")
        }
    }

    /// Drag the window's bottom-right corner by the difference between where it
    /// is and where it needs to be. Measured rather than assumed: macOS restores
    /// a window's frame across launches, so the starting size is not knowable
    /// from the storyboard's `contentRect`.
    ///
    /// Three traps, all measured on macOS 27 / Xcode 27.2:
    /// - It must be `click(forDuration:thenDragTo:...)`. `press(forDuration:thenDragTo:)`
    ///   is the touch-style gesture: XCUITest logs "Synthesize event" and the
    ///   window does not change by a single point.
    /// - A drag lands short of what it asked for, because the window server eats
    ///   the first points of the gesture before the resize starts. An instant
    ///   drag loses 2-5pt and varies run to run; a `.slow` drag loses a steady
    ///   1pt. So drags are slow, and each one asks for the remaining distance
    ///   plus the shortfall the last big drag measured.
    /// - A drag of only a few points is sometimes dropped altogether, so a small
    ///   remainder is never dragged directly: the window first backs off by
    ///   `approach` points, and the final correction is a big drag again.
    private func resize(_ window: XCUIElement, to size: CGSize) {
        let approach: CGFloat = 20
        // Measured: a slow drag from rest lands exactly 1pt short, every time.
        var slip = CGVector(dx: 1, dy: 1)

        func drag(by ask: CGVector) {
            let frame = window.frame
            // 1pt inside the corner: the frame's own edge is outside the window.
            let corner = window.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: frame.width - 1, dy: frame.height - 1))
            corner.click(
                forDuration: 0.3,
                thenDragTo: corner.withOffset(ask),
                withVelocity: .slow,
                thenHoldForDuration: 0.3
            )
            Thread.sleep(forTimeInterval: 1.5)

            let moved = window.frame
            NSLog("resize: asked %.0f,%.0f, now %.0fx%.0f", ask.dx, ask.dy, moved.width, moved.height)
            if abs(ask.dx) >= approach { slip.dx = max(0, abs(ask.dx) - abs(moved.width - frame.width)) }
            if abs(ask.dy) >= approach { slip.dy = max(0, abs(ask.dy) - abs(moved.height - frame.height)) }
        }

        for _ in 0..<20 {
            let frame = window.frame
            let dx = size.width - frame.width
            let dy = size.height - frame.height
            if abs(dx) < 0.5, abs(dy) < 0.5 { break }

            if abs(dx) < approach, abs(dy) < approach {
                drag(by: CGVector(dx: -approach, dy: -approach))
                continue
            }
            drag(by: CGVector(
                dx: abs(dx) < 0.5 ? 0 : dx + (dx > 0 ? slip.dx : -slip.dx),
                dy: abs(dy) < 0.5 ? 0 : dy + (dy > 0 ? slip.dy : -slip.dy)
            ))
        }

        let frame = window.frame
        let hint = "Check the log above for an \"interrupting element\": another app's window over "
            + "this one takes the drag instead."
        XCTAssertEqual(frame.width, size.width, accuracy: 0.5, "window did not reach the target width. \(hint)")
        XCTAssertEqual(frame.height, size.height, accuracy: 0.5, "window did not reach the target height. \(hint)")
    }

    /// Screenshot the window and attach it, refusing any size the App Store
    /// would reject.
    private func capture(_ window: XCUIElement, named name: String) {
        let screenshot = window.screenshot()

        guard let image = NSBitmapImageRep(data: screenshot.pngRepresentation) else {
            XCTFail("\(name): the screenshot did not decode as a PNG")
            return
        }
        let pixels = [image.pixelsWide, image.pixelsHigh]
        XCTAssertTrue(
            allowedPixelSizes.contains(pixels),
            """
            \(name): captured \(pixels[0])x\(pixels[1]), which the Mac App Store does not accept. \
            Expected one of \(allowedPixelSizes.map { "\($0[0])x\($0[1])" }.sorted().joined(separator: ", ")). \
            A non-Retina display halves the pixel size — capture on a 2x display.
            """
        )

        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
