const pictures=new Map();
const ctxMeasure=board(4,4).getContext("2d");
function displayLines(e){
  ctxMeasure.font=cssFont(e);
  return e.text.split('\n').map((t,i)=>{
    const natural=runWidth(e,t)*(e.scaleX||1),fs=e.fs;
    return {...e,text:t,w:Math.min(e.w,Math.max(1,natural)),h:fs*1.21,y:e.y+fs*1.21*i,base:e.y+fs*(.91+i*1.21)}
  })
}
function drawEdit(ctx,e){
  ctx.save();
  const patch=e.kind==='text'?changeSpan(e):null;
  if(patch){
    const q=patch;
    ctx.fillStyle=e.bg||'#ffffff';ctx.fillRect(q.x-q.pad,q.top,q.w+2*q.pad,q.h);
    drawRun(ctx,e,q.text,q.x,e.y+e.fs*.91,q.space);ctx.restore();return
  }
  if(e.cover){const b=e.cover;ctx.fillStyle=e.bg||"#ffffff";ctx.fillRect(b.x,b.y,b.w,b.h)}
  if(e.kind==='text'){
    ctx.fillStyle=e.color;ctx.font=cssFont(e);
    for(const l of displayLines(e))drawRun(ctx,e,l.text,l.x,l.base,l.w)
  }else if(e.kind==='image'){let img=pictures.get(e.key);if(img)ctx.drawImage(img,e.x,e.y,e.w,e.h)}
  else if(e.kind==='draw'){
    ctx.lineJoin=ctx.lineCap='round';ctx.strokeStyle=e.color;ctx.lineWidth=e.size;
    ctx.beginPath();for(const pt of e.path)ctx.lineTo(pt.x+e.x,pt.y+e.y);ctx.stroke()
  }else{
    ctx.fillStyle=e.color;ctx.globalAlpha=e.kind==='highlight'?.35:1;ctx.fillRect(e.x,e.y,e.w,e.h)
  }
  ctx.restore()
}
function remaining(lines,edits){
  return lines.filter(t=>!edits.some(e=>{
    if(e.ref===t.id)return true;
    const b=e.cover||(e.kind==='cover'||e.kind==='image'?e:null);if(!b)return false;
    const dy=Math.min(b.y+b.h,t.y+t.h)-Math.max(b.y,t.y);
    return dy>t.h*.45&&Math.min(b.x+b.w,t.x+t.w)-Math.max(b.x,t.x)>t.w*.38
  }))
}
function clearLine(ctx,t){
  const edge=Math.min(1.45,t.h*.12);ctx.fillStyle=t.bg||'#ffffff';
  ctx.fillRect(t.x-edge,t.y-edge,t.w+2*edge,t.h+edge*2)
}
async function textItems(pg,p){
  if(p.ocr!==null)return p.ocr;
  const vp=view(pg,p.rot);
  const content=await pg.getTextContent();
  if(p.original){
    p.w=vp.width;p.h=vp.height;
    p.chars=content.items.reduce((n,item)=>n+(item.str?.trim().length||0),0)
  }
  const list=extractText(content,vp);
  const ann=await pg.getAnnotations().catch(()=>[]);
  for(const a of ann){
    if(a.fieldType!=='Tx'||!a.fieldValue||typeof a.fieldValue!=='string'||!a.rect)continue;
    const [x1,y1,x2,y2]=vp.convertToViewportRectangle(a.rect);
    const x=Math.min(x1,x2),y=Math.min(y1,y2),h=Math.abs(y2-y1),w=Math.abs(x2-x1);
    list.push({id:'f'+list.length,x,y,w,h,text:a.fieldValue,base:y+h*.8,fs:h*.78})
  }
  if(p.original)p.formText=list.some(t=>t.id.startsWith('f'));
  return list
}
function pickFontName(t){
  const family=chosenVariant(t)?.family.cat,kind=pdfFaces.get(t.faceRef)?.base;
  const serif=t.font==='serif'||(t.serif&&!t.font)||kind==='serif'||family==='serif', mono=t.font==='mono'||kind==='mono'||family==='monospace';
  const fam=serif?'Times':mono?'Courier':'Helvetica';
  return fam+(t.bold?'-Bold':'')+(t.italic?((t.bold?'':'-')+(serif?'Italic':'Oblique')):(!t.bold&&serif?'-Roman':''))
}
function rgbHex(c){let a=parseInt(c.slice(1),16);return PDFLib.rgb((a>>16)/255,(a>>8&255)/255,(a&255)/255)}
async function buildExport(state,fields,progress){
  const {PDFDocument,degrees,PDFName,PDFDict,PDFString}=PDFLib;
  const changed=state.pages.some(p=>p.edits.length||p.ocr?.length);
  if(!fields&&!changed&&state.pages.every(p=>!mod(p.rot+p.turn)))return new Uint8Array(await state.file.arrayBuffer());
  const d=await PDFDocument.load(await state.file.arrayBuffer(),{updateMetadata:false});
  if(d.getPageCount()!==state.pages.length)throw Error("Inconsistent page count. Re-save a copy in your PDF reader and try again.");
  let form=null,fonts={},fcount=0,warn=false;
  const standard=async name=>fonts[name]??=(await d.embedFont(name));
  async function fontFor(t){
    const f=await standard(pickFontName(t));
    try{f.encodeText(t.text);return f}catch{}
    if(/[\u0900-\u097F]/u.test(t.text)){
      if(!fonts.deva){await script('fontkit');d.registerFontkit(window.fontkit);fonts.deva=await d.embedFont(await asset('deva'))}
      return fonts.deva
    }
    return null
  }
  function registerFont(font){
    let ac=form.acroForm.dict;
    let dr=ac.lookupMaybe(PDFName.of('DR'),PDFDict);
    if(!dr){dr=d.context.obj({});ac.set(PDFName.of('DR'),dr)}
    let fs=dr.lookupMaybe(PDFName.of('Font'),PDFDict);
    if(!fs){fs=d.context.obj({});dr.set(PDFName.of('Font'),fs)}
    fs.set(PDFName.of(font.name),font.ref)
  }
  async function field(page,p,t,font){
    if(!form)form=d.getForm();
    registerFont(font);
    const w=Math.max(5,Math.min(p.w-t.x,t.w+3)),h=Math.max(6,t.h*1.21);
    const size=Math.max(1,Math.min(t.fs,(w-2)/Math.max(font.widthOfTextAtSize(t.text,1),1),h*.78));
    const f=form.createTextField('SmitPDF_'+stamp+'_'+p.num+'_'+(++fcount));
    f.setText(t.text);
    f.addToPage(page,{x:t.x-1,y:p.h-t.y-(h+t.h)/2,width:w,height:h,textColor:rgbHex(t.color||'#15171b'),backgroundColor:undefined,borderColor:undefined,borderWidth:0,font});
    f.setFontSize(size);f.updateAppearances(font);
    if(font===fonts.deva||t.kind==="text"&&(t.font==="pdf"||byFamily.has(t.font))){
      // Preserve the chosen typeface in the printed field appearance. The editable value remains Unicode.
      if(font===fonts.deva)await document.fonts.load('32px Deva','नमस्ते');
      const k=Math.min(4,3200/w,600/h),c=board(w*k,h*k),ctx=c.getContext('2d');
      ctx.scale(c.width/w,c.height/h);ctx.fillStyle=t.color||'#15171b';
      let fs=t.fs;ctx.font=cssFont({...t,fs});let m=ctx.measureText(t.text);
      fs*=Math.min(1,(w-2)/Math.max(1,runWidth(t,t.text)*(t.scaleX||1)),(h-1)/Math.max(1,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent));
      ctx.font=cssFont({...t,fs});m=ctx.measureText(t.text);
      drawRun(ctx,{...t,fs},t.text,1,(h+m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,w-2);
      const img=await d.embedPng(c.toDataURL('image/png'));await img.embed();
      const stream=d.context.flateStream('q '+w.toFixed(4)+' 0 0 '+h.toFixed(4)+' 0 0 cm /Letters Do Q',{
        Type:'XObject',Subtype:'Form',BBox:[0,0,w,h],Resources:{XObject:{Letters:img.ref}}
      });
      f.acroField.getWidgets()[0].setNormalAppearance(d.context.register(stream))
    }
  }
  async function addSearchLayer(page,t,vp,h){
    if(!t.text.trim())return;
    const base=t.base??t.y+t.h*.82;
    let x=t.x;
    for(const piece of t.text.match(/[\u0900-\u097f\u200C\u200D]+|[^\u0900-\u097f\u200C\u200D]+/gu)||[]){
      const font=await fontFor({...t,text:piece});if(!font){warn=true;continue}
      const w=font.widthOfTextAtSize(piece,1),size=Math.min(t.fs||t.h,t.w/Math.max(.01,w));
      const [tx,ty]=vp?vp.convertToPdfPoint(x,base):[x,h-base];
      page.drawText(piece,{x:tx,y:ty,font,size:size/(vp?.userUnit||1),rotate:degrees(vp?.rotation||0),opacity:0});
      x+=w*size
    }
  }
  const stamp=Date.now().toString(36);
  for(const [i,p] of state.pages.entries()){
    progress(i,state.pages.length);
    let page=d.getPage(i);
    const angle=mod(page.getRotation().angle+p.rot+p.turn);
    if(mod(p.rot+p.turn))page.setRotation(degrees(angle));
    if(!fields&&!p.edits.length&&!p.ocr?.length){if(i%15===0)await wait(0);continue}
    const pg=await state.doc.getPage(i+1),vp=view(pg,p.rot);
    const base=await textItems(pg,p);
    let lines=remaining(base,p.edits);
    const replacements=p.edits.filter(e=>e.kind==='text').flatMap(displayLines);
    if(!p.edits.length&&!fields&&!(p.ocr?.length&&p.chars)){
      if(p.ocr?.length)for(const l of lines)await addSearchLayer(page,l,vp,p.h);
    }else if(p.edits.length||lines.length){
      const canvas=await render(pg,p.rot,Math.min(3500,Math.max(p.h,p.w)*3.25),8400000);
      const ctx=canvas.getContext('2d');ctx.scale(canvas.width/p.w,canvas.height/p.h);
      const asFields=[],asFlat=[];
      if(fields){
        for(const l of lines){
          const font=await fontFor(l);
          if(!font||!l.text.trim()){asFlat.push(l);warn=true;continue}
          clearLine(ctx,l);asFields.push([l,font])
        }
      }else asFlat.push(...lines);
      for(const e of p.edits){
        if(fields&&e.kind==='text'){
          if(e.cover)drawEdit(ctx,{...e,text:''});
          for(const l of displayLines(e)){
            if(!l.text.trim())continue;
            const font=await fontFor(l);
            if(font)asFields.push([l,font]);
            else{drawEdit(ctx,{...l,cover:null});asFlat.push(l);warn=true}
          }
        }else drawEdit(ctx,e)
      }
      if(!fields)asFlat.push(...replacements);
      const image=await d.embedJpg(await jpeg(canvas,.965));canvas.width=canvas.height=1;
      await image.embed();
      // Only rebuilt pages have a new image background. Keep the original page reference for bookmarks.
      // Detach single-page fields when rebuilding a page so older field values don't survive as active widgets.
      if(page.node.Annots()&&d.catalog.get(PDFName.of('AcroForm'))){
        const refs=new Set(page.node.Annots().asArray().map(a=>a.toString()));
        const existing=d.getForm();
        for(const f of existing.getFields()){
          const kids=f.acroField.Kids();
          if(kids&&kids.size()>0){
            let match=kids.asArray().map(a=>refs.has(a.toString()));
            if(match.every(Boolean))existing.acroForm.removeField(f.acroField);
            else for(let k=match.length-1;k>=0;k--)if(match[k])kids.remove(k)
          }else if(refs.has(f.ref.toString()))existing.acroForm.removeField(f.acroField)
        }
      }
      page.node.set(PDFName.of('Contents'),d.context.obj([]));
      for(const key of ['TrimBox','ArtBox','BleedBox','CropBox','Annots','UserUnit'])page.node.delete(PDFName.of(key));
      page.node.set(PDFName.of('Resources'),d.context.obj({}));
      page.setMediaBox(0,0,p.w,p.h);page.setCropBox(0,0,p.w,p.h);
      page.setRotation(degrees(p.turn));page.drawImage(image,{x:0,y:0,width:p.w,height:p.h});
      for(const l of asFlat)await addSearchLayer(page,l,null,p.h);
      for(const [l,font] of asFields)await field(page,p,l,font)
    }
    pg.cleanup();await wait(0)
  }
  state.exportStatus={fcount,warn};
  if(fields&&fcount===0)throw Error("No editable lines found. Run Read text on a scan first, or use the Text tool.");
  progress(state.pages.length,state.pages.length);
  return d.save({updateFieldAppearances:false,objectsPerTick:80})
}
let androidSaved=null;
window.nativeSaved=(success,msg)=>{if(androidSaved)androidSaved({success,msg})};
async function deliver(bytes,name){
  if(window.SmitNative){
    return new Promise((resolve,reject)=>{
      let done=false;
      androidSaved=({success,msg})=>{if(done)return;done=true;androidSaved=null;window.nativeReady=null;
        if(success)resolve('Saved to your chosen folder.');else if(msg==='cancel')resolve(null);else reject(Error(msg||'Save failed.'))};
      window.nativeReady=async()=>{
        try{
          for(let i=0;i<bytes.length;i+=196608){
            if(!SmitNative.appendChunk(b64(bytes.subarray(i,i+196608))))throw Error('Could not write file.');
            if(i%1572864===0)await wait(0)
          }
          SmitNative.finishFile()
        }catch(e){SmitNative.abortFile();androidSaved?.({success:false,msg:e.message})}
      };
      SmitNative.chooseFile(name,bytes.length)
    })
  }
  const url=blobURL(bytes,'application/pdf');
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),120000);
  return 'Check your Downloads folder or the location you chose.'
}
