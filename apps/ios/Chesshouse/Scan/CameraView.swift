// The camera behind "Scan a diagram" (AVFoundation): a live preview, one still at a time, the
// torch and a pinch to zoom. The still comes back as data in memory and is never written
// anywhere. `Camera` is what the screen talks to; the session itself is only touched on its own
// queue, since starting and stopping it blocks.
@preconcurrency import AVFoundation
import SwiftUI
import UIKit

@MainActor @Observable final class Camera {
    enum State {
        case starting, running
        case paused  // a call or another app has the camera, or it failed twice
        case refused  // the user said no: Settings can change that
        case restricted  // Screen Time or a managed phone says no: Settings can't
        case missing
    }

    private(set) var state: State = .starting
    private(set) var hasTorch = false
    private(set) var torchOn = false
    private(set) var zoom: CGFloat = 1  // 1: the usual camera's view

    static let zooms: ClosedRange<CGFloat> = 1...5
    // Printed diagrams are small, and most phones can't focus closer than a hand's width: at
    // twice the size a diagram fills the square from where the lens still sees it sharply.
    static let firstZoom: CGFloat = 2

    @ObservationIgnored private var wanted = false
    @ObservationIgnored private let worker = CameraWorker()
    var session: AVCaptureSession { worker.session }

    init() {
        // One way in for everything the session does on its own, in the order it happened.
        worker.changed = { [weak self] status in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.apply(status) } }
        }
    }

    // Asks for permission the first time. Safe to call again (coming back from Settings).
    func start() async {
        wanted = true
        guard CameraWorker.device != nil else { return state = .missing }
        guard AVCaptureDevice.authorizationStatus(for: .video) != .restricted else {
            return state = .restricted
        }
        guard await AVCaptureDevice.requestAccess(for: .video) else { return state = .refused }
        // The screen may have gone while the question was up.
        guard wanted else { return }
        zoom = Self.firstZoom
        // Whether it then runs comes through apply().
        let ready = await worker.start(zoom: Self.firstZoom)
        if wanted, !ready { state = .missing }
    }

    private func apply(_ status: CameraWorker.Status) {
        guard wanted else { return }
        hasTorch = status.hasTorch
        torchOn = status.torchOn
        state = status.running ? .running : .paused
    }

    func stop() {
        wanted = false
        torchOn = false  // it goes out with the session
        if state == .running || state == .paused { state = .starting }
        worker.stop()
    }

    // The device says when it's really on: a hot phone may refuse, or turn it off later.
    func toggleTorch() { worker.setTorch(!torchOn) }

    func setZoom(_ z: CGFloat) {
        zoom = min(Self.zooms.upperBound, max(Self.zooms.lowerBound, z))
        worker.setZoom(zoom)
    }

    func takePicture() async -> Data? { await worker.takePicture() }
}

