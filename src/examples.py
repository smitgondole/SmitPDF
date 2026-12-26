import pymupdf as fitz, random, io
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from pathlib import Path
W=Path("work")
ink="#1c3041"
warm="#db5035"
grey="#596b78"
def design(j,wide=False):
    b=io.BytesIO()
    w,h=(842,595) if wide else (595,842)
    c=canvas.Canvas(b,pagesize=(w,h))
    def text(x,y,t,size=12,color=ink,font="Helvetica"):
        c.setFillColor(HexColor(color))
        c.setFont(font,size)
        c.drawString(x,h-y,t)
    def line(y):
        c.setStrokeColor(HexColor('#c6d0d4'))
        c.line(48,h-y,w-48,h-y)
    text(48,56,"NORTHLINE   /   FIELD NOTES",11,warm,"Helvetica-Bold")
    text(w-138,56,"EDITION   04",10,grey)
    line(79)
    text(48,144,"The reading room",34,ink,"Times-Bold")
    text(48,179,"Pune, Maharashtra     /     Project brief",15,grey)
    paras=[("A quieter place to study",["The new reading room has space for forty students. Tall windows let in",
      "morning light, and bookshelves separate the tables from the entrance.",
      "Two small rooms are available for group discussions."]),
      ("Opening hours",["Monday to Friday, 8 am to 8 pm. The desk closes at 6 pm on Saturday.",
      "Use your student card to borrow a book or reserve a group table."]),
      ("Borrowing books",["Each student may take three books home for up to two weeks.",
      "Return them to the desk beside the front door. The reading room",
      "also has a small collection of maps and local newspapers."])]
    y=232
    for title,ls in paras[:2 if wide else 3]:
        text(48,y,title,16,ink,"Helvetica-Bold")
        y+=31
        for l in ls:
            text(48,y,l,13,ink)
            y+=22
        y+=39
    line(h-81)
    text(48,h-50,"Northline Archive",10,grey)
    text(w-84,h-50,f"{j:03}",11,warm,"Helvetica-Bold")
    c.showPage()
    c.save()
    return fitz.open(stream=b.getvalue(),filetype='pdf')
def scan(src,rot=0):
    d=fitz.open()
    pix=src[0].get_pixmap(matrix=fitz.Matrix(2,2).prerotate(rot))
    jpeg=pix.tobytes('jpeg',jpg_quality=88)
    p=d.new_page(width=pix.width/2,height=pix.height/2)
    p.insert_image(p.rect,stream=jpeg)
    if not rot:(W/"photo.jpg").write_bytes(jpeg)
    return d
def demo():
    result=fitz.open()
    for i,angle in enumerate([90,270,180,0,90]):
        page=design(i+1,i==3)
        if i in [1,2]:page=scan(page,angle)
        else:page[0].set_rotation(angle)
        result.insert_pdf(page)
    result.save(W/"sample.pdf",garbage=4,deflate=True)
def mix():
    d=fitz.open()
    import json
    expected=[]
    r=random.Random(140)
    for i in range(250):
        wide=i%7==0
        p=design(i+1,wide)
        raw=r.choice([0,90,180,270])
        emb=r.choice([0,90,180,270]) if i%3==0 else 0
        if i%3==0:p=scan(p,emb)
        elif i%5==0:
            emb=90
            src=p
            p=fitz.open()
            page=p.new_page(width=src[0].rect.height,height=src[0].rect.width)
            page.show_pdf_page(page.rect,src,0,rotate=-emb)
        p[0].set_rotation(raw)
        d.insert_pdf(p)
        expected.append([(360-(raw+emb))%360,(360-emb)%360,wide])
    (W/"expected.json").write_text(json.dumps(expected))
    d.save(W/"mix.pdf",garbage=4,deflate=True)
demo()
mix()
