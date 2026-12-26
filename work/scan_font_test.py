"""Compare an image of eight known fonts to automatic OCR matches."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from base64 import b64encode

W=Path("work")
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 page=b.new_page(viewport={'width':1370,'height':880})

 fonts=['lato','poppins','arimo','tinos','roboto','inter','montserrat','libre-baskerville']
 css='@page {size:720px 655px;margin:0;} body {margin:35px 30px;color:#172936;} p {font-size:21px;margin:22px 0;}'
 text=''
 for i,f in enumerate(fonts):
  weight=400 if i%2==0 else 700
  p=next(iter(list((W/'faces'/f).glob(f+'-latin-'+str(weight)+'-normal.woff2'))+list((W/'faces'/f).glob(f+'-latin-wght-normal.woff2'))))
  css+='@font-face{font-family:my'+str(i)+';src:url(data:font/woff2;base64,'+b64encode(p.read_bytes()).decode()+');font-weight:'+('100 900' if 'wght' in str(p) else str(weight))+'}'
  text+='<p style="font-family:my'+str(i)+';font-weight:'+str(weight)+'">The morning paper is printed at the library.</p>'
 page.set_content('<style>'+css+'</style>'+text)
 page.evaluate('document.fonts.ready')
 page.pdf(path='work/print.pdf',prefer_css_page_size=True)
 import pymupdf as fitz
 doc=fitz.open('work/print.pdf')
 doc[0].get_pixmap(matrix=fitz.Matrix(2.5,2.5)).save('work/print.png')
 page.goto(Path('dist/SmitPDF.html').resolve().as_uri())
 page.set_input_files('#photos','work/print.png')
 page.wait_for_function('()=>S.doc&&!S.busy&&!S.loading',timeout=90000)
 matches=page.evaluate("""async()=>{
   let out=[];
   for(const t of S.lines){
     const v=await detectFace(t);
     out.push([v?.font,v?.weight])
   }
   return out
 }""")
 expected=[[f,400 if i%2==0 else 700] for i,f in enumerate(fonts)]
 print("Family and weight on this clean fixture",sum(a==b for a,b in zip(matches,expected)),"of",len(expected))
 print("Selected",matches)
 print("Expected",expected)
 assert len(matches)==len(expected) and all(family and weight for family,weight in matches)
 b.close()
