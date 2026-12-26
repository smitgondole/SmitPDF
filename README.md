# Smit PDF 1.1

This project builds an offline editor for desktop browsers, Windows x64 and Android. Open src/windows/START.txt for the user guide. All commands below run from this directory in a Linux shell. The source package includes the orientation weights, offline typefaces, sample PDF and third-party notices. It excludes signing credentials.

After picking a PDF, choose Edit as-is to skip orientation detection or Auto-orient pages to run it before editing. Back returns to the upload screen. Export a copy before leaving to keep any edits.

## Build the local editor

Use Python 3.11 or newer and Node.js 22 or 24 with npm.

```bash
npm ci --prefix work --ignore-scripts --no-audit --no-fund
python3 src/build.py
```

Open dist/SmitPDF.html in a recent Chrome or Edge browser. The build also produces work/assets for Android. Scripts adapt the locked versions of PDF.js and ONNX Runtime to local classic workers, and fix in-memory language loading in Tesseract.js. Retest these changes when upgrading dependencies.

## Windows

The Windows wrapper uses WebView2, with a fallback to the standalone file. This build uses Zig 0.13 and Microsoft.Web.WebView2 1.0.3650.58. Install the build tools in a virtual environment. Run the local editor build first.

```bash
python3 -m pip install --target work/zig-wheel ziglang==0.13.0
curl -fLsS https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3650.58/microsoft.web.webview2.1.0.3650.58.nupkg -o work/wv.zip
echo '911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60  work/wv.zip' | sha256sum -c -
unzip -oq work/wv.zip -d work/wv
bash src/build-windows.sh
```

The resulting dist/SmitPDF-Windows.zip contains the x64 executable, loader, HTML, instructions and loader notices. The launcher is unsigned.

## Android

Run the local editor build first. Use the Android SDK platform 35, Build Tools 35.0.0, JDK 21 and zip. The example assumes ANDROID_HOME points to the SDK.

```bash
export SDK_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
export BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
bash src/build-android.sh
```

The script generates a local signing identity at work/private on first use. Back up that folder privately before distributing your own build. Never share it in the public source or APK. Your own key creates a separate signing identity. Use a different package ID for an independent install, or remove any separately signed build before installing yours. Keep that same key and increment versionCode for future updates of your distribution.

The APK bundles all document tools. It uses the system document picker and user-chosen save destinations. It declares no network or broad storage permissions. Use a current Android System WebView with WebAssembly SIMD support.

## Test

Generate fixtures, set up the test browser and run the browser tests in sequence in a disposable Linux workspace.

```bash
python3 -m pip install pymupdf reportlab playwright pypdf fonttools brotli
python3 src/examples.py
(cd work && node --input-type=module -e "import chromium from '@sparticuz/chromium';console.log(await chromium.executablePath())")
python3 -u work/test.py mix
python3 -u work/test.py photo
python3 -u work/test.py mobile
python3 -u work/check_more.py
python3 -u work/navigation_test.py
python3 -u work/navigation_test.py mobile
python3 -u work/font_test.py
python3 -u work/scan_font_test.py
python3 -u work/android_test.py
```

Tests use the browser extracted to /tmp/chromium and produce temporary files under work. The last test loads the assets directly from dist/SmitPDF.apk and simulates its file bridge in a touch browser. Also test on target hardware before wider distribution.

## Implementation

* src/engine.js compares text baselines against page rotation. It classifies scans using multiple views, flags weak predictions, and uses Tesseract for printed text.
* src/ui.js handles page selection, document lifecycle, progress, history and exports.
* src/edit.js contains the editor tools, pointer actions and inspector.
* src/pdf-fonts.js and src/fonts.js map available PDF glyphs and select local typefaces. Scans use OCR word positions, character metrics, relative word widths and a comparison of rendered letter shapes. Font matches on scans, Type 3 outlines and missing characters are estimates. Use the font picker to preview and override a match. App versions with different files in work/faces need a fresh index. Run python3 src/font_index.py with the test dependencies and browser installed, then run the normal build. The bundled index covers 2,909 styles across 219 families. Many are weight and italic variants of variable fonts. Script coverage varies by family.
* src/export.js writes page rotations, text layers, image backgrounds and AcroForm fields. Visual covers are unsuitable for redacting sensitive data.
* src/android and src/windows contain the two native wrappers.

The generated 250-page test uses 84 image pages plus digital pages with different rotation metadata and internal content angles. Its layouts repeat. It checks page mapping and rotation direction, and does not predict accuracy on arbitrary documents.
