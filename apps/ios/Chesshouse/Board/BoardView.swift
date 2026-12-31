// The board: the app's one custom-drawn surface, the twin of the site's components/board/
// board.tsx inside lazy-board.tsx's BoardFrame. Tap or drag to move, legal-move hints for the
// selected piece, a promotion picker, the lesson's arrows and highlights, and the drill's
// flash and shake. Legality is only ever `legal.contains(uci)`: the content build computed
// `legal` with chess.js, and the screen decides whether a legal move is also the right one
// (onMove returns false to refuse it).
import SwiftUI

struct BoardView: View {
    let fen: String
    let orientation: Side
    let interaction: BoardInteraction
    let lastMove: String?
    let arrows: [Arrow]
    let highlights: [Highlight]
    let flash: BoardFlash?
    let shake: Int

    init(
        fen: String, orientation: Side, interaction: BoardInteraction = .none,
        lastMove: String? = nil, arrows: [Arrow] = [], highlights: [Highlight] = [],
        flash: BoardFlash? = nil, shake: Int = 0
    ) {
        self.fen = fen
        self.orientation = orientation
        self.interaction = interaction
        self.lastMove = lastMove
        self.arrows = arrows
        self.highlights = highlights
        self.flash = flash
        self.shake = shake
        let items = PieceItem.initial(fen)
        _pieces = State(initialValue: items)
        _nextId = State(initialValue: items.count)
        _shownFen = State(initialValue: fen)
    }

    @AppStorage("board") private var boardId = GeneratedTheme.defaultBoard
    @AppStorage("pieces") private var pieceSet = GeneratedTheme.defaultPieces
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    // The pieces on screen, with stable identities so a move slides the piece that moved.
    @State private var pieces: [PieceItem]
    @State private var nextId: Int
    @State private var shownFen: String  // the FEN `pieces` was last reconciled with
    @State private var selected: String?
    @State private var drag: DragState?
    @State private var promotion: PendingPromotion?
    @State private var flashShown: BoardFlash?
    @State private var flashOpacity: Double = 0

    static let rim: CGFloat = BoardFrame.rim

    var body: some View {
        let theme = Boards.theme(boardId)
        GeometryReader { geo in
            let total = min(geo.size.width, geo.size.height)
            let side = max(total - 2 * Self.rim, 0)
            ZStack {
                BoardFrame(theme: theme)
                surface(theme, side: side)
                    .frame(width: side, height: side)
            }
            .frame(width: total, height: total)
            .position(x: geo.size.width / 2, y: geo.size.height / 2)
        }
        .aspectRatio(1, contentMode: .fit)
        // A wrong move: a quick sideways shake (the site's 160ms `shake` keyframes, a touch
        // wider for a phone). Reduced motion never changes the trigger, so it never runs.
        .keyframeAnimator(initialValue: 0.0, trigger: reduceMotion ? 0 : shake) { view, x in
            view.offset(x: x)
        } keyframes: { _ in
            KeyframeTrack {
                LinearKeyframe(-6, duration: 0.045)
                LinearKeyframe(6, duration: 0.09)
                LinearKeyframe(-3, duration: 0.06)
                LinearKeyframe(0, duration: 0.045)
            }
        }
        .onChange(of: fen) { old, new in positionChanged(from: old, to: new) }
        .task(id: flash?.id) { await runFlash() }
    }

    // MARK: - Surface

