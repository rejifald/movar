//
//  MovarMetrics.swift
//  Shared (App) / MovarKit
//
//  The size ladder — the only file (with MovarPalette) where a number is named.
//

import SwiftUI

/// Spacing, control heights and the few fixed shapes. Type is NOT here: it is
/// Dynamic Type roles (`.largeTitle … .caption`) used directly, never a point size.
enum MovarMetrics {

    /// The 4-pt step: 4 / 8 / 12 / 16 / 20 / 24 / 32.
    enum Space {
        static let xxs: CGFloat = 4
        static let xs: CGFloat = 8
        static let sm: CGFloat = 12
        static let md: CGFloat = 16
        static let lg: CGFloat = 20
        static let xl: CGFloat = 24
        static let xxl: CGFloat = 32
    }

    /// Control heights. iOS 32 / 44 / 50; macOS 22 / 28 (no prominent size on
    /// macOS — `prominent` equals `regular` there). List rows on macOS keep the
    /// platform default (36), so `Control.regular` is a MINIMUM for a row, not a
    /// height the list is forced to.
    enum Control {
#if os(iOS)
        static let compact: CGFloat = 32
        static let regular: CGFloat = 44
        static let prominent: CGFloat = 50
#else
        static let compact: CGFloat = 22
        static let regular: CGFloat = 28
        static let prominent: CGFloat = 28
#endif
    }

    /// The numbered-step disc.
    static let stepBadge: CGFloat = Space.xl
    /// The glyph tile on the setup card.
    static let tile: CGFloat = Space.xxl
    /// The tile's corner radius. Cards and lists use the platform's own radius.
    static let cornerTile: CGFloat = Space.xs

    static let stroke: CGFloat = 1
    static let dash: [CGFloat] = [3, 2]

    static let ghostOpacity: Double = 0.45

#if os(macOS)
    // MARK: Mac window (docs/design/host-app/mac/anatomy.md §5.0)

    /// Corner radii, smallest to largest: a control or field, a sidebar row or
    /// picture, a group box, the sidebar panel.
    enum Radius {
        static let control: CGFloat = 6
        static let row: CGFloat = 8
        static let group: CGFloat = 12
        static let sidebar: CGFloat = 16
    }

    /// The window opens at `width` × `height` and never goes below the minimums.
    enum Window {
        static let width: CGFloat = 940
        static let height: CGFloat = 640
        static let minWidth: CGFloat = 720
        static let minHeight: CGFloat = 480
    }

    /// A sheet's width; its height follows its content.
    enum Sheet {
        static let width: CGFloat = 440
        /// What a sheet leaves of its window above and below itself, so a long
        /// one scrolls inside the window instead of hanging under its edge.
        static let windowInset: CGFloat = Space.xxl * 2
    }

    /// The sidebar panel's fixed width.
    static let sidebarWidth: CGFloat = 240
    /// Clear space above the sidebar's first row, where the traffic lights sit.
    static let sidebarTopInset: CGFloat = Space.xxl + Space.sm
    /// Blur and drop of the sidebar panel's shadow where the app draws it.
    static let sidebarShadowRadius: CGFloat = 5
    static let sidebarShadowDrop: CGFloat = 2

    /// The least a group's row is tall.
    static let rowMin: CGFloat = 36
    /// A glyph in the sidebar or a row.
    static let icon: CGFloat = 16
    /// The app icon in the sidebar's first row.
    static let appIcon: CGFloat = 32
    /// The ring around a chosen picture, and its gap.
    static let ring: CGFloat = 2
    /// The visible track of the system's linear progress bar.
    static let progressTrackHeight: CGFloat = 8
    /// A row or control that cannot be used now.
    static let disabledOpacity: Double = 0.5
    /// The report lays out in two columns from this column width up. The
    /// styleguide draws the threshold at the default window's own column (644);
    /// a Mac set to always show its scroll bars gives the pane 17 pt less, so
    /// the token sits below that, or the default window would fall to one.
    static let reportTwoColumnMin: CGFloat = 620
#endif
}