// Everything here runs on `queue`, apart from reading `session` for the preview layer and setting
// `changed`, once, before the session is first started.
private final class CameraWorker: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    struct Status: Sendable {
        let running: Bool
        let hasTorch: Bool
        let torchOn: Bool
    }

    let session = AVCaptureSession()
    var changed: (@Sendable (Status) -> Void)?
    private let queue = DispatchQueue(label: "chesshouse.camera")
    private let output = AVCapturePhotoOutput()
    private var device: AVCaptureDevice?
    private var waiting: CheckedContinuation<Data?, Never>?
    private var wanted = false
    private var restarted = false  // after a runtime error, since start()
    private var zoom: CGFloat = 1
    private var torch: NSKeyValueObservation?

    // The combined cameras first: they switch to the ultra-wide lens by themselves when the page
    // is too close for the main one.
    static var device: AVCaptureDevice? {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [
                .builtInTripleCamera, .builtInDualWideCamera, .builtInWideAngleCamera,
            ], mediaType: .video, position: .back
        ).devices.first
    }

    // False when the camera can't be used at all.
    func start(zoom: CGFloat) async -> Bool {
        await withCheckedContinuation { done in
            queue.async {
                guard self.configure() else { return done.resume(returning: false) }
                self.wanted = true
                self.restarted = false
                self.zoom = zoom
                self.run()
                done.resume(returning: true)
            }
        }
    }

    // Starting may fail without saying so, and does while something else has the camera, so what
    // it came to is always read from the session.
    private func run() {
        guard wanted else { return }
        if !session.isRunning { session.startRunning() }
        applyZoom()
        report()
    }

    private func report() {
        guard wanted else { return }
        changed?(
            Status(
                running: session.isRunning && !session.isInterrupted,
                hasTorch: device?.hasTorch ?? false, torchOn: device?.isTorchActive ?? false))
    }

    // A call, or another app in front: the camera comes back by itself when that's over.
    @objc private func interrupted() { queue.async { self.report() } }
    @objc private func interruptionEnded() { queue.async { self.run() } }

    // The session stops after an error (the system's media service restarting, for one). Once more
    // is worth a try; a second failure would only repeat.
    @objc private func failed() {
        queue.async {
            self.finish(nil)
            guard !self.restarted else { return self.report() }
            self.restarted = true
            self.run()
        }
    }

    func stop() {
        queue.async {
            self.wanted = false
            if self.session.isRunning { self.session.stopRunning() }
            self.finish(nil)
        }
    }

    private func configure() -> Bool {
        if device != nil { return true }
        guard let camera = Self.device, let input = try? AVCaptureDeviceInput(device: camera) else {
            return false
        }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
        guard session.canAddInput(input), session.canAddOutput(output) else { return false }
        session.addInput(input)
        session.addOutput(output)
        // The app is portrait only, so the photo is what the preview shows: turned a quarter from
        // the sensor. A diagram that lies sideways on the screen is the reader's business.
        if let photo = output.connection(with: .video), photo.isVideoRotationAngleSupported(90) {
            photo.videoRotationAngle = 90
        }
        device = camera
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(interrupted),
            name: AVCaptureSession.wasInterruptedNotification,
            object: session)
        center.addObserver(
            self, selector: #selector(interruptionEnded),
            name: AVCaptureSession.interruptionEndedNotification, object: session)
        center.addObserver(
            self, selector: #selector(failed), name: AVCaptureSession.runtimeErrorNotification,
            object: session)
        torch = camera.observe(\.isTorchActive) { [weak self] _, _ in
            guard let self else { return }
            self.queue.async { self.report() }
        }
        change { d in
            if d.isFocusModeSupported(.continuousAutoFocus) { d.focusMode = .continuousAutoFocus }
            if d.isAutoFocusRangeRestrictionSupported { d.autoFocusRangeRestriction = .near }
        }
        return true
    }

    private func change(_ body: (AVCaptureDevice) -> Void) {
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        body(device)
        device.unlockForConfiguration()
    }

    func setTorch(_ on: Bool) {
        queue.async {
            self.change { d in
                if d.hasTorch, d.isTorchAvailable { d.torchMode = on ? .on : .off }
            }
        }
    }

    func setZoom(_ z: CGFloat) {
        queue.async {
            self.zoom = z
            self.applyZoom()
        }
    }

    // On a combined camera factor 1 is the ultra-wide lens; the main one starts where the lenses
    // switch over.
    private func applyZoom() {
        change { d in
            let main = d.virtualDeviceSwitchOverVideoZoomFactors.first.map {
                CGFloat(truncating: $0)
            }
            let factor = zoom * (main ?? 1)
            d.videoZoomFactor = min(
                d.maxAvailableVideoZoomFactor, max(d.minAvailableVideoZoomFactor, factor))
        }
    }

    func takePicture() async -> Data? {
        await withCheckedContinuation { done in
            queue.async {
                // Asking a stopped session for a photo is an exception, not an error.
                guard self.waiting == nil, self.session.isRunning,
                    let photo = self.output.connection(with: .video), photo.isActive,
                    photo.isEnabled
                else { return done.resume(returning: nil) }
                self.waiting = done
                self.output.capturePhoto(with: AVCapturePhotoSettings(), delegate: self)
            }
        }
    }

    private func finish(_ data: Data?) {
        waiting?.resume(returning: data)
        waiting = nil
    }

    func photoOutput(
        _ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto,
        error: Error?
    ) {
        let data = error == nil ? photo.fileDataRepresentation() : nil
        queue.async { self.finish(data) }
    }

    // A capture that failed before there was a photo only reports here.
    func photoOutput(
        _ output: AVCapturePhotoOutput,
        didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?
    ) {
        if error != nil { queue.async { self.finish(nil) } }
    }
}

// The live picture, filling the view.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer? { layer as? AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.preview?.videoGravity = .resizeAspectFill
        view.preview?.session = session
        return view
    }

    func updateUIView(_ view: PreviewView, context: Context) {
        guard let c = view.preview?.connection, c.isVideoRotationAngleSupported(90),
            c.videoRotationAngle != 90
        else { return }
        c.videoRotationAngle = 90
    }
}
