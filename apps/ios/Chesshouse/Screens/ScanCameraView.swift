// The camera of "Scan a diagram": a live picture with a square to fill, the shutter, and "Choose
// a photo" for a diagram already in the photo library (the system's picker, which needs no
// permission). Without a camera, or without leave to use it, only the photo is offered.
import PhotosUI
import SwiftUI

struct ScanCameraView: View {
    let model: ScanModel
    let camera: Camera
    @State private var guide: CameraGuide?
    @State private var taking = false
    @State private var missed = false
    @State private var pinchedFrom: CGFloat?
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            switch camera.state {
            case .starting, .running, .paused: live
            case .refused:
                offer(
                    "Chesshouse can't use the camera",
                    "Allow the camera in Settings, or choose a photo of the diagram.",
                    settings: true)
            case .restricted:
                offer(
                    "The camera isn't allowed on this iPhone.",
                    "Choose a photo of the diagram instead.", settings: false)
            case .missing:
                offer(
                    "No camera here", "Choose a photo of the diagram instead.", settings: false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.ch(.background))
        .task(id: scenePhase == .background) {
            if scenePhase == .background { camera.stop() } else { await camera.start() }
        }
        .onChange(of: camera.state) { _, now in
            if now == .paused, !model.closed { Announce.say(Self.pausedText) }
        }
        .onDisappear { camera.stop() }
    }

    // MARK: - Camera

    private var live: some View {
        VStack(spacing: 12) {
            GeometryReader { geo in
                let side = Self.guideSide(geo.size)
                ZStack {
                    Rectangle().fill(Color.ch(.muted))
                    CameraPreview(session: camera.session)
                    // Outside the square is dimmed; the diagram goes inside.
                    Path { p in
                        p.addRect(CGRect(origin: .zero, size: geo.size))
                        p.addRect(square(side, in: geo.size))
                    }
                    .fill(Color.ch(.overlay), style: FillStyle(eoFill: true))
                    Rectangle()
                        .strokeBorder(Color.ch(.primary), lineWidth: 2)
                        .frame(width: side, height: side)
                }
                .clipped()
                .contentShape(Rectangle())
                .gesture(pinch)
                .onChange(of: geo.size, initial: true) { _, size in
                    guide = CameraGuide(view: size, side: Self.guideSide(size))
                }
            }
            .accessibilityElement()
            .accessibilityLabel("Camera")
            .accessibilityValue(zoomText)
            .accessibilityAdjustableAction { way in
                camera.setZoom(camera.zoom + (way == .increment ? 0.5 : -0.5))
            }
            VStack(spacing: 12) {
                Text(help)
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.foreground))
                    .multilineTextAlignment(.center)
                shutter
                ChoosePhoto(model: model).buttonStyle(.secondaryAction)
                StaysHere()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 8)
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)  // the picture needs the room
    }

    private static let pausedText = "The camera is in use or paused."

    private var help: String {
        camera.state == .paused
            ? Self.pausedText
            : missed
                ? "The picture couldn't be taken. Try again." : "Fill the square with the diagram."
    }

    private static func guideSide(_ size: CGSize) -> CGFloat {
        max(0, min(size.width, size.height) - 32)
    }

    private func square(_ side: CGFloat, in size: CGSize) -> CGRect {
        CGRect(
            x: (size.width - side) / 2, y: (size.height - side) / 2, width: side, height: side)
    }

    // "2 times", "1.5 times".
    private var zoomText: String {
        "\(Double(camera.zoom).formatted(.number.precision(.fractionLength(0...1)))) times"
    }

    private var pinch: some Gesture {
        MagnifyGesture()
            .onChanged { v in
                let from = pinchedFrom ?? camera.zoom
                pinchedFrom = from
                camera.setZoom(from * v.magnification)
            }
            .onEnded { _ in pinchedFrom = nil }
    }

    private var shutter: some View {
        Button {
            Task { await take() }
        } label: {
            Circle()
                .fill(Color.ch(.foreground))
                .padding(5)
                .overlay(Circle().strokeBorder(Color.ch(.foreground), lineWidth: 3))
                .frame(width: 66, height: 66)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .opacity(camera.state == .running && !taking ? 1 : 0.5)
        .disabled(camera.state != .running || taking)
        .accessibilityLabel("Take the picture")
        .accessibilityIdentifier("shutter")
    }

    private func take() async {
        taking = true
        missed = false
        let guide = guide
        let data = await camera.takePicture()
        taking = false
        // Closed, or a photo chosen, while the picture was being taken.
        guard !model.closed, model.step == .camera else { return }
        if let data {
            model.read(data, guide: guide)
        } else {
            missed = true
            // The paused text says why already.
            if camera.state != .paused { Announce.say(help) }
        }
    }

    // MARK: - No camera

    private func offer(_ title: String, _ detail: String, settings: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(title)
                    .font(.display(26, relativeTo: .title2, weight: .medium))
                    .accessibilityAddTraits(.isHeader)
                Text(detail)
                    .font(.ui(16, relativeTo: .callout))
                    .foregroundStyle(Color.ch(.mutedForeground))
                ActionRow {
                    ChoosePhoto(model: model).buttonStyle(.primaryAction)
                    if settings, let url = URL(string: UIApplication.openSettingsURLString) {
                        Link("Open Settings", destination: url).buttonStyle(.secondaryAction)
                    }
                }
                StaysHere()
            }
            .foregroundStyle(Color.ch(.foreground))
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
        }
    }
}

// The system's photo picker, for one picture.
struct ChoosePhoto: View {
    let model: ScanModel
    @State private var item: PhotosPickerItem?

    var body: some View {
        // `compatible` hands over a JPEG or PNG where the library holds something rarer.
        PhotosPicker(
            "Choose a photo", selection: $item, matching: .images,
            preferredItemEncoding: .compatible
        )
        .onChange(of: item) { _, chosen in
            guard let chosen else { return }
            item = nil  // the same photo can be chosen again
            model.read { try? await chosen.loadTransferable(type: Data.self) }
        }
        .accessibilityIdentifier("choose-photo")
    }
}

private struct StaysHere: View {
    var body: some View {
        Text("The picture stays on this device and isn't saved.")
            .font(.ui(13, relativeTo: .caption))
            .foregroundStyle(Color.ch(.mutedForeground))
            .fixedSize(horizontal: false, vertical: true)
    }
}
