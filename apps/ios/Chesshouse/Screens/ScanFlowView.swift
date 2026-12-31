// What covers the Analysis board while a position is brought to it: the camera, "Reading the
// diagram...", "Place the corners" when needed, and "Check the position", which "Set up a
// position" opens straight away. Cancel leaves the board as it was. ScanModel holds the state,
// and with it the picture, which goes when this closes.
import SwiftUI

struct ScanFlowView: View {
    let kind: AnalysisSetup
    @State private var model: ScanModel
    @State private var camera = Camera()
    @State private var enlarged = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(kind: AnalysisSetup) {
        self.kind = kind
        _model = State(initialValue: ScanModel(kind))
    }

    var body: some View {
        NavigationStack {
            content
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel", action: close).accessibilityIdentifier("scan-cancel")
                    }
                    if model.step == .camera, camera.state == .running, camera.hasTorch {
                        ToolbarItem(placement: .topBarTrailing) { torch }
                    }
                }
        }
        .accessibilityHidden(enlarged)
        .overlay {
            if enlarged, let image = model.diagram {
                EnlargedPicture(image: image) { enlarge(false) }.transition(.opacity)
            }
        }
        .tint(Color.ch(.primary))
        // Leaving the tab closes this too (RootView), not only the buttons here.
        .onChange(of: AnalysisModel.shared.setup) { _, now in if now == nil { model.close() } }
        .onDisappear {
            model.close()
            model.drop()
        }
        #if DEBUG
            .task {
                if kind == .scan, let data = DebugLaunch.takeScanPicture() { model.read(data) }
            }
        #endif
    }

    private var title: String {
        switch model.step {
        case .camera, .reading, .failed: "Scan a diagram"
        case .corners(let lost): lost ? "Place the corners" : "Adjust the corners"
        case .check: model.straight == nil ? "Set up a position" : "Check the position"
        }
    }

    @ViewBuilder private var content: some View {
        switch model.step {
        case .camera:
            ScanCameraView(model: model, camera: camera)
        case .reading:
            ScanReadingView(picture: model.picture)
        case .corners(let lost):
            if let picture = model.picture {
                ScanCornersView(model: model, picture: picture, lost: lost)
            }
        case .check:
            PositionEditorView(model: model) {
                enlarge(true)
            } onUse: {
                AnalysisModel.shared.start(
                    from: model.draft.fen, orientation: model.draft.orientation)
                close()
            }
        case .failed(let why):
            failed(why)
        }
    }

    private var torch: some View {
        Button {
            camera.toggleTorch()
        } label: {
            Label(
                "Torch", systemImage: camera.torchOn ? "flashlight.on.fill" : "flashlight.off.fill")
        }
        .accessibilityLabel("Torch")
        .accessibilityValue(camera.torchOn ? "On" : "Off")
    }

    private func failed(_ why: String) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(why).prose(20).foregroundStyle(Color.ch(.foreground))
                ActionRow {
                    Button("Try another picture") { model.takeAnother() }
                        .buttonStyle(.primaryAction)
                    Button("Set it up by hand") { model.setUpByHand() }
                        .buttonStyle(.secondaryAction)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
        }
        .background(Color.ch(.background))
    }

    private func enlarge(_ on: Bool) {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { enlarged = on }
    }

    private func close() {
        model.close()
        AnalysisModel.shared.setup = nil
    }
}

// The picture as large as the screen allows, to compare it square by square; a tap anywhere or
// "Close" goes back.
private struct EnlargedPicture: View {
    let image: CGImage
    let onClose: () -> Void

    var body: some View {
        ZStack {
            Color.ch(.background).ignoresSafeArea()
            VStack(spacing: 16) {
                Image(image, scale: 1, label: Text("Your diagram"))
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                Button("Close", action: onClose)
                    .buttonStyle(.secondaryAction)
                    .accessibilityIdentifier("close-picture")
            }
            .padding(8)
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onClose)
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape, onClose)
    }
}

// The picture while it's read, about a second, with the words over it.
private struct ScanReadingView: View {
    let picture: ScanPicture?

    var body: some View {
        ZStack {
            Color.ch(.background).ignoresSafeArea()
            if let picture {
                Image(decorative: picture.image, scale: 1)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .padding(16)
            }
            HStack(spacing: 10) {
                ProgressView()
                Text("Reading the diagram…")
                    .font(.ui(16, relativeTo: .callout, weight: .medium))
                    .foregroundStyle(Color.ch(.foreground))
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .background(Color.ch(.popover), in: Capsule())
            .overlay(Capsule().strokeBorder(Color.ch(.border), lineWidth: 1))
            .accessibilityElement(children: .combine)
        }
        .onAppear { Announce.say("Reading the diagram") }
    }
}
