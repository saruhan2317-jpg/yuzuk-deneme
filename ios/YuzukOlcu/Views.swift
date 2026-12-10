import SwiftUI
import UIKit

enum Brand {
    static let bg = Color(red: 0x14 / 255, green: 0x16 / 255, blue: 0x1C / 255)
    static let surface = Color(red: 0x1F / 255, green: 0x23 / 255, blue: 0x2B / 255)
    static let gold = Color(red: 0xD9 / 255, green: 0xB8 / 255, blue: 0x62 / 255)
    static let cream = Color(red: 0xF2 / 255, green: 0xEA / 255, blue: 0xDB / 255)
    static let dim = Color(red: 0xBD / 255, green: 0xB6 / 255, blue: 0xA9 / 255)
    static let danger = Color(red: 0xE5 / 255, green: 0x9A / 255, blue: 0x83 / 255)
}

struct GoldButton: View {
    let title: String
    var enabled = true
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.headline)
                .foregroundColor(Brand.bg)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 16)
                .background(Capsule().fill(enabled ? Brand.gold : Brand.gold.opacity(0.35)))
        }
        .disabled(!enabled)
    }
}

struct FingerPicker: View {
    @ObservedObject var model: MeasureModel
    var body: some View {
        HStack(spacing: 8) {
            ForEach(Finger.allCases) { f in
                Button { model.selectFinger(f) } label: {
                    Text(f.title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(model.finger == f ? Brand.bg : Brand.cream)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                        .background(Capsule().fill(model.finger == f ? Brand.gold : Brand.surface))
                }
            }
        }
    }
}

struct RootView: View {
    @StateObject var model = MeasureModel()
    var body: some View {
        ZStack {
            Brand.bg.ignoresSafeArea()
            switch model.phase {
            case .intro: IntroView(model: model)
            case .camera: CameraScreen(model: model)
            case .result:
                if let r = model.result { ResultView(model: model, r: r) }
            }
        }
        .preferredColorScheme(.dark)
    }
}

struct IntroView: View {
    @ObservedObject var model: MeasureModel
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text("Yüzük Ölçü")
                    .font(.system(size: 38, weight: .semibold, design: .serif))
                    .foregroundColor(Brand.cream)
                Text("Telefonun derinlik sensörüyle parmağınızı ölçer ve yüzük numaranızı söyler.")
                    .foregroundColor(Brand.dim)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Hangi parmak?").font(.headline).foregroundColor(Brand.cream)
                    FingerPicker(model: model)
                }

                VStack(alignment: .leading, spacing: 12) {
                    Text("Nasıl ölçülür").font(.headline).foregroundColor(Brand.cream)
                    tip("1", "Telefonu bir elinizle tutun, ölçülecek eli arka kameranın önüne getirin.")
                    tip("2", "Elinizi kameradan 20–35 cm uzakta, avuç ya da el sırtı kameraya bakacak şekilde düz tutun.")
                    tip("3", "Parmaklarınızı iyice açın. Elin arkasında en az yarım metre boşluk olsun (duvara ya da masaya yakın tutmayın).")
                    tip("4", "Ekranda altın çizgiler parmağın iki kenarına oturunca \"Ölç\" düğmesine basın ve 2–3 saniye kıpırdamayın.")
                }
                .padding(16)
                .background(RoundedRectangle(cornerRadius: 18).fill(Brand.surface))

                GoldButton(title: "Ölçüme başla") { model.openCamera() }
            }
            .padding(24)
        }
    }

    private func tip(_ n: String, _ t: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text(n).font(.subheadline.bold()).foregroundColor(Brand.bg)
                .frame(width: 24, height: 24).background(Circle().fill(Brand.gold))
            Text(t).font(.subheadline).foregroundColor(Brand.cream).fixedSize(horizontal: false, vertical: true)
        }
    }
}

struct CameraScreen: View {
    @ObservedObject var model: MeasureModel
    var body: some View {
        ZStack {
            CameraPreview(session: model.camera.session, analysis: model.analysis)
                .ignoresSafeArea()

            VStack(spacing: 12) {
                HStack {
                    Button { model.closeCamera() } label: {
                        Image(systemName: "chevron.left")
                            .font(.headline).foregroundColor(Brand.cream)
                            .padding(12).background(Circle().fill(.black.opacity(0.5)))
                    }
                    Spacer()
                    Text(model.source.rawValue)
                        .font(.caption).foregroundColor(Brand.cream)
                        .padding(.horizontal, 10).padding(.vertical, 6)
                        .background(Capsule().fill(.black.opacity(0.5)))
                }
                Spacer()

                if let e = model.cameraError {
                    banner(e, color: Brand.danger)
                } else if let f = model.failMessage {
                    banner(f, color: Brand.danger)
                }

                VStack(spacing: 10) {
                    Text(model.capturing ? "Ölçülüyor, kıpırdamayın…" : model.analysis.hint)
                        .font(.headline).foregroundColor(Brand.cream)
                    HStack(spacing: 16) {
                        if let z = model.analysis.distanceMM {
                            Text("Uzaklık \(RingSize.fmt(z / 10, 0)) cm")
                        }
                        if let w = model.analysis.baseWidthMM {
                            Text("Genişlik \(RingSize.fmt(w)) mm")
                        }
                    }
                    .font(.subheadline.monospacedDigit()).foregroundColor(Brand.dim)
                    if model.capturing {
                        ProgressView(value: model.progress).tint(Brand.gold)
                    }
                    FingerPicker(model: model).disabled(model.capturing)
                    GoldButton(title: "Ölç", enabled: !model.capturing && model.cameraError == nil) {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        model.startCapture()
                    }
                }
                .padding(18)
                .background(RoundedRectangle(cornerRadius: 22).fill(.black.opacity(0.6)))
            }
            .padding(16)
        }
    }

