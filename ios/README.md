# Yüzük Ölçü (iPhone)

LiDAR (Pro modeller) ya da Face ID derinlik kamerasıyla parmak genişliğini ölçüp yüzük numarası veren SwiftUI uygulaması.

- Derleme: `.github/workflows/ios.yml`, GitHub'ın macOS sunucusunda XcodeGen + xcodebuild ile imzasız derler.
- Son derleme: https://github.com/saruhan2317-jpg/yuzuk-deneme/releases/download/ios-son/YuzukOlcu.ipa
- Kurulum: Windows'ta Sideloadly + ücretsiz Apple kimliği (7 günde bir yeniden kurulur).

Ölçüm: Vision eklem noktaları → parmağa dik çizgiler → derinlik haritasında kaba kenar → tam çözünürlüklü görüntüde parlaklık geçişiyle ince kenar → piksel × uzaklık / odak uzaklığı = mm. Çevre ≈ 3,08 × genişlik, TR ölçüsü = çevre − 40.
