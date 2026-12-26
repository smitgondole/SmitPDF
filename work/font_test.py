from pathlib import Path
from playwright.sync_api import sync_playwright
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import pymupdf as fitz
from time import monotonic
from fontTools.ttLib import TTFont as Font
W=Path('work')
c=Canvas('work/type-sample.pdf',pagesize=(650,600))
for i,(fname,bold,italic) in enumerate([('Lato',700,'normal'),('Poppins',400,'normal'),('Tinos',700,'italic'),('Arimo',400,'normal')]):
 stem=fname.lower()
 paths=list((W/'faces'/stem).glob(stem+'-latin-'+str(bold)+'-'+italic+'.woff2')) or list((W/'faces'/stem).glob(stem+'-latin-wght-'+italic+'.woff2'))
 font=Font(paths[0]);font.flavor=None
 if 'fvar' in font:
  from fontTools.varLib.instancer import instantiateVariableFont
  font=instantiateVariableFont(font,{'wght':bold})
 font.save('work/'+fname+'.ttf')
 pdfmetrics.registerFont(TTFont(fname,'work/'+fname+'.ttf'))
 c.setFont(fname,18);c.setFillColorRGB(.1,.18,.25)
 c.drawString(40,550-58*i,'Complete this drawing and confirm the order.')
c.setFont('Helvetica-Bold',22);c.drawString(40,260,'The quick brown fox jumps over the lazy dog')
c.setFont('Times-Italic',19);c.drawString(40,180,'One two three four')
c.save()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport={'width':1370,'height':880})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('console',lambda m:print(m.type,m.text[:150])if 'onnxruntime' not in m.text else None)
 page.set_default_timeout(24000)
 def click(x):page.click(x)
 def ready():page.wait_for_function("()=>!!S.doc&&!S.loading&&!S.busy&&!S.opening")
 def save(n,fields=False):
  click('#export')
  if fields:page.check('input[value=fields]')
  with page.expect_download() as d:click('#save')
  d.value.save_as('work/'+n+'.pdf');click('#done')
  doc=fitz.open('work/'+n+'.pdf');doc[0].get_pixmap(matrix=fitz.Matrix(1.35,1.35)).save('work/'+n+'.png')
  print(n,doc[0].get_text()[:300])
 try:
  page.goto(Path("dist/SmitPDF.html").resolve().as_uri())
  page.set_input_files('#pick','work/type-sample.pdf');click('#edit-original');ready()
  print('font mapping',page.evaluate("[...pdfFaces.values()].map(f=>[f.name,f.map.size,f.id,f.embedded])"))
  print('Lines',page.evaluate("S.lines.map(t=>[t.text,t.faceRef])"))
  for idx in range(6):
   line=page.locator('.line[data-line="t'+str(page.evaluate('S.lines['+str(idx)+'].id.slice(1)'))+'"]')
   line.click()
   page.wait_for_selector('#words')
   print(idx,page.inner_text('#face'),page.inner_text('#font-note'),page.evaluate('[active().fs,active().weight,active().italic,active().scaleX]'))
   if idx==0:
    assert 'Lato' in page.inner_text('#face')
    page.fill('#words','Complete this drawing and confirm the order. Ω')
    assert 'substitute' in page.inner_text('#font-note')
   if idx<=3:
    page.fill('#words','Complete this drawing and confirm the date.')
    print('word replacement',page.evaluate('!!changeSpan(active())'))
   elif idx==4:page.fill('#words','The quick brown cat jumps over the lazy dog')
   else:
    click('#face')
    page.fill('#find-face','Poppins');page.wait_for_selector('#use-font:enabled')
    page.screenshot(path='work/font-dialog.png')
    click('#use-font');page.fill('#words','Set with Poppins Italic')
   click('#apply')
  save('typography');save('typeform',True)
  click('#back-upload');click('#leave')
  page.set_input_files('#photos','work/photo.jpg');ready()
  for i in [2,5]:
   start=monotonic();page.locator('.line').nth(i).click();page.wait_for_selector('#words')
   print('Scan match time',round(monotonic()-start,2),page.inner_text('#face'),page.inner_text('#font-note'))
   assert 'Closest' in page.inner_text('#font-note')
   if i==5:page.fill('#words',page.input_value('#words').replace('morning','evening').replace('forty','fifty'))
   click('#apply')
  save('scanedit')
  print('page errors',errors)
  assert not errors
 except:
  page.screenshot(path='work/font-fail.png')
  print(page.locator('body').inner_text()[:750],errors);raise
 finally:b.close()
