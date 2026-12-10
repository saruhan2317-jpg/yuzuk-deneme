import AVFoundation
import CoreMedia
import CoreVideo
import simd

/// Tek bir kare: renkli görüntü + aynı ana ait derinlik haritası + kamera odak uzaklığı.
struct FrameSample {
    let video: CVPixelBuffer      // 420f (Y düzlemi = parlaklık)
    let depth: CVPixelBuffer      // DepthFloat32, metre
    let fx: Float                 // görüntü pikseli cinsinden odak uzaklığı
    let fy: Float
}

enum DepthSource: String {
    case lidar = "LiDAR (arka kamera)"
    case trueDepth = "Face ID kamerası (ön)"
    case none = "Derinlik kamerası yok"
}

/// AVFoundation ile derinlik kamerasını açar. Önce arka LiDAR, yoksa ön TrueDepth.
final class CameraManager: NSObject, AVCaptureDataOutputSynchronizerDelegate {
    let session = AVCaptureSession()
    private(set) var source: DepthSource = .none
    private(set) var depthSize: CGSize = .zero
    private(set) var videoSize: CGSize = .zero

    private let videoOutput = AVCaptureVideoDataOutput()
    private let depthOutput = AVCaptureDepthDataOutput()
    private var synchronizer: AVCaptureDataOutputSynchronizer?
    let queue = DispatchQueue(label: "yuzuk.kamera", qos: .userInitiated)
    private var configured = false

    /// Kamera kuyruğunda çağrılır.
    var onFrame: ((FrameSample) -> Void)?
    /// Ana kuyrukta çağrılır.
    var onConfigured: ((DepthSource, String?) -> Void)?

    func start() {
        queue.async {
            let err = self.configureIfNeeded()
            if err == nil, !self.session.isRunning { self.session.startRunning() }
            let src = self.source
            DispatchQueue.main.async { self.onConfigured?(src, err) }
        }
    }

    func stop() {
        queue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    private static func width(_ f: AVCaptureDevice.Format) -> Int32 {
        CMVideoFormatDescriptionGetDimensions(f.formatDescription).width
    }

    private func configureIfNeeded() -> String? {
        if configured { return nil }

        var device: AVCaptureDevice?
        if #available(iOS 15.4, *), let d = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) {
            device = d; source = .lidar
        } else if let d = AVCaptureDevice.default(.builtInTrueDepthCamera, for: .video, position: .front) {
            device = d; source = .trueDepth
        }
        guard let device else { return "Bu telefonda derinlik kamerası bulunamadı." }

        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .inputPriority

        do {
            let input = try AVCaptureDeviceInput(device: device)
            guard session.canAddInput(input) else { return "Kamera açılamadı." }
            session.addInput(input)
        } catch {
            return "Kamera açılamadı: \(error.localizedDescription)"
        }

        guard session.canAddOutput(videoOutput), session.canAddOutput(depthOutput) else {
            return "Kamera çıkışı eklenemedi."
        }
        videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        videoOutput.alwaysDiscardsLateVideoFrames = true
        session.addOutput(videoOutput)
        depthOutput.isFilteringEnabled = true
        depthOutput.alwaysDiscardsLateDepthData = true
        session.addOutput(depthOutput)

        // Derinlik veren, genişliği en fazla 1920 olan en büyük biçimi seç.
        let candidates = device.formats.filter { f in
            !f.supportedDepthDataFormats.isEmpty && Self.width(f) <= 1920
        }
        let best = candidates.max { a, b in
            let wa = Self.width(a), wb = Self.width(b)
            if wa != wb { return wa < wb }
            let fa = CMFormatDescriptionGetMediaSubType(a.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
            let fb = CMFormatDescriptionGetMediaSubType(b.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
            return !fa && fb
        }
        do {
            try device.lockForConfiguration()
            if let best {
                device.activeFormat = best
                let depthFormats = best.supportedDepthDataFormats.filter {
                    CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_DepthFloat32
                }
                if let df = depthFormats.max(by: { Self.width($0) < Self.width($1) }) {
                    device.activeDepthDataFormat = df
                } else if let df = best.supportedDepthDataFormats.max(by: { Self.width($0) < Self.width($1) }) {
                    device.activeDepthDataFormat = df
                }
            }
            if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
            if device.isAutoFocusRangeRestrictionSupported { device.autoFocusRangeRestriction = .near }
            device.unlockForConfiguration()
        } catch {
            return "Kamera ayarlanamadı: \(error.localizedDescription)"
        }

        if let conn = videoOutput.connection(with: .video), conn.isCameraIntrinsicMatrixDeliverySupported {
            conn.isCameraIntrinsicMatrixDeliveryEnabled = true
        }

        let sync = AVCaptureDataOutputSynchronizer(dataOutputs: [videoOutput, depthOutput])
        sync.setDelegate(self, queue: queue)
        synchronizer = sync
        configured = true
        return nil
    }

    func dataOutputSynchronizer(_ synchronizer: AVCaptureDataOutputSynchronizer,
                                didOutput collection: AVCaptureSynchronizedDataCollection) {
        guard
            let v = collection.synchronizedData(for: videoOutput) as? AVCaptureSynchronizedSampleBufferData,
            !v.sampleBufferWasDropped,
            let d = collection.synchronizedData(for: depthOutput) as? AVCaptureSynchronizedDepthData,
            !d.depthDataWasDropped,
            let pb = CMSampleBufferGetImageBuffer(v.sampleBuffer)
        else { return }

        var depthData = d.depthData
        if depthData.depthDataType != kCVPixelFormatType_DepthFloat32 {
            depthData = depthData.converting(toDepthDataType: kCVPixelFormatType_DepthFloat32)
        }
        let videoW = Float(CVPixelBufferGetWidth(pb))

        var fx: Float = 0, fy: Float = 0
        if let att = CMGetAttachment(v.sampleBuffer, key: kCMSampleBufferAttachmentKey_CameraIntrinsicMatrix, attachmentModeOut: nil) as? Data,
           att.count >= MemoryLayout<matrix_float3x3>.size {
            let k = att.withUnsafeBytes { $0.loadUnaligned(as: matrix_float3x3.self) }
            fx = k.columns.0.x; fy = k.columns.1.y
        } else if let cal = depthData.cameraCalibrationData {
            let k = cal.intrinsicMatrix
            let s = videoW / Float(cal.intrinsicMatrixReferenceDimensions.width)
            fx = k.columns.0.x * s; fy = k.columns.1.y * s
        }
        guard fx > 0 else { return }

        let dm = depthData.depthDataMap
        depthSize = CGSize(width: CVPixelBufferGetWidth(dm), height: CVPixelBufferGetHeight(dm))
        videoSize = CGSize(width: CVPixelBufferGetWidth(pb), height: CVPixelBufferGetHeight(pb))
        onFrame?(FrameSample(video: pb, depth: dm, fx: fx, fy: fy))
    }
}
