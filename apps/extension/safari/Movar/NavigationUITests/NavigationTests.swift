//
//  NavigationTests.swift
//  MovarNavigationUITests
//
//  The iPhone app has a bottom bar, and every section behind it opens.
//
//  The archive job proves only that the app compiles, so a change could drop the
//  bar, or a screen behind it, with every check green. `scripts/test-ios-navigation.sh`
//  runs this on a throwaway iPhone simulator, in CI and locally.
//
//  iPhone only: on iPad the system draws the same tabs at the top.
//

import XCTest

final class NavigationTests: XCTestCase {

    /// Rows are found by accessibility identifier (set in `HomeTabs.swift`) and
    /// tabs by position, because every label is localized.
    private enum Tab: Int, CaseIterable {
        case audit
        case settings
    }

    private let settingsRows = [
        "settings.priority",
        "settings.skippedSites",
        "settings.hideContent",
        "settings.safariHelp",
        "settings.about",
    ]

    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments += ["-AppleLanguages", "(uk)", "-AppleLocale", "uk_UA"]
        app.launch()
    }

    func testBottomBarIsAtTheBottomWithBothTabs() {
        let bar = app.tabBars.firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 60), "the app has no bottom bar")
        XCTAssertEqual(bar.buttons.count, Tab.allCases.count, "the bottom bar lost or gained a tab")
        XCTAssertGreaterThan(
            bar.frame.midY, app.frame.height * 0.8, "the bar is not at the bottom of the screen")
        XCTAssertTrue(tab(.audit).isSelected, "the app must open on Audit")
    }

    func testEverySectionOpensAndKeepsTheBottomBar() {
        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 60), "the app has no bottom bar")

        open(.settings)
        for id in settingsRows { assertOpens(id) }

        open(.audit)
        assertOpens("audit.about")
    }

    // MARK: - Steps

    private func tab(_ tab: Tab) -> XCUIElement {
        app.tabBars.firstMatch.buttons.element(boundBy: tab.rawValue)
    }

    private func open(_ target: Tab) {
        tab(target).tap()
        XCTAssertTrue(tab(target).isSelected, "tapping the \(target) tab did not select it")
    }

    /// Tap the row, see its screen with the bar still there, and come back.
    private func assertOpens(_ id: String) {
        let row = app.descendants(matching: .any).matching(identifier: id).firstMatch
        var swipes = 0
        while !(appears(row, within: 2) && row.isHittable) {
            XCTAssertLessThan(swipes, 5, "row \(id) is missing")
            app.swipeUp()
            swipes += 1
        }
        let root = app.navigationBars.firstMatch.identifier
        row.tap()

        // The row's own screen has its own title in the navigation bar.
        let pushed = app.navigationBars.matching(NSPredicate(format: "identifier != %@", root)).firstMatch
        XCTAssertTrue(appears(pushed, within: 10), "row \(id) opened nothing")
        XCTAssertTrue(app.tabBars.firstMatch.isHittable, "\(id) hides the bottom bar")

        pushed.buttons.firstMatch.tap()
        XCTAssertTrue(appears(app.navigationBars[root], within: 10), "no way back from \(id)")
    }

    /// `waitForExistence` takes a second even for an element already there.
    private func appears(_ element: XCUIElement, within seconds: TimeInterval) -> Bool {
        element.exists || element.waitForExistence(timeout: seconds)
    }
}
