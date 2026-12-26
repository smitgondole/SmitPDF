from playwright.sync_api import sync_playwright
import zipfile,base64,io,pymupdf as f
from urllib.parse import urlparse
with zipfile.ZipFile('dist/SmitPDF.apk') as z, sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 pg=b.new_page(viewport={'width':384,'height':816},is_mobile=True, has_touch=True)
 pg.set_default_timeout(35000)
 def route(r):
  u=urlparse(r.request.url)
  if u.netloc!='appassets.androidplatform.net':
   print('blocked request',u.netloc);r.abort();return
  try:body=z.read('assets'+u.path)
  except:print('missing',u.path);r.abort();return
  r.fulfill(status=200,body=body,content_type="text/html; charset=utf-8" if u.path.endswith('html') else 'application/octet-stream')
 pg.route("**/*",route)
 pg.add_init_script("""window.SmitNative={
  chooseFile(name,length){window.filename=name;window.lengthWant=length;window.chunks=[];setTimeout(()=>window.nativeReady(),0)},
  appendChunk(c){if(c.length>262144)return false;chunks.push(c);return true},
  finishFile(){window.nativeSaved(true,'')},abortFile(){window.nativeSaved(false,'error')}
 }""")
 pg.on('console',lambda m:print(m.text[:180]) if 'onnxruntime' not in m.text else None)
 pg.on("pageerror",lambda e:print(e))
 try:
  pg.goto("https://appassets.androidplatform.net/index.html")
  pg.tap('#sample');pg.tap('#orient-pages')
  pg.wait_for_function('()=>S.doc&&!S.busy&&!S.loading')
  print('rotations',pg.evaluate("S.pages.map(p=>p.rot)"))
  pg.tap('#next');pg.wait_for_function("()=>!S.loading")
  pg.tap('#read');pg.tap('#go-read');pg.wait_for_function("()=>!S.busy&&!S.loading")
  print('lines',pg.evaluate("S.lines.length"))
  pg.locator('.line').nth(5).tap()
  pg.wait_for_selector('#words')
  assert 'Closest visual match' in pg.inner_text('#font-note')
  print('Selected scan font',pg.inner_text('#face'))
  pg.fill('#words',pg.input_value('#words').replace('forty','fifty'))
  pg.tap('#apply')
  pg.tap('#export');pg.tap('#save');pg.wait_for_selector('#done')
  title,size,chunks=pg.evaluate('[filename,lengthWant,chunks]')
  print(title,size,len(chunks))
  pdf=b''.join(base64.b64decode(c) for c in chunks)
  assert size==len(pdf)
  d=f.open(stream=pdf,filetype='pdf')
  print(d.page_count,d[1].get_text()[:120])
  assert 'reading room' in d[1].get_text()
  assert 'fifty' in d[1].get_text()
  pg.tap('#done')
  pg.tap('#back-upload')
  pg.tap('#leave')
  pg.tap('#sample')
  pg.tap('#edit-original')
  pg.wait_for_function('()=>S.doc&&!S.busy&&!S.loading')
  assert pg.evaluate('S.pages.every(p=>p.rot===0)')
  pg.evaluate('window.backSmit()')
  pg.wait_for_selector('#open')
  print("APK asset/transfer simulation passed")
 except:
  print(pg.locator('body').inner_text()[:800]);raise
 finally:b.close()
