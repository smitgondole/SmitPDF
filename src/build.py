"""Package workstation and Android assets. Paths relative to the project root."""
import re, gzip, base64, json, hashlib, html, os
from pathlib import Path
W=Path("work")
S=Path("src")
D=Path("dist")
D.mkdir(exist_ok=True)
A=W/"assets"
A.mkdir(exist_ok=True)
N=W/"node_modules"
P=N/"pdfjs-dist"
def b64(data): return base64.b64encode(data).decode()
def data(path):return path.read_bytes()
def gz(data):return gzip.compress(data,compresslevel=5,mtime=0)
packs={}
def pack(key, raw):
    if isinstance(raw,Path): raw=data(raw)
    packs[key]=raw
    d=A/key
    if not d.exists() or d.read_bytes()!=raw:d.write_bytes(raw)
assert hashlib.sha256(data(W/"ori.onnx")).hexdigest()=="af9a0a4f317ff0709ce752067807f819cb15d883f8ecad89f28df1c6ee2d9c92"
pack("model",W/"ori.onnx")
ort=(N/"onnxruntime-web/dist/ort.wasm.bundle.min.mjs").read_text()
assert "Za as default" in ort
pack("ort",("/* Adapted for classic offline workers. */\n"+ort.split("export{qo as InferenceSession")[0].replace("if(a)return[void 0,Rn]", "return[void 0,Rn]").replace("import.meta.url",'"https://smit.invalid/ort.mjs"')+"self.ort=Za;\n").encode())
pack("wasm",N/"onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")
pack("pdfjs",P/"legacy/build/pdf.min.mjs")
worker=data(P/"legacy/build/pdf.worker.min.mjs").replace(b"export{WorkerMessageHandler};",b"").replace(b"import.meta.url",b"self.location.href")
marker=b"fontFamily:e.fallbackName,ascent:e.ascent,descent:e.descent,vertical:e.vertical"
assert worker.count(marker)==1
worker=worker.replace(marker,marker+b",face:smitTypeface(e)")
pack("worker",b"/* Modified PDF.js for classic workers and local font matching. */\n"+data(S/"pdf-fonts.js")+b"\n"+worker)
pack("pdflib",N/"pdf-lib/dist/pdf-lib.min.js")
pack("fontkit",N/"@pdf-lib/fontkit/dist/fontkit.umd.min.js")
pack("deva",W/"Deva.ttf")
pack("tess",N/"tesseract.js/dist/tesseract.min.js")
pack("tworker",data(N/"tesseract.js-core/tesseract-core-simd-lstm.wasm.js")+b"\n;\n"+b"/* Use language code for in-memory traineddata. */"+data(N/"tesseract.js/dist/worker.min.js").replace(b'?t:t.data})).join("+")', b'?t:t.code})).join("+")'))
for l in ['eng','mar','hin']:pack(l,N/("@tesseract.js-data/"+l+"/4.0.0_best_int/"+l+".traineddata.gz"))
for dn in ['standard_fonts','cmaps','wasm']:
    info={p.name:b64(p.read_bytes()) for p in (P/dn).iterdir() if p.suffix in ['.bcmap','.pfb','.ttf','.wasm']}
    pack("pdf"+dn,json.dumps(info,separators=(',',':')).encode())
pack("sample",W/"sample.pdf")
licenses="Smit PDF 1.1  •  Third-party components\n\nDocument orientation model – PaddlePaddle PP-LCNet_x1_0_doc_ori_onnx, Apache 2.0\nhttps://huggingface.co/PaddlePaddle/PP-LCNet_x1_0_doc_ori_onnx\nTesseract.js, Tesseract OCR and traineddata (eng, mar, hin) – Apache 2.0\nMozilla PDF.js – Apache 2.0\n\n"
for f in [P/"LICENSE",N/"tesseract.js-core/LICENSE",*sorted((P/"standard_fonts").glob("LICENSE*")),*sorted((P/"wasm").glob("LICENSE*")),*sorted((P/"cmaps").glob("LICENSE*")),N/"pdf-lib/LICENSE.md",W/"fontkit-license",W/"ort-license",N/"@fontsource-variable/inter/LICENSE",W/"noto-license",N/"@fontsource/noto-sans-devanagari/LICENSE",N/"lucide/LICENSE",*sorted((N/"tesseract.js/dist").glob("*.LICENSE.txt"))]:
    licenses+="\n\n"+str(f).replace("work/node_modules/","").replace("work/","")+"\n\n"+f.read_text()
