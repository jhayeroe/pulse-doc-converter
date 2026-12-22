# Pulse Doc Converter

Pulse Doc Converter is a public GitHub Pages website for quick image/PDF conversion, plus a Windows desktop app for Word files.

Website: https://jhayeroe.github.io/pulse-doc-converter/

## Current behavior

- The website accepts pasted or selected images and PDFs. Images can be saved as PDF or JPG; PDF pages can be saved as separate 200-DPI JPG files. No ZIP is created.
- PDF files can receive a visible signature drawn with a mouse or touch screen, or uploaded as a PNG/JPG. Users can place it on upright pages, resize it, and save a separate signed copy. This is a visual signature mark, not a certificate-based digital signature.
- Website conversions happen in the browser. Documents are not uploaded to a conversion server.
- Word `.doc` and `.docx` files are rendered by Microsoft Word through Windows automation, preserving the document's pagination and layout as closely as Word's PDF export allows.
- PDF output is written beside the original Word file with the same base filename.
- JPG output renders every PDF page at 200 DPI and saves separate files (`name_1.jpg`, `name_2.jpg`, …). No ZIP is created.
- Pasted or selected images can be saved as JPG or placed on a PDF page.
- Clipboard images use Save As because they do not have an original file location.

## Requirements

- Windows 10 or 11
- Microsoft Word desktop installed and activated

## Development

```sh
npm install
npm start
```

Build a Windows installer with `npm run dist:win` on Windows. Word automation requires Microsoft Word and will not work on macOS/Linux.

Build the static website with `npm run build:site`. GitHub Actions publishes it to GitHub Pages after changes to the website or its build configuration.

## Privacy

Conversion runs on the user's computer. Documents are not uploaded to a server.

## Install from Chrome (recommended: PWA)

Open https://jhayeroe.github.io/pulse-doc-converter/ in Chrome and choose **Install app** (from the website or Chrome's menu). This creates an installed, standalone web app on compatible devices, not just a URL shortcut. No APK download or separate signing key is required. Chrome may fall back to a shortcut if the device or installation service does not support a full web app installation.

On Android, select a PDF or supported image in the phone's file manager, use **Share**, and choose **Pulse Doc Converter**. The file is received on-device and PDFs open directly in the viewer/signature editor. Android Chrome does not currently offer native PDF **Open with** associations via the web File Handling API. Supported desktop browsers can register the installed app to open PDF files directly.

The app shell and PDF/conversion libraries are cached after the first successful online visit. Offline conversion and signing work locally; when updated, the next app launch after closing older instances uses the new version. The PDF or image received via Share is transferred temporarily through local IndexedDB and removed when read; abandoned handoffs are purged after their ten-minute expiry on a subsequent app interaction. The sharing path accepts one supported file up to 100 MB; larger files can be selected through the normal file picker subject to device resources.

The signature editor retains automatic crop, light-paper background removal, proportional resizing, and signed-copy export.

## Legacy optional Android APK (Android 10 and newer)

The Android edition uses the same locally bundled converter and PDF signature interface as the website. No document upload or conversion server is needed. It registers as a handler for `application/pdf` so the file manager's **Open with** and **Share** options can open a PDF directly in the viewer. Supported PDFs can also be selected within Pulse and opened using **Open & sign PDF**. Use a current Android System WebView.

Downloads are written to **Downloads/Pulse Doc Converter**. The original document stays unchanged when saving a signed copy. Uploaded signatures on light paper are cleaned and automatically cropped to their visible edges; drawings and transparent PNGs are trimmed too. The resize slider and red corner handle preserve the cropped aspect ratio and constrain the signature to the visible PDF page. Lighting/shadows, dark backgrounds, and very faint ink can affect automatic extraction. Signing rotated pages is not yet supported.

If intentionally testing the legacy native wrapper, download Android APKs from [Releases](https://github.com/jhayeroe/pulse-doc-converter/releases). Debug previews have a separate `com.rs8.pulse.docconverter.preview` ID and temporary signing certificate. They should not be treated as permanently updatable installations. The production application ID is `com.rs8.pulse.docconverter`.

### Android build and stable signing

The optional native GitHub Actions workflow is manual-only and builds the web assets and Android project and runs signature tests. To release a permanently updatable APK, configure the following repository Actions secrets using a private, securely backed-up Android release keystore (never commit it):
- `PULSE_ANDROID_KEYSTORE_B64`
- `PULSE_ANDROID_STORE_PASSWORD`
- `PULSE_ANDROID_KEY_ALIAS`
- `PULSE_ANDROID_KEY_PASSWORD`

Without those secrets, Actions publishes an internal-test preview APK only. Use the same release key for every production update and increase `versionCode` and `versionName` in `android/app/build.gradle` before each new production release.

Local development (JDK 17, Gradle 8.10.2, Android SDK 35):
```sh
npm install
npm run test:signature
npm run build:android-web
gradle -p android :app:assembleDebug
```
