"""Generate the offline font manifest and scan comparison data once when changing the font library."""
from pathlib import Path
import re, json, io, base64, sys
from fontTools.ttLib import TTFont
from playwright.sync_api import sync_playwright
F=Path('work/faces')
catalog=[]
files=[]
for d in sorted(F.iterdir()):
 if not (d/'meta.json').exists():continue
 meta=json.loads((d/'meta.json').read_text())
 assert meta['license']=='OFL-1.1'
 faces=[]
 for file in sorted(d.glob('*-latin-*.woff2')):
  weight,style=file.stem.split('-')[-2:]
  font=TTFont(file,lazy=True)
  if 97 not in font.getBestCmap(): continue
  if weight=='wght':
   axis=next((a for a in font['fvar'].axes if a.axisTag=='wght'),None)
   if not axis:continue
   weights=[w for w in meta['weights'] if axis.minValue<=w<=axis.maxValue]
  else:weights=[int(weight)]
  if not weights:continue
  idx=len(files);files.append(str(file.relative_to(F)))
  deva=file.with_name(file.name.replace('-latin-','-devanagari-'))
  dev=-1
  if deva.is_file():
   dev=len(files);files.append(str(deva.relative_to(F)))
  faces.append([idx,dev,weights,int(style=='italic')])
 if faces:catalog.append({'id':meta['id'],'name':meta['family'],'cat':meta['category'],'faces':faces})
print('families',len(catalog),'styles',sum(len(face[2]) for f in catalog for face in f['faces']),'woff2 files',len(files))
out=Path('work')
def save(k,obj):(out/k).write_text(json.dumps(obj,separators=(',',':')))
save('fonts.json',catalog)
save('woff.json',files)
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-gpu'])
 tab=br.new_page()
 stats=bytearray()
 for n,f in enumerate(catalog):
  for idx,dev,weights,italic in f['faces']:
   buf=tab.evaluate("""async([file,weights])=>{
    const face=new FontFace('testfont',Uint8Array.fromBase64(file),{weight:weights.length===1?String(weights[0]):weights[0]+' '+weights.at(-1)});
    await face.load();document.fonts.add(face);
    const c=document.createElement('canvas');c.width=95*54;c.height=53;
    const g=c.getContext('2d',{willReadFrequently:true}),data=[];
    for(let w of weights){
      g.clearRect(0,0,c.width,c.height);g.font=w+' 32px testfont';g.fontKerning='none';
      for(let i=0;i<95;i++){
        const ch=String.fromCharCode(i+32),t=g.measureText(ch);
        data.push(Math.round(t.width*4),Math.max(0,t.actualBoundingBoxAscent),Math.max(0,t.actualBoundingBoxDescent),0);
        g.fillText(ch,i*54+6,39)
      }
      const pixels=g.getImageData(0,0,c.width,c.height).data;
      for(let i=0;i<95;i++){
        let ink=0;
        for(let y=0;y<c.height;y++){let off=(y*c.width+i*54)*4+3;for(let x=0;x<54;x++)ink+=pixels[off+x*4]}
        data[data.length-380+i*4+3]=Math.min(255,Math.round(ink/510))
      }
    }
    document.fonts.delete(face);
    return new Uint8ClampedArray(data).reduce((s,x)=>s+String.fromCharCode(x),'')
   }""",[base64.b64encode((F/files[idx]).read_bytes()).decode(),weights])
   stats.extend(buf.encode('latin1'))
  if n%25==0:print('indexed',n,len(stats))
 br.close()
(out/'metrics.bin').write_bytes(stats)
print(len(stats),'bytes')