    private func surface(_ theme: BoardTheme, side: CGFloat) -> some View {
        let square = side / 8
        let placement = Placement.parse(fen)
        let focus = drag?.active == true ? drag?.from : selected
        let targets = focus.map { targetSquares(from: $0) } ?? []
        return ZStack(alignment: .topLeading) {
            squares(theme, square: square, placement: placement, targets: targets)
                .clipShape(RoundedRectangle(cornerRadius: 4))
            Canvas { context, _ in
                drawMarks(
                    context, theme: theme, square: square, placement: placement, targets: targets)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            piecesLayer(square: square)
            Canvas { context, _ in
                ArrowShape.draw(
                    arrows, in: context, square: square, orientation: orientation, theme: theme,
                    style: ArrowShape.board)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            if let promotion {
                PromotionPicker(
                    promotion: promotion, pieceSet: pieceSet, theme: theme,
                    choose: { choosePromotion($0) }, cancel: { self.promotion = nil })
            }
        }
        .frame(width: side, height: side)
        .contentShape(Rectangle())
        .gesture(boardGesture(side: side), including: isInteractive ? .all : .subviews)
        .accessibilityElement(children: .contain)
    }

    // The 64 squares as views: each is the VoiceOver element for its square and carries the
    // square tints (last move, selection, flash).
    private func squares(
        _ theme: BoardTheme, square: CGFloat, placement: [String: String], targets: Set<String>
    ) -> some View {
        VStack(spacing: 0) {
            ForEach(0..<8, id: \.self) { y in
                HStack(spacing: 0) {
                    ForEach(0..<8, id: \.self) { x in
                        let name = Squares.at(x: x, y: y, orientation)
                        squareView(
                            name, light: Squares.isLight(x: x, y: y), theme: theme,
                            piece: placement[name], isTarget: targets.contains(name)
                        )
                        .frame(width: square, height: square)
                    }
                }
            }
        }
    }

    private func squareView(
        _ name: String, light: Bool, theme: BoardTheme, piece: String?, isTarget: Bool
    ) -> some View {
        let base = light ? theme.squareLight.color : theme.squareDark.color
        return Rectangle()
            .fill(base)
            .overlay { Rectangle().fill(tint(name, theme: theme)) }
            .overlay {
                if let f = flashShown, f.square == name {
                    // The site mixes success 60% / destructive 65% over the square.
                    Rectangle()
                        .fill(
                            f.good
                                ? Color.ch(.success).opacity(0.6)
                                : Color.ch(.destructive).opacity(0.65)
                        )
                        .opacity(flashOpacity)
                }
            }
            .accessibilityElement()
            .accessibilityLabel("\(name), \(piece.map(Placement.spoken) ?? "empty")")
            .accessibilityValue(isTarget ? "legal move" : "")
            .accessibilityIdentifier("square-\(name)")
            .accessibilityAddTraits(
                selected == name ? [.isButton, .isSelected] : isInteractive ? .isButton : []
            )
            .accessibilityAction { tap(name) }
    }

    // The board highlight mixed with transparency, as the site's color-mix(): last move from
    // 28%, to 40%, the selected piece 55%.
    private func tint(_ name: String, theme: BoardTheme) -> Color {
        let h = theme.highlight.color
        let dragFrom = drag?.active == true ? drag?.from : nil
        if name == selected || name == dragFrom { return h.opacity(0.55) }
        if let m = lastMove, m.count >= 4 {
            if name == String(m.prefix(2)) { return h.opacity(0.28) }
            if name == String(m.dropFirst(2).prefix(2)) { return h.opacity(0.4) }
        }
        return .clear
    }

    // Coordinates, lesson highlights, the drop target and the legal-move hints.
    private func drawMarks(
        _ context: GraphicsContext, theme: BoardTheme, square: CGFloat,
        placement: [String: String], targets: Set<String>
    ) {
        func rect(_ name: String) -> CGRect? {
            guard let c = Squares.cell(name, orientation) else { return nil }
            return CGRect(
                x: CGFloat(c.x) * square, y: CGFloat(c.y) * square, width: square, height: square)
        }

        BoardCoordinates.draw(in: context, square: square, orientation: orientation, theme: theme)

        // Lesson highlights: an inset 4pt ring (Y in the board's highlight at 90%).
        let ring: CGFloat = max(3, min(4, square * 0.07))
        for h in highlights {
            guard let r = rect(h.square) else { continue }
            let color =
                h.color == .Y
                ? theme.highlight.color.opacity(0.9) : BoardColors.arrow(h.color, theme: theme)
            context.stroke(
                Path(r.insetBy(dx: ring / 2, dy: ring / 2)), with: .color(color), lineWidth: ring)
        }

        // While dragging, the square under the finger gets the drop ring (highlight 80%).
        if let d = drag, d.active, let over = d.over, over != d.from, let r = rect(over) {
            context.stroke(
                Path(r.insetBy(dx: ring / 2, dy: ring / 2)),
                with: .color(theme.highlight.color.opacity(0.8)), lineWidth: ring)
        }

        // Legal-move hints in the board's ink: a dot on an empty square, a ring round a capture.
        let ink = theme.ink.color
        for t in targets {
            guard let r = rect(t) else { continue }
            if placement[t] != nil {
                let w = square * 0.08
                let inset = square * 0.04 + w / 2
                context.stroke(
                    Path(ellipseIn: r.insetBy(dx: inset, dy: inset)), with: .color(ink),
                    lineWidth: w)
            } else {
                let d = square * 0.26
                context.fill(
                    Path(
                        ellipseIn: CGRect(x: r.midX - d / 2, y: r.midY - d / 2, width: d, height: d)
                    ),
                    with: .color(ink))
            }
        }
    }

    // MARK: - Pieces

    private func piecesLayer(square: CGFloat) -> some View {
        let active = drag?.active == true ? drag : nil
        return ZStack(alignment: .topLeading) {
            // The dragged piece leaves a faint ghost on its square (react-chessboard's 50%).
            if let d = active, let ghost = pieces.first(where: { $0.square == d.from }) {
                PieceArt.image(set: pieceSet, piece: ghost.piece)
                    .frame(width: square, height: square)
                    .opacity(0.5)
                    .position(Squares.center(d.from, orientation, size: square))
                    .transition(.identity)
            }
            ForEach(pieces) { item in
                let lifted = active.map { $0.from == item.square } ?? false
                PieceArt.image(set: pieceSet, piece: item.piece)
                    .frame(width: square, height: square)
                    .scaleEffect(lifted ? 1.2 : 1)
                    .position(
                        lifted
                            ? liftedPoint(active!.location, square: square)
                            : Squares.center(item.square, orientation, size: square)
                    )
                    .zIndex(lifted ? 2 : 1)
                    .transition(.opacity)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // A dragged piece sits a little above the finger, so the finger doesn't hide it.
    private func liftedPoint(_ p: CGPoint, square: CGFloat) -> CGPoint {
        CGPoint(x: p.x, y: p.y - square * 0.3)
    }

    // A new position: slide the pieces that moved, fade captures, make the wooden sound.
    private func positionChanged(from old: String, to new: String) {
        selected = nil
        drag = nil
        promotion = nil
        let placement = Placement.parse(new)
        let animation: Animation? = reduceMotion ? nil : .easeInOut(duration: 0.2)
        withAnimation(animation) {
            pieces = PieceItem.reconcile(pieces, with: placement, nextId: &nextId)
        }
        shownFen = new
        Sound.play(Placement.count(new) < Placement.count(old) ? .capture : .move)
    }

    // MARK: - Interaction

    private var isInteractive: Bool {
        if case .play = interaction { return true }
        return false
    }

    private var legal: [String] {
        if case .play(let legal, _) = interaction { return legal }
        return []
    }

    private func isMovable(_ square: String) -> Bool { legal.contains { $0.hasPrefix(square) } }

    private func targetSquares(from square: String) -> Set<String> {
        Set(
            legal.filter { $0.hasPrefix(square) && $0.count >= 4 }.map {
                String($0.dropFirst(2).prefix(2))
            })
    }

    private func boardGesture(side: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0, coordinateSpace: .local)
            .onChanged { value in
                guard promotion == nil else { return }
                if drag == nil {
                    guard let from = Squares.at(point: value.startLocation, side: side, orientation)
                    else {
                        return
                    }
                    drag = DragState(from: from, location: value.location, movable: isMovable(from))
                }
                guard var d = drag else { return }
                if !d.active, d.movable,
                    hypot(value.translation.width, value.translation.height) > 6
                {
                    d.active = true
                    if selected != d.from { selected = nil }
                }
                if d.active {
                    d.location = value.location
                    d.over = Squares.at(point: value.location, side: side, orientation)
                }
                drag = d
            }
            .onEnded { value in
                guard let d = drag else { return }
                guard d.active else {
                    drag = nil
                    tap(d.from)
                    return
                }
                let to = Squares.at(point: value.location, side: side, orientation)
                if let to, to != d.from, targetSquares(from: d.from).contains(to) {
                    drop(from: d.from, to: to)
                } else {
                    // Dropped back on its own square: keep it selected, as a tap would.
                    selected = to == d.from ? d.from : nil
                    snapBack()
                }
            }
    }

    private func tap(_ square: String) {
        guard isInteractive, promotion == nil else { return }
        if let from = selected, targetSquares(from: from).contains(square) {
            selected = nil
            _ = attempt(from: from, to: square)
        } else if isMovable(square) {
            selected = square == selected ? nil : square
        } else {
            selected = nil
        }
    }

    private func drop(from: String, to: String) {
        let fenAtDrop = fen
        selected = nil
        switch attempt(from: from, to: to) {
        case .accepted:
            // The piece is already under the finger: put it on its square without sliding it
            // there again. The new FEN then only animates what else moved (castling's rook).
            var t = Transaction()
            t.disablesAnimations = true
            withTransaction(t) {
                if let i = pieces.firstIndex(where: { $0.square == from }) { pieces[i].square = to }
                drag = nil
            }
            // A screen that accepts a move but doesn't change the FEN gets its pieces back.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                if shownFen == fenAtDrop {
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.15)) {
                        pieces = PieceItem.reconcile(
                            pieces, with: Placement.parse(shownFen), nextId: &nextId)
                    }
                }
            }
        case .refused, .illegal, .pending:
            snapBack()
        }
    }

