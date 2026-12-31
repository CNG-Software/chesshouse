// A taken or chosen picture -> what the diagram reader and the screens need: an upright picture
// of at most BoardReader.pictureSize, and the same pixels in grey. One size for both, so a corner
// dragged on the screen is a corner in the grey picture. All of it stays in memory: a picture is
// never written anywhere, and it goes when the check screen closes.
import CoreGraphics
import Foundation
import ImageIO

struct ScanPicture: @unchecked Sendable {  // CGImage is immutable
    let image: CGImage
    let gray: GrayPicture
    var width: Int { gray.width }
    var height: Int { gray.height }
}

enum PictureLoader {
    // nil when the data isn't a picture this phone can open.
    static func load(_ data: Data) -> ScanPicture? {
        // ImageIO decodes straight to the smaller size (a 48-megapixel photo never sits in memory
        // whole) and turns the picture the way its EXIF orientation says.
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: BoardReader.pictureSize,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        let keepOut = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, keepOut),
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { return nil }
        return picture(image)
    }

    private static func picture(_ image: CGImage) -> ScanPicture? {
        let (w, h) = (image.width, image.height)
        guard w > 0, h > 0, let space = CGColorSpace(name: CGColorSpace.sRGB),
            let context = CGContext(
                data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { return nil }
        let whole = CGRect(x: 0, y: 0, width: w, height: h)
        // Diagrams saved as transparent PNGs are black on nothing: nothing is paper.
        context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        context.fill(whole)
        context.draw(image, in: whole)
        guard let bytes = context.data?.assumingMemoryBound(to: UInt8.self),
            let flat = context.makeImage()
        else { return nil }
        // packages/scan's toGray, to the same weights: the reader is held to the web's answers.
        let gray = [Float](unsafeUninitializedCapacity: w * h) { out, count in
            for i in 0..<(w * h) {
                let p = bytes + i * 4
                out[i] = 0.299 * Float(p[0]) + 0.587 * Float(p[1]) + 0.114 * Float(p[2])
            }
            count = w * h
        }
        return ScanPicture(image: flat, gray: GrayPicture(data: gray, width: w, height: h))
    }

    // The part of a grey picture inside `rect` (whole pixels, within the picture).
    static func crop(_ g: GrayPicture, to rect: PixelRect) -> GrayPicture {
        var data: [Float] = []
        data.reserveCapacity(rect.width * rect.height)
        for y in rect.y..<(rect.y + rect.height) {
            let row = y * g.width + rect.x
            data.append(contentsOf: g.data[row..<(row + rect.width)])
        }
        return GrayPicture(data: data, width: rect.width, height: rect.height)
    }

    // A square of grey values (BoardReader.flatten) as an image, for the check screen.
    static func image(gray values: [Float], size: Int) -> CGImage? {
        guard size > 0, values.count == size * size else { return nil }
        let bytes = Data(values.map { UInt8(max(0, min(255, $0.rounded()))) })
        guard let provider = CGDataProvider(data: bytes as CFData) else { return nil }
        return CGImage(
            width: size, height: size, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: size,
            space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: provider,
            decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }
}
