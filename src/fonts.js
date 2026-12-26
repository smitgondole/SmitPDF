// All font files are local. Only requested faces and the scan shortlist are loaded.
const pdfFaces=new Map(),faceLoads=new Map(),byFamily=new Map(),variants=[];
const faceKey=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
for(const family of FAMILIES){
  family.options=[];byFamily.set(family.id,family);
  for(const [file,deva,weights,italic] of family.faces){
    for(const weight of weights){
      const v={id:variants.length,family,file,deva,weights,weight,italic:!!italic};
      family.options.push(v);variants.push(v)
    }
  }
  family.options.sort((a,b)=>a.weight-b.weight||Number(a.italic)-Number(b.italic))
}
const faceByName=new Map(FAMILIES.map(f=>[faceKey(f.name),f.id]));
const familyAliases={calibri:'carlito',cambria:'caladea',arial:'arimo',helvetica:'arimo',helveticaneue:'arimo',times:'tinos',timesnewroman:'tinos',couriernew:'cousine',courier:'cousine',georgia:'gelasio',consolas:'roboto-mono',segoeui:'open-sans',verdana:'open-sans'};
function nearestStyle(id,weight,italic){
  const f=byFamily.get(id);if(!f)return null;
  const score=v=>Math.abs(v.weight-weight)+(v.italic!==!!italic?1000:0);
  return f.options.reduce((a,b)=>score(a)<=score(b)?a:b)
}
function registerPdfFace(ref,style){
  if(!ref||!style.face)return null;
  if(pdfFaces.has(ref))return ref;
  const f=style.face,name=f.name.replace(/^[A-Z]{6}\+/,'').replaceAll('#20',' ').trim();
  const key=faceKey(name).replace(/(?:psmt|mt|ps|std|regular|book|oblique|italic|extrabold|semibold|demibold|bold|black|medium|extralight|light|thin|romanps|normal)+$/g,'');
  const id=faceByName.get(key)||faceByName.get(faceKey(name))||(Object.hasOwn(familyAliases,key)?familyAliases[key]:undefined);
  const weight=/black|heavy/i.test(name)||f.black?900:/extra.?bold/i.test(name)?800:/demi|semi.?bold/i.test(name)?600:/bold/i.test(name)||f.bold?700:/medium/i.test(name)?500:/thin/i.test(name)?100:/extra.?light/i.test(name)?200:/light/i.test(name)?300:400;
  const italic=f.italic||/italic|oblique|(?:^|-)it$/i.test(name);
  const base=/mono|courier/i.test(name)||style.fontFamily==='monospace'?'mono':(/serif|times|georgia|garamond|cambria|baskerville/i.test(name)&&!/sans/i.test(name))||style.fontFamily==='serif'?'serif':'sans';
  const map=new Map(f.map||[]);map.set(' ',map.get(' ')||' ');
  pdfFaces.set(ref,{...f,ref,name:name||'PDF font',id,weight,nativeItalic:f.italic,italic,map,base});
  return ref
}
function loadVariant(v){
  if(!v)return Promise.resolve();
  if(!faceLoads.has(v.file)){
    const add=async(index,devanagari)=>{
      const descriptors={weight:v.weights.length===1?String(v.weight):v.weights[0]+' '+v.weights.at(-1),style:v.italic?'italic':'normal'};
      if(devanagari)descriptors.unicodeRange='U+0900-097F,U+200C-200D';
      const face=new FontFace('SmitFace'+v.file,await asset('face'+index),descriptors);
      await face.load();document.fonts.add(face)
    };
    const pending=Promise.all([add(v.file,false),v.deva>=0?add(v.deva,true):null]);
    faceLoads.set(v.file,pending);
    pending.catch(()=>faceLoads.delete(v.file))
  }
  return faceLoads.get(v.file)
}
function fontWeight(e){return e.weight||(e.bold?700:400)}
function chosenVariant(e){
  const pdf=pdfFaces.get(e.faceRef);
  return nearestStyle(e.font==='pdf'?pdf?.id:e.font,fontWeight(e),e.italic)
}
function originalFace(e){
  const f=pdfFaces.get(e.faceRef);
  return e.font==='pdf'&&f&&fontWeight(e)===f.weight&&!!e.italic===f.italic?f:null
}
function fontFallback(e){
  const v=chosenVariant(e),f=pdfFaces.get(e.faceRef);
  const type=v?.family.cat==='serif'?'serif':v?.family.cat==='monospace'?'mono':e.font==='pdf'?f?.base:e.font;
  const base=type==='serif'||(!type&&e.serif)?'"Times New Roman",Deva,serif':type==='mono'?'Deva,monospace':'Arial,Deva,sans-serif';
  return (v?'"SmitFace'+v.file+'",':'')+base
}
function cssFont(e){return (e.italic?'italic ':'')+fontWeight(e)+' '+e.fs+'px '+fontFallback(e)}
function fontRuns(e,text){
  const f=originalFace(e),fallback=cssFont(e);
  if(!f)return [[fallback,text]];
  const embedded=f.embedded&&/^[a-zA-Z0-9_]+$/.test(f.ref);
  if(!embedded){
    const css=f.system&&!f.type3?(e.italic?'italic ':'')+fontWeight(e)+' '+e.fs+'px '+f.system:fallback;
    return [[css,text]]
  }
  const css=(f.nativeItalic?'italic ':'')+(f.black?'900 ':f.bold?'bold ':'')+e.fs+'px "'+f.ref+'"';
  const out=[];
  for(const ch of text){
    const glyph=f.map.get(ch),font=glyph?css:fallback;
    if(!out.length||out.at(-1)[0]!==font)out.push([font,'']);
    out.at(-1)[1]+=glyph||ch
  }
  return out
}
function runWidth(e,text,ctx=ctxMeasure){
  ctx.fontKerning='none';let width=0;
  for(const [font,str] of fontRuns(e,text)){ctx.font=font;width+=ctx.measureText(str).width}
  return width
}
function drawRun(ctx,e,str,x,base,available){
  if(!str||available<=0)return;
  ctx.save();ctx.fillStyle=e.color||'#16171a';ctx.fontKerning='none';
  const width=runWidth(e,str),k=Math.min(e.scaleX||1,available/Math.max(.01,width));
  ctx.translate(x,base);ctx.scale(k,1);
  let at=0;
  for(const [font,text] of fontRuns(e,str)){
    ctx.font=font;ctx.fillText(text,at,0);at+=ctx.measureText(text).width
  }
  ctx.restore()
}
function changeSpan(e){
  const src=e.source;
  if(!src||!e.cover||!e.text||e.text.includes('\n')||e.text===src.text||
    ['font','weight','italic','fs','color','x','y','bg'].some(k=>src[k]!==e[k]))return null;
  const parts=Array.from(e.text.matchAll(/\S+/g)),old=Array.from(src.text.matchAll(/\S+/g));
  if(old.length!==parts.length||old.length<2)return null;
  const changed=old.map((x,i)=>x[0]===parts[i][0]?-1:i).filter(n=>n>=0);
  if(changed.length!==1)return null;
  const i=changed[0],part=old[i];
  if(src.text.slice(0,part.index)!==e.text.slice(0,parts[i].index)||src.text.slice(part.index+part[0].length)!==e.text.slice(parts[i].index+parts[i][0].length))return null;
  let x,w,next,top=e.cover.y,h=e.cover.h;
  if(src.words?.length===old.length&&src.words[i].text===part[0]){
    const word=src.words[i];x=word.x;w=word.w;next=src.words[i+1]?.x;
    top=Math.min(top,word.y-.6);h=Math.max(h,word.y+word.h+.7-top)
  }else if(src.faceRef){
    const pos=n=>e.x+runWidth(e,src.text.slice(0,n))*(e.scaleX||1);
    x=pos(part.index);w=pos(part.index+part[0].length)-x;
    next=i+1<old.length?pos(old[i+1].index):null
  }else return null;
  const space=(next?next-Math.max(.65,e.fs*.07):e.x+e.w)-x;
  if(space<1||space<runWidth(e,parts[i][0])*.88)return null;
  const pad=Math.min(.85,e.fs*.055);
  return {x,w,top,h,pad,space,text:parts[i][0]}
}
function fontLabel(e){
  const f=pdfFaces.get(e.faceRef),v=chosenVariant(e);
  if(originalFace(e))return f.name;
  if(v)return v.family.name+' '+v.weight+(v.italic?' italic':'');
  return {sans:'Sans',mono:'Mono',serif:'Serif'}[e.font]||'Sans'
}
function fontNote(e){
  const f=originalFace(e),v=chosenVariant(e);
  if(f?.embedded){
    const missing=Array.from(e.text).some(c=>c.trim()&&!f.map.has(c));
    return missing?'Some letters need a substitute'+(v?' · '+v.family.name:'')+'.':'Embedded PDF font'
  }
  if(f?.type3&&v)return 'PDF outlines · '+v.family.name+' '+v.weight+' visual match';
  if(f)return 'PDF font name · device rendering';
  if(e.scanMatch&&e.font===e.scanMatch)return 'Closest visual match · check the result';
  if(v)return v.family.name+' · '+v.weight+(v.italic?' italic':'');
  return 'Device font'
}
function fitWords(e){
  if(!e.source||e.resized)return;
  const width=Math.max(0,...e.text.split('\n').slice(0,2000).map(t=>runWidth(e,t)))*(e.scaleX||1);
  e.w=Math.min(e.maxWidth||current().w-e.x,Math.max(e.source.w,width+.7))
}
function refreshFontStatus(e){
  const note=$('#font-note');
  if(note){
    const tooLong=e.text.split('\n').some(s=>runWidth(e,s)*(e.scaleX||1)>e.w+1);
    note.textContent=fontNote(e)+(tooLong?' Text is compressed. Widen the box to restore its width.':'')
  }
}
function browseFonts(e){
  const original=pdfFaces.get(e.faceRef);
  modal('Choose a font','<p>'+variants.length.toLocaleString('en-US')+' styles in '+FAMILIES.length+' families, available offline.</p>'+
    '<input id="find-face" type="search" aria-label="Search fonts" placeholder="Search fonts by name">'+
    '<label>Font family<select id="family"></select></label><label id="weight-row">Weight and style<select id="weight"></select></label>'+
    '<div id="sample-font" aria-live="polite"></div><button class="primary" id="use-font">Use font</button>');
  const family=$('#family'),weight=$('#weight'),button=$('#use-font'),sample=$('#sample-font');
  let sequence=0,preview;
  const entries=[...(original?[['pdf','Original · '+original.name]]:[]),...FAMILIES.map(f=>[f.id,f.name]),['sans','Sans'],['serif','Serif'],['mono','Mono']];
  const show=async()=>{
    const n=++sequence;
    const variant=byFamily.has(family.value)?variants[+weight.value]:null;
    const w=variant?.weight||(family.value==='pdf'?original.weight:400);
    preview={...e,font:family.value,weight:w,bold:w>=600,italic:variant?.italic??(family.value==='pdf'?original.italic:false),scaleX:1};
    button.disabled=true;
    if(!family.value){sample.textContent='No matching fonts.';return}
    sample.textContent='Loading preview…';
    try{
      await loadVariant(chosenVariant(preview));if(n!==sequence)return;
      const c=board(700,145),g=c.getContext('2d');
      drawRun(g,{...preview,fs:52,color:'#24242b'},(e.text.trim()||'Sample text').split('\n')[0].slice(0,28),12,94,675);
      sample.replaceChildren(c);button.disabled=false
    }catch{if(n===sequence)sample.textContent='This style could not be loaded.'}
  };
  const styles=()=>{
    const f=byFamily.get(family.value);
    $('#weight-row').hidden=!f;weight.replaceChildren();
    if(f){
      for(const v of f.options)weight.add(new Option(v.weight+(v.italic?' Italic':' Normal'),String(v.id)));
      weight.value=String(nearestStyle(f.id,fontWeight(e),e.italic).id)
    }
    show()
  };
  const search=()=>{
    const q=faceKey($('#find-face').value);
    family.replaceChildren();
    for(const [key,label] of entries)if(faceKey(label).includes(q))family.add(new Option(label,key));
    if(!q)family.value=e.font;
    styles()
  };
  $('#find-face').oninput=search;family.onchange=styles;weight.onchange=show;
  button.onclick=()=>{
    if(active()!==e||!preview||button.disabled)return;
    recordObject();Object.assign(e,{font:preview.font,weight:preview.weight,bold:preview.bold,italic:preview.italic,scaleX:preview.font==='pdf'?e.source?.scaleX||1:1});
    fitWords(e);closeModal();paint();inspect()
  };
  search()
}

