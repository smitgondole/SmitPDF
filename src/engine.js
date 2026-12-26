'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const wait=ms=>new Promise(r=>setTimeout(r,ms)), mod=n=>((n%360)+360)%360;
const textOf=b=>new TextDecoder().decode(b);
const toBytes=b=>Uint8Array.fromBase64?Uint8Array.fromBase64(b):Uint8Array.from(atob(b),c=>c.charCodeAt(0));
const b64=a=>{if(a.toBase64)return a.toBase64();let t='';for(let i=0;i<a.length;i+=32768)t+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(t)};
const blobURL=(bytes,type="application/javascript")=>URL.createObjectURL(new Blob([bytes],{type}));
const packaged=!!document.getElementById('data-pdfjs');
async function asset(k){
  if(packaged){
    const raw=toBytes(document.getElementById('data-'+k).textContent);
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  }
  const r=await fetch('./'+k);if(!r.ok)throw Error('Missing local resource '+k);return new Uint8Array(await r.arrayBuffer());
}
const scripts={};
function script(k){return scripts[k]??=(async()=>{
  const url=blobURL(await asset(k));try{await new Promise((ok,no)=>{let el=document.createElement("script");el.onload=ok;el.onerror=no;el.src=url;document.head.append(el)})}finally{URL.revokeObjectURL(url)}
})()}
function board(w,h){
  const c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(w));c.height=Math.max(1,Math.ceil(h));return c
}
function jpeg(c,q=.94){return new Promise((resolve,reject)=>c.toBlob(async b=>b?resolve(new Uint8Array(await b.arrayBuffer())):reject(Error('Image too large to encode.')),'image/jpeg',q))}
let pdfjs, pdfReady;const sources={};
function initPDF(){return pdfReady??=(async()=>{
  await script("pdflib");
  pdfjs=await import(blobURL(await asset("pdfjs")));
  pdfjs.GlobalWorkerOptions.workerPort=new Worker(blobURL(await asset("worker")));
})()}
function factory(kind){return class {async fetch({filename,name}){
  const map=await (sources[kind]??=asset("pdf"+kind).then(b=>JSON.parse(textOf(b))));
  const key=name?name+'.bcmap':filename;if(!Object.hasOwn(map,key))throw Error('Unknown PDF resource');
  const arr=toBytes(map[key]);return name?{cMapData:arr,isCompressed:true}:arr
}}}
async function loadPDF(bytes){
  await initPDF();
  const task=pdfjs.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useWorkerFetch:false,
    useSystemFonts:true,StandardFontDataFactory:factory("standard_fonts"),CMapReaderFactory:factory('cmaps'),
    WasmFactory:factory('wasm'),canvasMaxAreaInBytes:33554432,stopAtErrors:false});
  task.onPassword=()=>{task.destroy().catch(()=>{})};
  return task.promise
}
async function imageCanvas(file,max=3200){
  const img=await createImageBitmap(file,{imageOrientation:'from-image'});
  const scale=Math.min(1,max/Math.max(img.width,img.height));
  let c=board(img.width*scale,img.height*scale),ctx=c.getContext("2d");
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.imageSmoothingQuality='high';
  ctx.drawImage(img,0,0,c.width,c.height);img.close();return c
}
async function photosToPDF(files,update){
  await initPDF();const d=await PDFLib.PDFDocument.create();
  for(const [i,f] of files.entries()){
    update(i,files.length);
    let c=await imageCanvas(f);
    let ratio=Math.min(595.28/Math.min(c.width,c.height),841.89/Math.max(c.width,c.height));
    const width=c.width*ratio,height=c.height*ratio;
    const img=await d.embedJpg(await jpeg(c,.965));d.addPage([width,height]).drawImage(img,{x:0,y:0,width,height});
    c.width=c.height=1;await img.embed()
  }
  return d.save()
}
function view(pg,r=0,s=1){return pg.getViewport({scale:s,rotation:mod(pg.rotate+r)})}
async function render(pg,r=0,long=1500,cap=6000000){
  const base=view(pg,r),scale=Math.min(long/Math.max(base.width,base.height),Math.sqrt(cap/(base.width*base.height)),6);
  if(!(scale>0&&Number.isFinite(scale)))throw Error('Invalid page dimensions.');
  let vp=view(pg,r,scale),c=board(vp.width,vp.height);
  await pg.render({canvasContext:c.getContext('2d',{willReadFrequently:true}),viewport:vp,background:'#ffffff',annotationMode:pdfjs.AnnotationMode.ENABLE}).promise;
  return c
}
function angleVote(tc,rot){
  const votes=[0,0,0,0];
  for(const el of tc.items){
    const len=el.str?.replace(/[\s\p{P}\p{S}]/gu,'').length||0;
    if(!len||el.dir==='ttb')continue;
    const [a,b]=el.transform;
    const ang=mod(Math.atan2(b,a)*180/Math.PI-rot),k=Math.round(ang/90);
    if(Math.abs(ang-k*90)<9)votes[k%4]+=len
  }
  const count=votes.reduce((a,b)=>a+b,0),best=Math.max(...votes);
  return {count,ratio:count?best/count:0,rot:votes.indexOf(best)*90}
}
// The network labels the displayed page's clockwise rotation. The PDF needs its inverse.
async function neuralThread(){
  let session,ort;
  self.onmessage=async({data})=>{
    try{
      if(data.model){
        ort=self.ort;
        ort.env.logLevel='error';ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
        ort.env.wasm.wasmBinary=data.wasm;
        session=await ort.InferenceSession.create(data.model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
        self.postMessage({ok:true});return
      }
      const area=224*224,x=new Float32Array(3*area),raw=data.input;
      for(let i=0;i<area;i++){
        x[i]=(raw[4*i]/255-.485)/.229;x[i+area]=(raw[4*i+1]/255-.456)/.224;x[i+area*2]=(raw[4*i+2]/255-.406)/.225
      }
      const y=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',x,[1,3,224,224])});
      const v=Array.from(y[session.outputNames[0]].data);
      if(Math.abs(v.reduce((a,b)=>a+b,0)-1)>.001){const mx=Math.max(...v),sum=v.reduce((a,b)=>a+Math.exp(b-mx),0);v.forEach((a,i)=>v[i]=Math.exp(a-mx)/sum)}
      self.postMessage({v})
    }catch(e){self.postMessage({error:e.message||String(e)})}
  }
}
let vision,visionReady;
function predict(data,transfer=[]){return new Promise((ok,no)=>{
  const timer=setTimeout(()=>no(Error("Model took too long to respond.")),30000);
  vision.onerror=ev=>{clearTimeout(timer);no(Error(ev.message||"Model unavailable"))};
  vision.onmessage=({data})=>{clearTimeout(timer);if(data.error)no(Error(data.error));else ok(data.v)};
  vision.postMessage(data,transfer)
})}
function initVision(){return visionReady??=(async()=>{
  const [model,wasm,src]=await Promise.all(['model','wasm','ort'].map(asset));
  const entry=blobURL(textOf(src)+'\n;('+neuralThread.toString()+')()');
  vision=new Worker(entry);
  try{await predict({model,wasm},[model.buffer,wasm.buffer])}
  finally{URL.revokeObjectURL(entry)}
})()}
async function visualVote(c){
  let t=board(224,224),ctx=t.getContext("2d",{willReadFrequently:true});
  async function run(turn,zoom){
    ctx.save();ctx.fillStyle='#fff';ctx.fillRect(0,0,224,224);ctx.translate(112,112);ctx.rotate(turn*Math.PI/2);
    const unit=256/Math.min(c.width,c.height)*zoom;
    ctx.imageSmoothingQuality="high";ctx.drawImage(c,-c.width*unit/2,-c.height*unit/2,c.width*unit,c.height*unit);
    ctx.restore();
    const input=ctx.getImageData(0,0,224,224).data;
    const scores=await predict({input},[input.buffer]);
    return scores.map((_,i)=>scores[(i+turn)%4])
  }
  ctx.drawImage(c,0,0,224,224);let pix=ctx.getImageData(0,0,224,224).data,ink=0;
  for(let i=0;i<pix.length;i+=4)if(pix[i]+pix[i+1]+pix[i+2]<696)ink++;
  if(ink<40)return {rot:0,review:true,reason:"Blank or nearly blank"};
  await initVision();
  const a=await run(0,1),b=await run(1,1.18);
  let votes=a.map((v,i)=>(v+b[i])/2);
  if(Math.max(...votes)<.91){
    const d=await run(2,1.6);votes=votes.map((v,i)=>(v*2+d[i])/3)
  }
  const confidence=Math.max(...votes),rot=mod(-90*votes.indexOf(confidence));
  const review=confidence<.80||ink<140;
  return {rot:review?0:rot,review,reason:review?"Check image direction":"Image direction",confidence}
}
function thumbnail(c){let r=175/Math.max(c.width,c.height),t=board(c.width*r,c.height*r);let ctx=t.getContext("2d");ctx.imageSmoothingQuality='high';ctx.drawImage(c,0,0,t.width,t.height);return t.toDataURL("image/jpeg",.78)}
async function analyze(doc,num){
  const pg=await doc.getPage(num);
  const tc=await pg.getTextContent().catch(()=>({items:[]}));
  const vote=angleVote(tc,pg.rotate);
  const strong=vote.count>=24&&vote.ratio>=.75;
  const c=await render(pg,0,strong?300:960);
  const thumb=thumbnail(c);
  let result;
  if(strong)result={rot:vote.rot,reason:"Text direction",review:false};
  else if(vote.count>=24&&vote.ratio<.66)result={rot:0,reason:"Mixed text directions",review:true};
  else{
    try{
      result=await visualVote(c);
      if(vote.count>=6&&vote.ratio>.9&&result.review)result={rot:vote.rot,reason:"Short text detected",review:true};
      else if(vote.count>=8&&vote.ratio>.95&&result.rot!==vote.rot)result={rot:0,review:true,reason:"Text and image disagree"}
    }catch(e){console.warn('Scan model',e);result={rot:0,review:true,reason:"Check orientation manually"}}
  }
  const vp=view(pg,result.rot);c.width=1;pg.cleanup();
  return {num,thumb,...result,auto:result.rot,autoReview:result.review,edits:[],ocr:null,turn:0,chars:vote.count,w:vp.width,h:vp.height}
}
function extractText(tc,vp){
  const out=[];
  for(const [i,item] of tc.items.entries()){
    if(!item.str?.trim()||item.dir==='ttb')continue;
    const m=pdfjs.Util.transform(vp.transform,item.transform);
    if(Math.abs(Math.atan2(m[1],m[0]))>.10)continue;
    const fs=Math.hypot(m[2],m[3]),s=tc.styles[item.fontName]||{},w=item.width*vp.scale;
    if(w<.1||fs<.2)continue;
    const ascent=Math.max(.65,Math.min(.95,s.ascent||.82));
    const faceRef=registerPdfFace(item.fontName,s);
    out.push({id:'t'+i,faceRef,x:m[4],y:m[5]-ascent*fs,w,h:fs*1.06,fs,base:m[5],text:item.str,serif:/^serif/.test(s.fontFamily),bold:/bold/i.test(s.fontFamily||'')})
  }
  return out.filter(t=>t.x+t.w>0&&t.y+t.h>0&&t.x<vp.width&&t.y<vp.height)
}
let oWorker,oLang,oURL,oProgress;
function withTimeout(promise,ms){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Text recognition timed out.')),ms)})]).finally(()=>clearTimeout(timer))
}
async function recognize(pg,p,lang,fn){
  oProgress=fn;
  if(!oWorker||oLang!==lang){
    if(oWorker){await oWorker.terminate();oWorker=null}
    await script("tess");oURL??=blobURL(await asset("tworker"));
    const languages=await Promise.all(lang.split('+').map(async code=>({code,data:await asset(code)})));
    oWorker=await withTimeout(Tesseract.createWorker(languages,1,{workerBlobURL:false,workerPath:oURL,corePath:oURL+'#core.js',cacheMethod:'none',
      errorHandler:e=>console.warn('Text recognition',e),
      logger:e=>{if(e.status==='recognizing text')oProgress?.(e.progress)}}),45000);
    oLang=lang
  }
  const c=await render(pg,p.rot,2300,4300000);
  let res;
  try{res=(await withTimeout(oWorker.recognize(c,{},{text:true,blocks:true}),180000)).data}
  catch(e){await oWorker.terminate();oWorker=null;throw e}
  finally{oProgress=null}
  const sx=p.w/c.width,sy=p.h/c.height,lines=[];c.width=c.height=1;
  for(const b of res.blocks||[])for(const para of b.paragraphs||[])for(const l of para.lines||[]){
    if(!l.text?.trim())continue;
    // Separate form columns and distant headers, even when OCR returns one long line.
    const chunks=[];
    for(const word of l.words||[]){
      if(!word.bbox||!word.text?.trim())continue;
      const prev=chunks.at(-1),gap=word.bbox.x0-(prev?.bbox.x1||0);
      const height=Math.max(1,l.bbox.y1-l.bbox.y0);
      if(!prev||gap>Math.max(2.15*height,c.width*.031)){
        chunks.push({bbox:{...word.bbox},words:[word.text.trim()],parts:[word]})
      }else{
        prev.bbox.x1=Math.max(prev.bbox.x1,word.bbox.x1);
        prev.bbox.y0=Math.min(prev.bbox.y0,word.bbox.y0);prev.bbox.y1=Math.max(prev.bbox.y1,word.bbox.y1);
        prev.words.push(word.text.trim());prev.parts.push(word)
      }
    }
    const pieces=chunks.length>1?chunks.map(x=>({text:x.words.join(' '),bbox:x.bbox,words:x.parts})):[l];
    for(const piece of pieces){
      const {x0,y0,x1,y1}=piece.bbox,w=(x1-x0)*sx,h=(y1-y0)*sy;
      if(w<=1||h<1)continue;
      const fs=h*1.14;
      const words=(piece.words||[]).filter(v=>v.bbox&&v.text.trim()).map(v=>({text:v.text.trim(),x:v.bbox.x0*sx,y:v.bbox.y0*sy,w:(v.bbox.x1-v.bbox.x0)*sx,h:(v.bbox.y1-v.bbox.y0)*sy}));
      lines.push({words,text:piece.text.trim(),x:x0*sx,y:y0*sy,w,h,fs,base:(l.baseline?.y0||y1)*sy,confidence:l.confidence})
    }
  }
  // Some line separators produce a second, tiny detection inside the main title.
  const cleaned=lines.filter(t=>t.text.length>2||t.confidence>=85||!lines.some(u=>
    u.h>2.6*t.h&&u.w>5*t.w&&u.x<t.x&&u.x+u.w>t.x+t.w&&t.y+t.h*.6>u.y-u.h*.15&&t.y+t.h*.6<u.y+u.h*1.15));
  return cleaned.map((t,i)=>({...t,id:'o'+i}))
}
