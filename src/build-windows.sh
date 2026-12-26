#!/usr/bin/env bash
set -euo pipefail
zig=work/zig-wheel/ziglang/zig
sed 's/"EventToken.h"/<eventtoken.h>/' work/wv/build/native/include/WebView2.h > work/webview.h
"$zig" rc /fo work/icon.res -- src/windows/SmitPDF.rc
"$zig" cc -Iwork -target x86_64-windows-gnu -O2 -s -Wl,--subsystem,windows src/windows/SmitPDF.c work/icon.res -o work/SmitPDF.exe -lshlwapi -lshell32 -lole32 -luuid -luser32
objdump -p work/SmitPDF.exe |grep -E 'DLL Name|Subsystem'
python3 - <<'PY'
from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
with ZipFile("dist/SmitPDF-Windows.zip","w",compression=ZIP_DEFLATED, compresslevel=7) as z:
    for f in ["work/SmitPDF.exe","work/wv/build/native/x64/WebView2Loader.dll","dist/SmitPDF.html","src/windows/START.txt","work/wv/LICENSE.txt","work/wv/NOTICE.txt"]:
        z.write(f, "Smit PDF/"+Path(f).name)
PY