families=json.loads((W/'fonts.json').read_text())
files=json.loads((W/'woff.json').read_text())
for i,filename in enumerate(files):pack('face'+str(i),W/'faces'/filename)
pack("metrics",W/"metrics.bin")
for entry in families:
    directory=W/"faces"/entry["id"]
    meta=json.loads((directory/'meta.json').read_text())
    licenses+="\n\n"+entry["name"]+" • Fontsource • "+meta['url']+"\n"+(directory/'LICENSE').read_text()
pack("licenses",licenses.encode())
icons={}
for name in """file-up file-text file-down file-scan image-plus image images lock-keyhole shield-check circle-question-mark x arrow-up-right chevron-right chevron-left chevron-down arrow-right arrow-left arrow-down-to-line scan-text scan-line wand-sparkles rotate-ccw rotate-cw undo-2 redo-2 zoom-in zoom-out minus plus maximize minimize panel-left panels-top-left mouse-pointer-2 type highlighter pen-line eraser copy-check clipboard-copy text-cursor text-select trash-2 bold italic grip-horizontal move expand shrink circle-check check check-check triangle-alert circle-alert circle-dashed loader-circle list-filter file-pen-line square-dashed-mouse-pointer replace pencil ruler download folder-open signature eye eye-off settings-2 crop file-check-corner move-up-right scan-search palette swatch-book chevrons-right arrow-up-from-line book-open move-diagonal-2 scan-eye mouse-pointer-click picture-in-picture frame code-xml""".split():
    f=N/f"lucide/dist/esm/icons/{name}.js"
    if not f.exists():print("unknown",name);continue
    spec=json.loads(re.sub(r"([a-zA-Z0-9]+): ",r'"\1": ',re.search(r'const \S+ = (\[[\s\S]+?\]);',f.read_text())[1]))
    icons[name]=''.join('<'+tag+' '+' '.join(k+'="'+html.escape(str(v))+'"' for k,v in attrs.items())+'/>' for tag,attrs in spec)
def read(name):return (S/name).read_text()
def icon(name):return '<svg aria-hidden="true" viewBox="0 0 24 24" class="ic">'+icons[name]+'</svg>'
template=read('index.html').replace("/*STYLE*/",read('style.css')).replace("@DEVANAGARI@",b64(data(N/"@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff2"))).replace("@INTER@",b64(data(N/"@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"))).replace("@LOGO@",read('logo.svg')).replace("@FAVICON@",b64(data(S/"logo.svg")))
template=re.sub(r'\{\{([a-z0-9-]+)\}\}',lambda m:icon(m[1]),template)
template=template.replace("/*SCRIPT*/","const FAMILIES="+json.dumps(families,separators=(',',':'))+";const ICONS = "+json.dumps(icons)+";\n"+'\n'.join(read(f+'.js') for f in ['engine','fonts','export','ui','edit']))
(A/'index.html').write_text(template.replace("<!--PACKS-->",""))
def enc(k,v):
    name=W/("cache_"+k)
    sig=hashlib.sha256(v).hexdigest()
    if not name.exists() or name.read_text()[:64]!=sig:name.write_text(sig+b64(gz(v)))
    return '<script type="application/octet-stream" id="data-'+k+'">'+name.read_text()[64:]+'</script>'
(D/"SmitPDF.html").write_text(template.replace("<!--PACKS-->",'\n'.join(enc(k,v) for k,v in packs.items())))
print("Windows HTML", (D/"SmitPDF.html").stat().st_size, "bytes")
