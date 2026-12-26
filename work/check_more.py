from pathlib import Path
from playwright.sync_api import sync_playwright
import pymupdf as fitz
from pypdf import PdfReader
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport={'width':1250,'height':840})
 page.on('pageerror',lambda e:print('!!',e))
 page.on('console',lambda e:print(e.type,e.text[:175]) if 'onnxruntime' not in e.text else None)
 page.set_default_timeout(25000)
 def click(s):page.click(s,timeout=4500)
 def ready():page.wait_for_function("()=>S.doc&&!S.busy&&!S.loading");page.wait_for_timeout(120)
 def goto():page.goto(Path('dist/SmitPDF.html').resolve().as_uri())
 def save(n,is_form):
  click('#export')
  if is_form:page.check("input[value=fields]")
  with page.expect_download(timeout=18000) as dl:click('#save')
  dl.value.save_as('work/'+n+'.pdf')
  d=fitz.open('work/'+n+'.pdf')
  print(n,'pages',len(d),'widgets',len(list(d[0].widgets())),'fields',len(PdfReader('work/'+n+'.pdf').get_fields() or {}))
  d[0].get_pixmap().save('work/'+n+'.png')
  click('#done')
 try:
  goto()
  page.set_input_files('#pick','work/photo-fillable.pdf');click('#edit-original');ready()
  print('existing fields',page.evaluate('S.lines.length'))
  page.locator('.line').nth(0).click()
  page.fill('#words','Updated field');click('#apply')
  save('secondexport',True)
  goto()
  click('#sample');click('#orient-pages');ready()
  paper=page.locator('#paper').bounding_box()
  def drag(tool,x,y,w,h):
   click('[data-tool="'+tool+'"]')
   stage=page.mouse
   stage.move(paper['x']+paper['width']*x,paper['y']+paper['height']*y)
   stage.down();stage.move(paper['x']+paper['width']*(x+w),paper['y']+paper['height']*(y+h),steps=7);stage.up()
  drag('highlight',.08,.148,.45,.03)
  drag('cover',.135,.269,.05,.01)
  drag('draw',.6,.85,.2,.07)
  drag('lift',.06,.04,.25,.032)
  click('#apply')
  page.set_input_files('#insert','work/icons/full.png');page.wait_for_timeout(250)
  drag('text',.65,.09,0,0)
  page.fill('#words','Pune Project')
  click('#apply')
  print('tools',page.evaluate('current().edits.map(e=>e.kind)'))
  save('moretools',False)
  for lang,txt in [('hin','मेरा नाम स्मित है'),('mar','माझे नाव स्मित आहे')]:
   goto()
   page.select_option('#lang',lang+'+eng')
   page.evaluate("""async t=>{
    await document.fonts.load("50px Deva",t);
    const c=board(1000,1420),ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle="black";ctx.font="52px Deva";
    for(let y=150;y<1200;y+=120)ctx.fillText(t,120,y);
    await openFiles([new File([await jpeg(c)],'dev.jpg',{type:'image/jpeg'})]);
   }""",txt)
   ready();print(lang,page.evaluate("S.lines.slice(0,2)"))
   if page.locator('.line').count(): save(lang+'test',True)
 except:
  print(page.locator('body').inner_text()[:1200]);raise
 finally:b.close()
