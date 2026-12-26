#!/usr/bin/env bash
set -euo pipefail
sdk="${SDK_JAR:-work/adk/android-35/android.jar}"
build="${BUILD_TOOLS:-work/adk/build/android-15}"
app=src/android
out=work/android-release
mkdir -p "$out/classes" "$out/dex" dist
"$build/aapt2" compile --dir "$app/res" -o "$out/res.zip"
"$build/aapt2" link -I "$sdk" -o "$out/base.apk" --manifest "$app/AndroidManifest.xml" -A work/assets "$out/res.zip"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$sdk" -d "$out/classes" "$app/MainActivity.java"
"$build/d8" --min-api 26 --release --lib "$sdk" --output "$out/dex" $(find "$out/classes" -type f -name '*.class')
zip -q -j "$out/base.apk" "$out/dex/classes.dex"
"$build/zipalign" -f -p 4 "$out/base.apk" "$out/aligned.apk"
umask 077
keydir="${KEY_DIR:-work/private}"
mkdir -p "$keydir"
if [[ ! -e "$keydir/SmitPDF.p12" ]];then
  python3 -c "import secrets;print(secrets.token_urlsafe(42))" > "$keydir/pass"
  keytool -genkeypair -keystore "$keydir/SmitPDF.p12" -alias smitpdf -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 11000 -dname "CN=Smit PDF, O=Smit PDF, C=IN" -storetype PKCS12 -storepass:file "$keydir/pass"
fi
"$build/apksigner" sign --ks "$keydir/SmitPDF.p12" --ks-pass "file:$keydir/pass" --v4-signing-enabled false --out dist/SmitPDF.apk "$out/aligned.apk"
chmod 644 dist/SmitPDF.apk
"$build/apksigner" verify --verbose --print-certs dist/SmitPDF.apk
"$build/zipalign" -c 4 dist/SmitPDF.apk
"$build/aapt2" dump badging dist/SmitPDF.apk | head -22
ls -lh dist/*apk