    private func snapBack() {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) { drag = nil }
    }

    private enum Attempt { case accepted, refused, illegal, pending }

    private func attempt(from: String, to: String) -> Attempt {
        guard case .play(let legal, let onMove) = interaction else { return .illegal }
        let base = from + to
        let matches = legal.filter { $0.hasPrefix(base) }
        guard !matches.isEmpty else { return .illegal }
        let letters = matches.compactMap { $0.count == 5 ? $0.last : nil }
        if !letters.isEmpty {
            let color = Placement.parse(fen)[from]?.first.map(String.init) ?? "w"
            let order: [Character] = ["q", "r", "b", "n"]
            promotion = PendingPromotion(
                from: from, to: to, color: color, options: order.filter(letters.contains))
            return .pending
        }
        return onMove(base) ? .accepted : .refused
    }

    private func choosePromotion(_ letter: Character) {
        guard let p = promotion, case .play(_, let onMove) = interaction else { return }
        promotion = nil
        _ = onMove(p.from + p.to + String(letter))
    }

    // MARK: - Flash

    // The drill's flash: the tint shows at once and fades over about 0.7s (the site clears it
    // after 700ms). Reduced motion keeps a static tint for that long instead.
    private func runFlash() async {
        guard let f = flash else { return }
        flashShown = f
        flashOpacity = 1
        if reduceMotion {
            guard (try? await Task.sleep(for: .milliseconds(700))) != nil else { return }
            flashShown = nil
        } else {
            withAnimation(.easeOut(duration: 0.55).delay(0.15)) { flashOpacity = 0 }
        }
    }
}

