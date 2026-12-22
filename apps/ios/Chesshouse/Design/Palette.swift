// The site's colours, natively. Every value comes from Design/Generated/Theme.generated.swift,
// which scripts/export-ios.ts writes from apps/web/app/globals.css and lib/theme-config.ts: the
// palette is never retyped here. Views use these semantic colours only, never a raw hex
// (the website's rule, CLAUDE.md "Themes").
import SwiftUI
import UIKit

struct RGBA: Sendable, Equatable {
    let hex: UInt32  // 0xRRGGBB, sRGB
    let alpha: Double
    var uiColor: UIColor {
        UIColor(
            red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }
    var color: Color { Color(uiColor: uiColor) }
}

// A flat-colour board (globals.css [data-board] blocks; BOARD_VARS in theme-config.ts).
struct BoardTheme: Identifiable, Sendable {
    let id: String
    let name: String
    let squareLight: RGBA
    let squareDark: RGBA
    let highlight: RGBA  // last move, selection, drop target, the Y hint arrow
    let ink: RGBA  // legal-move dots and capture rings
    let frame: RGBA
    let frameInlay: RGBA
    let frameEdge: RGBA
}

// A piece set (PIECE_SETS in theme-config.ts). Its 12 SVGs are in the generated asset catalog
// as "<id>-<key>" (key: wK, wQ, wR, wB, wN, wP, bK, … bP); its LICENSE ships alongside.
struct PieceSetInfo: Identifiable, Sendable {
    let id: String
    let name: String
    let author: String
    let licence: String
    let licenceUrl: String
    let source: String
}

// The semantic tokens, named after the CSS variables (without "--").
enum Token: String, CaseIterable, Sendable {
    case background, foreground, card, popover, primary
    case primaryForeground = "primary-foreground"
    case secondary, muted
    case mutedForeground = "muted-foreground"
    case faintForeground = "faint-foreground"
    case destructive, success, border, input, overlay
}

extension Color {
    // A colour that follows Dark/Light (the app's appearance setting sets the colour scheme).
    static func ch(_ t: Token) -> Color {
        let dark = GeneratedTheme.dark[t.rawValue] ?? RGBA(hex: 0xFF00FF, alpha: 1)
        let light = GeneratedTheme.light[t.rawValue] ?? dark
        return Color(
            uiColor: UIColor { $0.userInterfaceStyle == .light ? light.uiColor : dark.uiColor })
    }
}

enum Boards {
    static var all: [BoardTheme] { GeneratedTheme.boards }
    static func theme(_ id: String) -> BoardTheme {
        // GeneratedTheme.boards is never empty: check-themes requires the eight boards.
        all.first { $0.id == id } ?? all.first { $0.id == GeneratedTheme.defaultBoard } ?? all[0]
    }
}

enum PieceSets {
    static var all: [PieceSetInfo] { GeneratedTheme.pieceSets }
    static func imageName(set: String, piece: String) -> String { "\(set)-\(piece)" }
}
