// The camera screen's square, found again in the photo. Pure Foundation, Linux-safe.
import Foundation

struct PixelRect: Equatable, Sendable {
    let x: Int
    let y: Int
    let width: Int
    let height: Int
}

// Where the camera screen's square lies in the photo. The preview fills its view with the middle
// of the camera's picture, so a photo w by h is shown at the scale that covers the view, centred.
struct CameraGuide: Equatable, Sendable {
    let view: CGSize  // the preview
    let side: CGFloat  // the square, in the middle of it

    // The square with a quarter as much again around it: the reader does best when the diagram
    // fills most of the picture and no other shares it, but a hand never holds the phone exactly
    // square to the page. A board cut off here is still found in the whole picture.
    static let margin = 0.125

    func rect(in width: Int, _ height: Int) -> PixelRect {
        let whole = PixelRect(x: 0, y: 0, width: width, height: height)
        guard view.width > 0, view.height > 0, side > 0, width > 0, height > 0 else { return whole }
        let scale = max(view.width / Double(width), view.height / Double(height))
        let half = side / scale * (0.5 + Self.margin)
        func span(_ n: Int) -> (from: Int, count: Int) {
            let from = max(0, Int((Double(n) / 2 - half).rounded(.down)))
            let to = min(n, Int((Double(n) / 2 + half).rounded(.up)))
            return (from, max(1, to - from))
        }
        let (x, y) = (span(width), span(height))
        return PixelRect(x: x.from, y: y.from, width: x.count, height: y.count)
    }
}