// Compare OCR words to local fonts. Screen by character metrics before raster comparisons.
let metricsData;
function inkProfile(src,rect){
  const square=board(168,50),g=square.getContext('2d',{willReadFrequently:true});
  g.fillStyle='white';g.fillRect(0,0,168,50);
  g.drawImage(src,rect.x,rect.y,rect.w,rect.h,0,0,168,50);
  let px=g.getImageData(0,0,168,50).data;
  let lum=new Float32Array(px.length/4),dark=255,light=0;
  for(let i=0;i<lum.length;i++){const j=i*4;lum[i]=px[j]*.3+px[j+1]*.59+px[j+2]*.11;dark=Math.min(dark,lum[i]);light=Math.max(light,lum[i])}
  let x0=168,x1=0,y0=50,y1=0,ink=0;
  for(let i=0;i<lum.length;i++){
    const v=lum[i]=(light-lum[i])/Math.max(light-dark,1);
    if(v>.36){x0=Math.min(x0,i%168);x1=Math.max(x1,i%168);y0=Math.min(y0,i/168|0);y1=Math.max(y1,i/168|0)}
    ink+=v
  }
  const width=x1-x0+1,height=y1-y0+1,count=width*height,vec=new Float32Array(64*20);
  if(x1<=x0||y1<=y0)return null;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const X=(x-x0+.5)*64/width-.5,Y=(y-y0+.5)*20/height-.5,
      xk=Math.floor(X),yk=Math.floor(Y),fx=X-xk,fy=Y-yk,amount=lum[y*168+x]*vec.length/count;
    if(yk>=0){
      if(xk>=0)vec[yk*64+xk]+=amount*(1-fx)*(1-fy);
      if(xk<63)vec[yk*64+xk+1]+=amount*fx*(1-fy)
    }
    if(yk<19){
      if(xk>=0)vec[(yk+1)*64+xk]+=amount*(1-fx)*fy;
      if(xk<63)vec[(yk+1)*64+xk+1]+=amount*fx*fy
    }
  }
  return {vec,density:ink/count,ratio:rect.w/rect.h*((x1-x0+1)/168)/((y1-y0+1)/50)}
}
function compareWords(data,v,widths=[]){
  let loss=0;
  for(const {word,target} of data){
    const e={font:v.family.id,weight:v.weight,italic:v.italic,fs:52};
    ctxMeasure.font=cssFont(e);ctxMeasure.fontKerning='none';
    const m=ctxMeasure.measureText(word.text),height=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
    if(!height||m.width>2000)return 10;
    const c=board(m.width+36,height+24),g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
    g.font=cssFont(e);g.fillStyle='#000';g.fontKerning='none';g.fillText(word.text,16,m.actualBoundingBoxAscent+10);
    const trial=inkProfile(c,{x:0,y:0,w:c.width,h:c.height});
    if(!trial)return 10;
    let dist=0;for(let i=0;i<target.vec.length;i++)dist+=Math.abs(target.vec[i]-trial.vec[i]);
    loss+=dist/target.vec.length+.24*Math.abs(Math.log(target.ratio/trial.ratio))+.23*Math.abs(target.density-trial.density)
  }
  const ratios=widths.filter(q=>q.text.length>2&&q.text.length<=24).slice(0,14).map(q=>{
    const m=ctxMeasure.measureText(q.text);
    return Math.log(Math.max(1,m.actualBoundingBoxLeft+m.actualBoundingBoxRight)/q.w)
  });
  if(ratios.length>2){
    const mean=ratios.reduce((n,r)=>n+r,0)/ratios.length;
    loss+=data.length*1.25*ratios.reduce((a,r)=>a+Math.min(.15,Math.abs(r-mean)),0)/ratios.length
  }
  return loss/data.length
}
async function scanTypeface(t,page,canvas){
  const sx=canvas.width/page.w,sy=canvas.height/page.h;
  const indic=/[\u0900-\u097f]/.test(t.text),list=t.words?.length?t.words:[t];
  const samples=list.filter(w=>w.text.length>=2&&w.text.length<=21&&w.h>=2&&(indic?/[\u0900-\u097f]/.test(w.text):/^[ -~]+$/.test(w.text)))
    .sort((a,b)=>Math.abs(a.text.length-7)-Math.abs(b.text.length-7)).slice(0,4).map(word=>({
      word,target:inkProfile(canvas,{x:word.x*sx-1,y:word.y*sy-1,w:word.w*sx+2,h:word.h*sy+2})
    })).filter(x=>x.target);
  if(!samples.length)return null;
  const selected=new Set();
  if(!indic){
    const ms=await (metricsData??=asset('metrics'));
    const ranked=variants.map(v=>{
      let cost=0;
      for(const {word,target} of samples){
        let w=0,a=0,d=0,ink=0;
        for(const ch of word.text){
          let z=v.id*380+(ch.charCodeAt(0)-32)*4;
          w+=ms[z]/4;a=Math.max(a,ms[z+1]);d=Math.max(d,ms[z+2]);ink+=2*ms[z+3]
        }
        const h=Math.max(1,a+d),area=Math.max(1,w*h);
        cost+=Math.abs(Math.log(Math.max(.01,w/h/target.ratio)))+.96*Math.abs(target.density-ink/area)
      }
      return {cost,v}
    }).sort((a,b)=>a.cost-b.cost);
    for(const {v} of ranked.slice(0,22))selected.add(v)
  }
  const likely=indic?FAMILIES.filter(f=>f.faces.some(q=>q[1]>=0)).map(f=>f.id):['arimo','tinos','carlito','caladea','cousine','roboto','poppins','inter','open-sans','lato','noto-sans','montserrat','source-sans-3','libre-baskerville','merriweather','playfair-display','raleway','nunito','oswald'];
  for(const id of likely)for(const w of [400,700])selected.add(nearestStyle(id,w,false));
  if(!indic)for(const id of ['arimo','tinos','carlito'])for(const w of [400,700])selected.add(nearestStyle(id,w,true));
  const group=[...selected].filter(Boolean);
  const scores=[];
  for(let i=0;i<group.length;i+=8){
    await Promise.all(group.slice(i,i+8).map(async v=>{
      try{await loadVariant(v);scores.push({v,score:compareWords(samples,v,list)})}catch{}
    }))
  }
  const best=scores.sort((a,b)=>a.score-b.score)[0];
  if(!best)return null;
  const v=best.v,fit={font:v.family.id,weight:v.weight,italic:v.italic,bold:v.weight>=600,scanMatch:v.family.id};
  ctxMeasure.font=cssFont({...fit,fs:50});
  const m=ctxMeasure.measureText(t.text);
  const fs=t.h*50/Math.max(1,m.actualBoundingBoxAscent+m.actualBoundingBoxDescent);
  fit.fs=Math.max(t.fs*.73,Math.min(t.fs*1.38,fs));
  fit.baseline=t.y+fit.fs*m.actualBoundingBoxAscent/50;
  return fit
}
// A Type 3 PDF contains drawing commands. Its font name may omit the
// actual instance weight. Compare the available styles against the page.
async function outlineVariant(t,f){
  const family=byFamily.get(f.id);
  if(!family||!t.text.trim()||t.text.trim().length>65)return null;
  const c=$('#base'),sx=c.width/current().w,sy=c.height/current().h;
  const target=inkProfile(c,{x:t.x*sx,y:t.y*sy,w:t.w*sx,h:Math.max(t.h,t.base-t.y+.27*t.fs)*sy});
  if(!target)return null;
  const samples=[{word:t,target}];
  const candidates=await Promise.all(family.options.map(async v=>{
    try{
      await loadVariant(v);
      return {v,score:compareWords(samples,v)+.000025*Math.abs(f.weight-v.weight)+.015*(f.italic!==v.italic)}
    }catch{return null}
  }));
  return candidates.filter(Boolean).sort((a,b)=>a.score-b.score)[0]?.v
}
async function detectFace(t){
  const f=pdfFaces.get(t.faceRef);
  if(f){
    if(f.embedded&&![...document.fonts].some(face=>face.family.replace(/["']/g,'')===t.faceRef&&face.status==='loaded'))f.embedded=false;
    if(f.type3&&f.id&&!f.instanceChecked){
      const v=await outlineVariant(t,f).catch(()=>null);
      if(v){
        f.weight=v.weight;f.italic=v.italic;f.instanceChecked=true
      }
    }
    const props={faceRef:t.faceRef,font:'pdf',weight:f.weight,bold:f.weight>=600,italic:f.italic};
    if(f.embedded||!f.system)await loadVariant(chosenVariant(props)).catch(()=>{});
    return props
  }
  if(t.confidence!=null){
    return await scanTypeface(t,current(),$('#base')).catch(()=>null)
  }
  return null
}
