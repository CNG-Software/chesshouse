// A DEBUG-only screen for trying the board by hand and for BoardUITests: launch with
// `-boardHarness`. The positions and their `legal` lists are hardcoded test scaffolding (the
// real app takes `legal` from the content build); applying a move here only moves the piece in
// the FEN's placement, which is all a test needs.
#if DEBUG
    import SwiftUI

    struct BoardHarness: View {
        static var isRequested: Bool { ProcessInfo.processInfo.arguments.contains("-boardHarness") }

        enum Scene: String, CaseIterable, Identifiable {
            case start = "Start"
            case promotion = "Promotion"
            case showcase = "Arrows"
            var id: String { rawValue }
        }

        @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
        @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces
        @State private var scene = Scene.start
        @State private var fen = Self.startFen
        @State private var legal = Self.startLegal
        @State private var orientation = Side.white
        @State private var lastMove: String?
        @State private var played = "none"
        @State private var refuse = false
        @State private var flash: BoardFlash?
        @State private var shake = 0

        static let startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
        static let startLegal = [
            "a2a3", "a2a4", "b2b3", "b2b4", "c2c3", "c2c4", "d2d3", "d2d4", "e2e3", "e2e4",
            "f2f3", "f2f4", "g2g3", "g2g4", "h2h3", "h2h4", "b1a3", "b1c3", "g1f3", "g1h3",
        ]
        static let promotionFen = "3k4/4P3/8/8/8/8/8/4K3 w - - 0 1"
        static let promotionLegal = [
            "e7e8q", "e7e8r", "e7e8b", "e7e8n", "e1d1", "e1d2", "e1e2", "e1f1", "e1f2",
        ]
        static let showcaseFen = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"

        var body: some View {
            ScrollView {
                VStack(spacing: 20) {
                    Picker("Position", selection: $scene) {
                        ForEach(Scene.allCases) { Text($0.rawValue).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("harness-scene")

                    BoardView(
                        fen: fen, orientation: orientation,
                        interaction: legal.isEmpty ? .none : .play(legal: legal, onMove: apply),
                        lastMove: lastMove,
                        arrows: scene == .showcase ? Self.arrows : [],
                        highlights: scene == .showcase ? Self.highlights : [],
                        flash: flash, shake: shake)

                    HStack {
                        Text("Last move")
                            .foregroundStyle(Color.ch(.mutedForeground))
                        Spacer()
                        Text(played)
                            .accessibilityIdentifier("harness-last-move")
                    }
                    .font(.custom("Inter", size: 15))

                    controls

                    HStack(spacing: 12) {
                        MiniBoard(fen: Self.startFen, orientation: .white)
                        MiniBoard(
                            fen: Self.showcaseFen, orientation: .black,
                            arrow: Arrow(from: "g8", to: "f6", color: .Y))
                        MiniBoard(
                            fen: Self.showcaseFen, orientation: .white,
                            arrow: Arrow(from: "f3", to: "g5", color: .G))
                        MiniBoard(fen: Self.promotionFen, orientation: .white)
                    }
                    .frame(height: 76)
                }
                .padding(20)
            }
            .background(Color.ch(.background))
            .onChange(of: scene) { _, s in load(s) }
        }

        private var controls: some View {
            VStack(spacing: 10) {
                HStack {
                    button("Flip", id: "harness-flip") {
                        orientation = orientation == .white ? .black : .white
                    }
                    button("Reset", id: "harness-reset") { load(scene) }
                    button(refuse ? "Refusing" : "Accepting", id: "harness-refuse") {
                        refuse.toggle()
                    }
                }
                HStack {
                    button("Flash good", id: "harness-flash-good") {
                        flash = BoardFlash(square: lastTarget ?? "e4", good: true)
                    }
                    button("Flash bad", id: "harness-flash-bad") {
                        flash = BoardFlash(square: lastTarget ?? "e4", good: false)
                    }
                    button("Shake", id: "harness-shake") {
                        shake += 1
                        Sound.play(.wrong)
                        Haptics.play(.wrong)
                    }
                }
                HStack {
                    button(Boards.theme(boardId).name, id: "harness-board") {
                        let all = Boards.all
                        let i = all.firstIndex { $0.id == boardId } ?? 0
                        boardId = all[(i + 1) % all.count].id
                    }
                    button(
                        PieceSets.all.first { $0.id == pieceSet }?.name ?? pieceSet,
                        id: "harness-pieces"
                    ) {
                        let all = PieceSets.all
                        let i = all.firstIndex { $0.id == pieceSet } ?? 0
                        pieceSet = all[(i + 1) % all.count].id
                    }
                }
            }
        }

        private func button(_ title: String, id: String, action: @escaping () -> Void) -> some View
        {
            Button(action: action) {
                Text(title)
                    .font(.custom("Inter", size: 14).weight(.medium))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
            .tint(Color.ch(.primary))
            .accessibilityIdentifier(id)
        }

        private var lastTarget: String? { lastMove.map { String($0.dropFirst(2).prefix(2)) } }

        private func load(_ s: Scene) {
            played = "none"
            lastMove = nil
            switch s {
            case .start:
                fen = Self.startFen
                legal = Self.startLegal
            case .promotion:
                fen = Self.promotionFen
                legal = Self.promotionLegal
            case .showcase:
                fen = Self.showcaseFen
                legal = []
                lastMove = "f1c4"
            }
        }

        private func apply(_ uci: String) -> Bool {
            guard !refuse else { return false }
            played = uci
            lastMove = uci
            fen = Self.moved(fen, uci)
            legal = []
            return true
        }

        // Moves the piece in the placement and flips the side to move. Scaffolding only.
        static func moved(_ fen: String, _ uci: String) -> String {
            var placement = Placement.parse(fen)
            let from = String(uci.prefix(2))
            let to = String(uci.dropFirst(2).prefix(2))
            guard var piece = placement.removeValue(forKey: from) else { return fen }
            if uci.count == 5, let letter = uci.last {
                piece = String(piece.prefix(1)) + letter.uppercased()
            }
            placement[to] = piece
            var rows: [String] = []
            for rank in stride(from: 8, through: 1, by: -1) {
                var row = ""
                var empty = 0
                for file in 0..<8 {
                    if let p = placement[Squares.name(file: file, rank: rank)] {
                        if empty > 0 { row += String(empty) }
                        empty = 0
                        row +=
                            p.hasPrefix("w") ? p.suffix(1).uppercased() : p.suffix(1).lowercased()
                    } else {
                        empty += 1
                    }
                }
                if empty > 0 { row += String(empty) }
                rows.append(row)
            }
            let fields = fen.split(separator: " ")
            let turn = fields.count > 1 && fields[1] == "w" ? "b" : "w"
            return rows.joined(separator: "/") + " \(turn) - - 0 1"
        }

        static let arrows = [
            Arrow(from: "g8", to: "f6", color: .G),
            Arrow(from: "f8", to: "c5", color: .Y),
            Arrow(from: "f3", to: "g5", color: .R),
            Arrow(from: "d7", to: "d6", color: .B),
        ]
        static let highlights = [
            Highlight(square: "f7", color: .R),
            Highlight(square: "e5", color: .G),
            Highlight(square: "c4", color: .Y),
        ]
    }

    #Preview("Board harness") {
        BoardHarness()
    }

    #Preview("Mini boards") {
        HStack {
            MiniBoard(fen: BoardHarness.startFen, orientation: .white)
            MiniBoard(
                fen: BoardHarness.showcaseFen, orientation: .black,
                arrow: Arrow(from: "g8", to: "f6", color: .Y))
        }
        .frame(height: 120)
        .padding()
    }
#endif