    private func banner(_ t: String, color: Color) -> some View {
        Text(t).font(.subheadline).foregroundColor(Brand.bg)
            .padding(12).frame(maxWidth: .infinity)
            .background(RoundedRectangle(cornerRadius: 14).fill(color))
    }
}

struct ResultView: View {
    @ObservedObject var model: MeasureModel
    let r: MeasureResult
    @State private var showDetails = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("\(r.finger.title) parmağı").font(.headline).foregroundColor(Brand.dim)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Türkiye ölçüsü").font(.subheadline).foregroundColor(Brand.dim)
                    Text("\(Int(RingSize.tr(circumference: r.recommendedCirc).rounded()))")
                        .font(.system(size: 72, weight: .semibold, design: .serif))
                        .foregroundColor(Brand.gold)
                    Text("Hesaplanan: \(RingSize.fmt(RingSize.tr(circumference: r.recommendedCirc)))")
                        .font(.subheadline).foregroundColor(Brand.dim)
                }

                VStack(spacing: 0) {
                    row("Parmak genişliği", "\(RingSize.fmt(r.baseWidthMM, 2)) mm  ±\(RingSize.fmt(r.uncertaintyMM, 2))")
                    row("Tahmini çevre", "\(RingSize.fmt(r.baseCirc)) mm")
                    if let k = r.knuckleWidthMM, let kc = r.knuckleCirc {
                        row("Boğum genişliği", "\(RingSize.fmt(k, 2)) mm")
                        row("Boğum çevresi", "\(RingSize.fmt(kc)) mm")
                    }
                    row("Önerilen iç çevre", "\(RingSize.fmt(r.recommendedCirc)) mm")
                    row("ABD ölçüsü", RingSize.fmt(RingSize.us(circumference: r.recommendedCirc), 1))
                    row("Avrupa ölçüsü", RingSize.fmt(RingSize.eu(circumference: r.recommendedCirc), 0))
                }
                .background(RoundedRectangle(cornerRadius: 18).fill(Brand.surface))

                if !r.consistent {
                    Text("Ölçümler kendi aralarında biraz tutarsız çıktı. Daha sabit tutarak tekrar ölçmeniz iyi olur.")
                        .font(.subheadline).foregroundColor(Brand.danger)
                }

                Text("Parmak genişliği doğrudan ölçülür. Çevre, parmak kesitinin ortalama şekline göre tahmin edilir; bu yüzden numara ±0,5 sapabilir.")
                    .font(.footnote).foregroundColor(Brand.dim)

                DisclosureGroup(isExpanded: $showDetails) {
                    VStack(spacing: 0) {
                        row("Sensör", r.source.rawValue)
                        row("Geçerli kare", "\(r.frames) / \(r.totalFrames)")
                        row("Kareler arası saçılma", "\(RingSize.fmt(r.spreadMM, 2)) mm")
                        row("Ölçüm uzaklığı", "\(RingSize.fmt(r.distanceMM / 10, 1)) cm")
                        row("Net kenar oranı", "%\(Int((r.sharpRatio * 100).rounded()))")
                        row("Derinlik haritası", "\(Int(r.depthSize.width))×\(Int(r.depthSize.height))")
                        row("Görüntü", "\(Int(r.videoSize.width))×\(Int(r.videoSize.height))")
                    }
                } label: {
                    Text("Teknik ayrıntılar").foregroundColor(Brand.cream)
                }
                .tint(Brand.gold)

                GoldButton(title: "Tekrar ölç") { model.measureAgain() }

                Button {
                    let tr = Int(RingSize.tr(circumference: r.recommendedCirc).rounded())
                    if let url = URL(string: "https://saruhan2317-jpg.github.io/yuzuk-deneme/?olcu=\(tr)") {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    Text("Bu ölçüyle yüzük dene")
                        .font(.headline).foregroundColor(Brand.gold)
                        .frame(maxWidth: .infinity).padding(.vertical, 14)
                        .overlay(Capsule().stroke(Brand.gold, lineWidth: 1.5))
                }
            }
            .padding(24)
        }
    }

    private func row(_ k: String, _ v: String) -> some View {
        HStack {
            Text(k).foregroundColor(Brand.dim)
            Spacer()
            Text(v).foregroundColor(Brand.cream).monospacedDigit()
        }
        .font(.subheadline)
        .padding(.horizontal, 16).padding(.vertical, 12)
    }
}