// MARK: - Frame

// The wooden frame round a board, shared with the position editor (Screens/PositionBoard.swift).
// As in globals.css --shadow-board: a 2pt inlay, the frame wood out to 11pt, then a 1pt edge,
// around a board with 4pt corners.
struct BoardFrame: View {
    let theme: BoardTheme
    @Environment(\.colorScheme) private var colorScheme

    static let rim: CGFloat = 12

    var body: some View {
        ZStack {
            // The board is the one object on the page that casts a shadow (0 30px 60px -20px):
            // a shrunken, offset, blurred copy stands in for CSS's negative spread.
            RoundedRectangle(cornerRadius: 16)
                .fill(BoardColors.shadow(colorScheme))
                .padding(14)
                .offset(y: 22)
                .blur(radius: 20)
            RoundedRectangle(cornerRadius: 16).fill(theme.frameEdge.color)
            RoundedRectangle(cornerRadius: 15).fill(theme.frame.color).padding(1)
            RoundedRectangle(cornerRadius: 6).fill(theme.frameInlay.color).padding(Self.rim - 2)
        }
        .accessibilityHidden(true)
    }
}

// Coordinates in the edge squares, each in the opposite square colour so it suits every board:
// ranks top-left of the left file, files bottom-right of the bottom rank.
enum BoardCoordinates {
    static func draw(
        in context: GraphicsContext, square: CGFloat, orientation: Side, theme: BoardTheme
    ) {
        let fontSize = min(max(square * 0.22, 8), 14)
        let font = Font.custom("Inter", size: fontSize).weight(.semibold)
        for i in 0..<8 {
            let rankSquare = Squares.at(x: 0, y: i, orientation)
            let rankColor =
                Squares.isLight(x: 0, y: i) ? theme.squareDark.color : theme.squareLight.color
            context.draw(
                Text(String(rankSquare.last!)).font(font).foregroundStyle(rankColor),
                at: CGPoint(x: 2.5, y: CGFloat(i) * square + 1.5), anchor: .topLeading)
            let fileSquare = Squares.at(x: i, y: 7, orientation)
            let fileColor =
                Squares.isLight(x: i, y: 7) ? theme.squareDark.color : theme.squareLight.color
            context.draw(
                Text(String(fileSquare.first!)).font(font).foregroundStyle(fileColor),
                at: CGPoint(x: CGFloat(i + 1) * square - 3, y: 8 * square - 0.5),
                anchor: .bottomTrailing)
        }
    }
}

// MARK: - Supporting types

private struct DragState {
    let from: String
    var location: CGPoint
    var movable: Bool
    var active = false  // past the drag threshold (otherwise it ends as a tap)
    var over: String? = nil

    init(from: String, location: CGPoint, movable: Bool) {
        self.from = from
        self.location = location
        self.movable = movable
    }
}

