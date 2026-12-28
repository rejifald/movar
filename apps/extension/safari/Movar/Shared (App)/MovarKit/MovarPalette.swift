//
//  MovarPalette.swift
//  Shared (App) / MovarKit
//
//  Semantic colours — the only file (with MovarMetrics) where a colour is named.
//

import SwiftUI

#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// Colours by ROLE. Every screen asks for `MovarPalette.brandText`, never for a
/// hex or a system colour, so a role can move without a screen noticing.
///
/// The two platforms fill the roles differently. The iPhone keeps system
/// colours for surfaces and text, so it tracks the system's grouped list. The
/// Mac window is drawn in the Stone neutrals of the Mac styleguide
/// (`docs/design/host-app/mac/anatomy.md` §5.0), each a light and a dark value,
/// because the window is the app's own drawing there and not a system list.
enum MovarPalette {

    // MARK: Surfaces

    /// The page behind grouped lists; on the Mac the window's ground (`window`).
    static let background: Color = {
#if os(iOS)
        Color(UIColor.systemGroupedBackground)
#else
        dynamic(light: 0xF5F5F4, dark: 0x1C1917)
#endif
    }()

    /// A row's own surface, one step above `background`; on the Mac a group box (`group`).
    static let row: Color = {
#if os(iOS)
        Color(UIColor.secondarySystemGroupedBackground)
#else
        dynamic(light: 0xFFFFFF, dark: 0x292524)
#endif
    }()

    // MARK: Text and lines

    static let label: Color = {
#if os(iOS)
        Color(UIColor.label)
#else
        dynamic(light: 0x1C1917, dark: 0xFAFAF9)
#endif
    }()

    static let secondaryLabel: Color = {
#if os(iOS)
        Color(UIColor.secondaryLabel)
#else
        dynamic(light: 0x57534E, dark: 0xA8A29E)
#endif
    }()

    static let separator: Color = {
#if os(iOS)
        Color(UIColor.separator)
#else
        dynamic(light: 0xE7E5E4, dark: 0x44403C)
#endif
    }()

    // MARK: Brand

    /// `@movar/theme`'s `--accent` — a FILL (buttons, dots, glyph tiles), never
    /// body text. Forest 800 (`#166534`) light, Forest 700 (`#15803d`) dark: the
    /// deeper green scores 2.45:1 against a near-black surface and a control needs
    /// 3, so dark keeps the lighter one. `onBrand` (white) clears 4.5:1 on both.
    static let brandFill: Color = {
#if os(iOS)
        Color(
            UIColor { trait in
                trait.userInterfaceStyle == .dark
                    ? UIColor(red: 21.0 / 255.0, green: 128.0 / 255.0, blue: 61.0 / 255.0, alpha: 1)
                    : UIColor(red: 22.0 / 255.0, green: 101.0 / 255.0, blue: 52.0 / 255.0, alpha: 1)
            })
#else
        dynamic(light: 0x166534, dark: 0x15803D)
#endif
    }()

    /// Brand-coloured TEXT and glyphs: `@movar/theme`'s `accent-text`,
    /// `#166534` light / `#86efac` dark. Forest 700 itself is too thin on a
    /// near-black surface at text sizes.
    static let brandText: Color = {
#if os(iOS)
        Color(
            UIColor { trait in
                trait.userInterfaceStyle == .dark
                    ? UIColor(red: 134.0 / 255.0, green: 239.0 / 255.0, blue: 172.0 / 255.0, alpha: 1)
                    : UIColor(red: 22.0 / 255.0, green: 101.0 / 255.0, blue: 52.0 / 255.0, alpha: 1)
            })
#else
        dynamic(light: 0x166534, dark: 0x86EFAC)
#endif
    }()

    /// A secondary action's body: `brandFill` at 12%.
    static let brandTint: Color = brandFill.opacity(tintOpacity)

    /// Content drawn ON a `brandFill` surface.
    static let onBrand: Color = Color.white

    // MARK: Status

    /// Errors and the «fail» verdict.
    static let danger: Color = {
#if os(iOS)
        Color(UIColor.systemRed)
#else
        dynamic(light: 0xB91C1C, dark: 0xF87171)
#endif
    }()

    static let dangerTint: Color = danger.opacity(tintOpacity)

    /// Something needs the reader: on the Mac, the extension being off.
    static let warning: Color = {
#if os(iOS)
        Color(UIColor.systemOrange)
#else
        dynamic(light: 0x92400E, dark: 0xFBBF24)
#endif
    }()

    /// The neutral badge fill (the «warn» verdict, which is a word, not a hue).
    static let neutralTint: Color = secondaryLabel.opacity(tintOpacity)

    private static let tintOpacity: Double = 0.12

#if os(macOS)
    // MARK: Mac window

    /// The floating sidebar panel, where the app draws it (macOS 12 to 15).
    static let sidebar: Color = dynamic(light: 0xFAFAF9, dark: 0x292524)

    /// The selected surface inside a group (a picture's chosen bar). A neutral:
    /// the accent is kept for state.
    static let selection: Color = dynamic(light: 0xE7E5E4, dark: 0x3D3835)

    /// The selected sidebar row: `selection` as a veil of `label`, not a solid.
    /// Over the flat `sidebar` fill it lands on the same colour; over the
    /// system's glass (macOS 26 and later), whose tone the app does not choose,
    /// a solid `selection` can match the panel and vanish.
    static let sidebarSelection: Color = dynamic(
        light: 0x1C1917, lightAlpha: 0.085, dark: 0xFAFAF9, darkAlpha: 0.09)

    /// The band behind a notice.
    static let warningTint: Color = dynamic(light: 0xFEF3C7, dark: 0x422006)

    /// The hairline ring around the sidebar panel (`shadow-sidebar`, first layer).
    static let sidebarOutline: Color = dynamic(
        light: 0x1C1917, lightAlpha: 0.06, dark: 0xFAFAF9, darkAlpha: 0.08)

    /// The soft shadow under the sidebar panel (`shadow-sidebar`, second layer).
    static let sidebarShadow: Color = dynamic(
        light: 0x1C1917, lightAlpha: 0.08, dark: 0x000000, darkAlpha: 0.4)

    /// One colour with a light and a dark value, resolved by the view's appearance.
    private static func dynamic(
        light: UInt32, lightAlpha: CGFloat = 1, dark: UInt32, darkAlpha: CGFloat = 1
    ) -> Color {
        Color(
            NSColor(name: nil) { appearance in
                appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                    ? srgb(dark, alpha: darkAlpha)
                    : srgb(light, alpha: lightAlpha)
            })
    }

    private static func srgb(_ hex: UInt32, alpha: CGFloat) -> NSColor {
        NSColor(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: alpha)
    }
#endif
}
