# Release & Distribution Checklist

## Android (Google Play Store & Direct APK)
- [x] `applicationId`: `com.unfold.viewer`, `versionCode 2`, `versionName "2.0.0"`, `minSdkVersion = 24`, `targetSdkVersion = 35`
- [x] Release `INTERNET` permission stripped via `tools:node="remove"`
- [x] `allowBackup="false"`, `usesCleartextTraffic="false"`, `network_security_config.xml`
- [x] ProGuard/R8 minification (`enableProguardInReleaseBuilds = true`) & resource shrinking enabled
- [x] ABI splits configured (`armeabi-v7a`, `arm64-v8a`, universal APK)
- [x] Custom `unfold.` launcher icons & minimal splash screen generated
- [ ] Configure private release upload keystore in `android/keystore.properties` (never commit secrets to git)
- [ ] Generate signed `.aab` (`./gradlew bundleRelease`) and upload to Google Play Console

## iOS (Apple App Store & TestFlight)
- [x] Bundle ID `com.unfold.viewer`, `min_ios_version_supported` (`15.1`)
- [x] Complete AppIcon asset set (`AppIcon.appiconset`) & `LaunchScreen.storyboard`
- [x] `PrivacyInfo.xcprivacy` and `NSAppTransportSecurity` (`NSAllowsArbitraryLoads = false`)
- [ ] Run `bundle exec pod install` on macOS with Xcode >= 16.1
- [ ] Add `UnfoldNative` Swift bridge for iOS `PDFKit` / `Vision` OCR / `CryptoKit` Vault before archiving
- [ ] Archive in Xcode and distribute via TestFlight / App Store Connect
