// One visit to "Scan a diagram" or "Set up a position", from the camera to a position the user
// has checked (the site's setup-flow.tsx). It holds the picture, so everything about the picture
// goes when the screen closes. Decoding and reading run off the main actor; a newer picture
// replaces the one being read.
import CoreGraphics
import Foundation
import Observation

@MainActor @Observable final class ScanModel {
    enum Step: Equatable {
        case camera
        case reading
        case corners(lost: Bool)  // lost: no board was found in the picture
        case check
        case failed(String)
    }

    private(set) var step: Step
    private(set) var picture: ScanPicture?
    private(set) var straight: CGImage?  // the diagram, flattened at the corners
    // What the position is checked against: the diagram, or the whole picture when it's set up by
    // hand from a picture no board was read in.
    var diagram: CGImage? { straight ?? picture?.image }
    // The four handles over the picture, in no order: ScanCorners says which corner each is.
    var corners: [ScanPoint] = []
    var draft: PositionDraft
    // The draft came from the picture (or was set up beside it) and may hold corrections, so
    // "Place the corners" offers the way back to it.
    private(set) var checking = false

    // Set when the screen goes: a photo or a read that arrives later is dropped unannounced.
    private(set) var closed = false

    @ObservationIgnored private var work: Task<Void, Never>?
    // Where the corners stood when "Adjust the corners" opened, for the way back.
    @ObservationIgnored private var before: [ScanPoint]?

    init(_ setup: AnalysisSetup) {
        let board = AnalysisModel.shared
        switch setup {
        case .scan:
            step = .camera
            draft = .empty(orientation: .white)
            _ = DiagramReader.model  // start loading the networks while the user aims
        case .byHand:
            step = .check
            draft = PositionDraft(fen: board.fen, orientation: board.orientation)
        }
    }

    // MARK: - Reading

    // `guide`: where the camera's square was, for a picture just taken.
    func read(_ data: Data, guide: CameraGuide? = nil) {
        read(guide: guide) { data }
    }

    // `load` brings the picture (a photo may still have to come from iCloud).
    func read(guide: CameraGuide? = nil, _ load: @escaping () async -> Data?) {
        guard !closed else { return }
        drop()
        step = .reading
        work = Task {
            let data = await load()
            guard !Task.isCancelled else { return }
            // Not the picture's fault: only in iCloud, and the phone is offline.
            guard let data else {
                fail("This photo couldn't be loaded. Check your connection and try again.")
                return
            }
            let opened = await Task.detached(priority: .userInitiated) {
                PictureLoader.load(data)
            }.value
            guard !Task.isCancelled else { return }
            guard let opened else {
                fail("This file can't be opened as a picture. Try a JPEG or PNG.")
                return
            }
            picture = opened
            await finish(opened) { await DiagramReader.find(in: opened, guide: guide) }
        }
    }

    // "Read the board": again, at the corners the user placed.
    func readAtCorners() {
        guard !closed, let picture else { return }
        let placed = ScanCorners.ordered(corners)
        work?.cancel()
        before = nil
        step = .reading
        work = Task {
            await finish(picture) { await DiagramReader.read(picture, corners: placed) }
        }
    }

    private func finish(_ picture: ScanPicture, _ read: () async -> DiagramReader.Result?) async {
        let result = await read()
        guard !Task.isCancelled else { return }
        guard let result else {
            fail("The diagram reader is missing from this build.")
            return
        }
        // A board may reach a little past the picture's edge; its handles may not.
        corners = ScanCorners.keptInside(
            result.read.corners, width: picture.width, height: picture.height)
        guard result.read.found else {
            step = .corners(lost: true)
            Announce.say("No board found in this picture.")
            return
        }
        straight = result.straight
        draft = PositionDraft(read: result.read)
        checking = true
        step = .check
        let n = draft.unsure.count
        let count = StatusText.plural(n, "square to check", "squares to check")
        Announce.say(n > 0 ? "Check the position. \(count)." : "Check the position.")
    }

    private func fail(_ why: String) {
        step = .failed(why)
        Announce.say(why)
    }

    // MARK: - Moving between the steps

    func adjustCorners() {
        before = corners
        step = .corners(lost: false)
    }

    // "Back to the position": the check screen as it was left, corrections included.
    func backToPosition() {
        if let before { corners = before }
        before = nil
        step = .check
    }

    // The board is empty then, with the picture beside it to copy from.
    func setUpByHand() {
        draft = .empty(orientation: .white)
        checking = picture != nil
        step = .check
    }

    func takeAnother() {
        drop()
        step = .camera
    }

    // The screen is on its way out. The picture stays until it's gone (drop), so that nothing
    // moves while it slides away.
    func close() {
        closed = true
        work?.cancel()
    }

    // The picture and anything still being read go; also called once the screen has closed.
    func drop() {
        work?.cancel()
        work = nil
        picture = nil
        straight = nil
        corners = []
        before = nil
        checking = false
    }
}

// The reader, off the main actor.
enum DiagramReader {
    static let straightSize = 512

    struct Result: Sendable {
        let read: BoardRead  // its corners in the whole picture's pixels
        let straight: CGImage?
    }

    // The networks, read from the bundle once for as long as the app runs. nil without the file
    // (run `pnpm --filter @chesshouse/ios generate`).
    static let model = Task.detached(priority: .userInitiated) { () -> TileModel? in
        guard let url = Bundle.main.url(forResource: "tiles", withExtension: "bin"),
            let data = try? Data(contentsOf: url)
        else { return nil }
        return TileModel(data: data)
    }

    // Looks for the board: inside the camera's square first, then anywhere in the picture.
    static func find(in picture: ScanPicture, guide: CameraGuide?) async -> Result? {
        await run(picture) { model in
            if let rect = guide?.rect(in: picture.width, picture.height),
                rect.width < picture.width || rect.height < picture.height
            {
                let part = PictureLoader.crop(picture.gray, to: rect)
                let near = BoardReader.read(model, part)
                if near.found { return near.moved(by: Double(rect.x), Double(rect.y)) }
                if Task.isCancelled { return nil }
            }
            return BoardReader.read(model, picture.gray)
        }
    }

    static func read(_ picture: ScanPicture, corners: [ScanPoint]) async -> Result? {
        await run(picture) { BoardReader.read($0, picture.gray, corners: corners) }
    }

    private static func run(
        _ picture: ScanPicture, _ read: @escaping @Sendable (TileModel) -> BoardRead?
    ) async -> Result? {
        guard let model = await model.value else { return nil }
        let job = Task.detached(priority: .userInitiated) { () -> Result? in
            guard !Task.isCancelled, let read = read(model) else { return nil }
            guard read.found, !Task.isCancelled else { return Result(read: read, straight: nil) }
            let size = straightSize
            let flat = BoardReader.flatten(picture.gray, read.corners, size: size)
            return Result(read: read, straight: PictureLoader.image(gray: flat, size: size))
        }
        return await withTaskCancellationHandler {
            await job.value
        } onCancel: {
            job.cancel()
        }
    }
}

extension BoardRead {
    fileprivate func moved(by dx: Double, _ dy: Double) -> BoardRead {
        BoardRead(
            found: found, corners: corners.map { ScanPoint(x: $0.x + dx, y: $0.y + dy) },
            placement: placement, fromBlack: fromBlack, sure: sure, reliable: reliable)
    }
}
