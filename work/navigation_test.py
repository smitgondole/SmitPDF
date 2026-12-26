"""Functional checks for the orientation decision and upload navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from time import monotonic
import pymupdf as fitz
import sys
W=Path('work')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
    phone='mobile' in sys.argv
    p=b.new_page(viewport={'width':360,'height':740} if phone else {'width':1280,'height':790},has_touch=phone,is_mobile=phone)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.set_default_timeout(13500)
    act=p.tap if phone else p.click
    def ready():p.wait_for_function('()=>!!S.doc&&!S.loading&&!S.opening&&!S.busy')
    def snap(n):p.screenshot(path=str(W/(n+('-mobile' if phone else '-desktop')+'.png')))
    def home():
        p.wait_for_function('()=>!S.doc&&!S.opening&&!S.busy&&!document.querySelector("#dialog").open')
        assert p.locator('#open').is_visible() and p.evaluate("S.undo.length+S.pages.length+S.lines.length") == 0
    def choose(file='sample'):
        p.set_input_files('#pick','work/'+file+'.pdf')
        p.wait_for_selector('#edit-original')
        assert not p.evaluate('!!S.doc')
    def save(target):
        act('#export')
        with p.expect_download() as dl:act('#save')
        dl.value.save_as(target)
        act('#done')
    try:
        p.goto(Path('dist/SmitPDF.html').resolve().as_uri())
        p.evaluate("window.detectorCalls=0;window.realDetector=analyze;analyze=async(...args)=>{detectorCalls++;return realDetector(...args)};void 0")
        choose()
        snap('choice')
        if phone:p.evaluate('window.backSmit()')
        else:p.keyboard.press('Escape')
        home()
        choose('mix')
        t=monotonic();act('#edit-original');ready()
        print('250-page original opened in',round(monotonic()-t,2),'s')
        assert p.evaluate("S.pages.length===250&&S.pages.every(p=>!p.rot&&!p.turn&&!p.review)&&!visionReady&&!detectorCalls")
        if not phone:p.wait_for_selector('.thumb img')
        snap('asis')
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        raw=W/('untouched'+str(phone)+'.pdf')
        save(raw)
        assert raw.read_bytes()==(W/'mix.pdf').read_bytes()
        print('Original output byte-identical')
        act('#back-upload');home()
        choose();act('#edit-original');ready()
        assert p.evaluate('current().w>current().h')
        act('#ccw');ready()
        assert p.evaluate('current().rot===270&&S.lines.length>0')
        act('#back-upload');act('#stay');ready()
        assert p.evaluate('current().rot===270&&S.pages.length===5')
        act('#undo');ready()
        assert p.evaluate('current().rot===0')
        act('#back-upload');home()
        choose();act('#edit-original');ready()
        p.fill('#number','4');p.press('#number','Enter');ready()
        p.wait_for_selector('.line')
        p.locator('.line').nth(2).click()
        p.fill('#words','TESTEDIT')
        act('#apply');act('#back-upload');act('#stay')
        assert p.evaluate("current().edits[0].text==='TESTEDIT'&&!detectorCalls")
        edited=W/('edited-asis'+str(phone)+'.pdf')
        save(edited)
        a=fitz.open(W/'sample.pdf');d=fitz.open(edited)
        assert [pg.rotation for pg in d]==[pg.rotation for pg in a]
        assert 'TESTEDIT' in d[3].get_text()
        act('#back-upload');act('#leave');home()
        print('Edit, stay, manual rotate, undo and re-upload passed')
        choose();act('#orient-pages');ready()
        assert p.evaluate('detectorCalls===5&&S.pages.map(p=>p.rot).join(",")==="270,90,180,0,270"')
        act('#back-upload');act('#leave');home()
        p.evaluate("""async()=>{const data=new DataTransfer();data.items.add(new File([await asset('sample')],'drop.pdf',{type:'application/pdf'}));window.dispatchEvent(new DragEvent('drop',{dataTransfer:data,cancelable:true}))}""")
        act('#edit-original');ready()
        assert p.evaluate("S.file.name==='drop.pdf'&&S.pages.every(p=>!p.rot&&!p.edits.length)&&detectorCalls===5")
        act('#back-upload');home()
        assert not errors,errors
        print('Auto mode, drop and return to upload passed')
    except Exception:
        print(errors,p.locator('body').inner_text()[:850]);snap('failed-navigation');raise
    finally:b.close()
