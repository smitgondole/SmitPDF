from pathlib import Path
from playwright.sync_api import sync_playwright
import time,sys,os, json
from pprint import pprint
import pymupdf as fitz
W=Path('work')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 ismobile='mobile' in sys.argv
 page=b.new_page(viewport={'width':395,'height':800} if ismobile else {'width':1320,'height':840},device_scale_factor=1,has_touch=ismobile,is_mobile=ismobile)
 page.on('pageerror',lambda e:print('!!',e))
 page.on('console',lambda e:print(e.type,e.text[:170])if 'onnxruntime' not in e.text else None)
 page.on('requestfailed',lambda r:print('requestfailed',r.url[:90],r.failure))
 page.set_default_timeout(23000)
 def goto():
  page.goto(Path('dist/SmitPDF.html').resolve().as_uri() if 'http' not in sys.argv else 'http://localhost:8104/index.html')
 def snap(n):
  page.wait_for_timeout(260);page.screenshot(path='work/'+n+('m' if ismobile else '')+'.png')
 def click(s):page.click(s,timeout=5000)
 def ready():
  page.wait_for_function('''()=>S.doc&&!S.loading&&!S.busy''',timeout=85000)
  page.wait_for_timeout(100)
 def save(n,fields=False):
  click('#export')
  if fields:page.check('input[value=fields]')
  with page.expect_download(timeout=35000) as download:click('#save')
  download.value.save_as(W/(n+'.pdf'))
  d=fitz.open(W/(n+'.pdf'));print(n,len(d),d[0].rect,'fields',len(list(d[0].widgets())),d[0].get_text()[:130])
  d[0].get_pixmap().save(str(W/(n+'.png')));click('#done')
 try:
  goto();snap('welcome')
  if 'photo' in sys.argv:
   page.set_input_files('#photos','work/photo.jpg');ready();snap('photo')
   print('ocr lines',page.evaluate("S.lines.length"))
   page.locator('.line').nth(2).click();page.fill('#words','Sample invoice');click('#apply')
   save('photo-normal');save('photo-fillable',True)
  elif 'mix' in sys.argv:
   page.set_input_files('#pick','work/mix.pdf');click('#orient-pages');ready();snap('full')
   out=page.evaluate('S.pages.map(p=>[p.rot,p.review])')
   print('rotated, flagged',sum(bool(x[0]) for x in out),sum(x[1] for x in out))
   save('full')
   d=fitz.open('work/full.pdf')
   print('wrong',[(i+1,pg.rotation,expect)for i,(pg,expect)in enumerate(zip(d,json.load(open('work/expected.json')))) if pg.rotation!=expect[1] or (pg.rect.width>pg.rect.height)!=expect[2]][:10])
  else:
   click('#sample');click('#orient-pages');ready();snap('desk')
   print('pages',page.evaluate("S.pages.map(p=>[p.rot,p.review])"))
   print('lines',page.evaluate("S.lines.map(t=>t.text).slice(0,4)"))
   if ismobile:
    click('#list');snap('pages');click('#close-rail')
   page.locator('.line').nth(2).click();page.fill('#words','Edited by Smit');snap('editing');click('#apply')
   click('#undo');ready();print('undo',page.evaluate('current().edits.length'));click('#redo');ready();print('redo',page.evaluate('current().edits.length'))
   click('#next');ready();click('#read');click('#go-read');ready();snap('scan')
   print('ocr lines',page.evaluate('S.lines.length'))
   save('edited');save('fields',True)
 except:
  snap('fail');print(page.locator('body').inner_text()[:1000]);raise
 finally:b.close()