struct PendingPromotion: Equatable {
    let from: String
    let to: String
    let color: String  // "w" or "b"
    let options: [Character]  // q, r, b, n — those in `legal`
}

// One piece on screen. Its id survives moves, so SwiftUI slides it rather than redrawing.
struct PieceItem: Identifiable, Equatable {
    let id: Int
    var piece: String
    var square: String

    static func initial(_ fen: String) -> [PieceItem] {
        Placement.parse(fen).sorted { $0.key < $1.key }.enumerated().map {
            PieceItem(id: $0.offset, piece: $0.element.value, square: $0.element.key)
        }
    }

    // Matches the old pieces to a new placement by square diff: a piece still on its square
    // stays; a piece that left moves to the nearest new square holding the same piece; a pawn
    // that reached the last rank becomes the promoted piece; anything else fades out or in.
    static func reconcile(_ old: [PieceItem], with placement: [String: String], nextId: inout Int)
        -> [PieceItem]
    {
        var result: [PieceItem] = []
        var spare: [PieceItem] = []
        var open = placement
        for item in old {
            if open[item.square] == item.piece {
                result.append(item)
                open[item.square] = nil
            } else {
                spare.append(item)
            }
        }

        func distance(_ a: String, _ b: String) -> Int {
            guard let p = Squares.parse(a), let q = Squares.parse(b) else { return 99 }
            return abs(p.file - q.file) + abs(p.rank - q.rank)
        }
        func take(_ match: (PieceItem) -> Bool, near square: String) -> PieceItem? {
            let best = spare.indices.filter { match(spare[$0]) }
                .min { distance(spare[$0].square, square) < distance(spare[$1].square, square) }
            return best.map { spare.remove(at: $0) }
        }

        var unplaced: [(String, String)] = []
        for (square, piece) in open.sorted(by: { $0.key < $1.key }) {
            if var item = take({ $0.piece == piece }, near: square) {
                item.square = square
                result.append(item)
            } else {
                unplaced.append((square, piece))
            }
        }
        for (square, piece) in unplaced {
            let color = String(piece.prefix(1))
            let lastRank = square.hasSuffix(color == "w" ? "8" : "1")
            let fromRank = color == "w" ? "7" : "2"
            if lastRank, piece.last != "P",
                var pawn = take(
                    {
                        $0.piece == color + "P" && $0.square.hasSuffix(fromRank)
                            && distance($0.square, square) <= 2
                    },
                    near: square)
            {
                pawn.square = square
                pawn.piece = piece
                result.append(pawn)
            } else {
                result.append(PieceItem(id: nextId, piece: piece, square: square))
                nextId += 1
            }
        }
        return result
    }
}

// MARK: - Promotion

// "Promote to": the four pieces in the current set on light squares, over a scrim on the board.
private struct PromotionPicker: View {
    let promotion: PendingPromotion
    let pieceSet: String
    let theme: BoardTheme
    let choose: (Character) -> Void
    let cancel: () -> Void

    private static let names: [Character: String] = [
        "q": "Queen", "r": "Rook", "b": "Bishop", "n": "Knight",
    ]

    var body: some View {
        ZStack {
            Color.ch(.overlay)
                .contentShape(Rectangle())
                .onTapGesture(perform: cancel)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel("Cancel promotion")
                .accessibilityIdentifier("promote-cancel")
            VStack(spacing: 12) {
                Text("Promote to")
                    .font(.custom("Newsreader", size: 22, relativeTo: .title3).weight(.medium))
                    .foregroundStyle(Color.ch(.foreground))
                HStack(spacing: 8) {
                    ForEach(promotion.options, id: \.self) { letter in
                        Button {
                            choose(letter)
                        } label: {
                            VStack(spacing: 2) {
                                PieceArt.image(
                                    set: pieceSet, piece: promotion.color + letter.uppercased())
                                Text(Self.names[letter] ?? "")
                                    .font(.custom("Inter", size: 11).weight(.medium))
                                    .foregroundStyle(theme.squareDark.color)
                            }
                            .padding(6)
                            .frame(width: 64, height: 72)
                            .background(theme.squareLight.color, in: .rect(cornerRadius: 10))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10).strokeBorder(Color.ch(.border)))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Self.names[letter] ?? "")
                        .accessibilityIdentifier("promote-\(letter)")
                    }
                }
            }
            .padding(16)
            .background(Color.ch(.popover), in: .rect(cornerRadius: 16))
            .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.ch(.border)))
        }
        .transition(.opacity)
    }
}
