const ic=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" class="ic">'+ICONS[k]+'</svg>';
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);
const on=(s,fn)=>$(s).onclick=fn;
const compact=()=>matchMedia('(max-width:970px)').matches;
const current=()=>S.pages[S.index];
const totalRot=p=>mod(p.rot+p.turn);
const angleLabel=r=>r===270?'90° left':r===90?'90° right':r===180?'180°':'Upright';
const S={doc:null,index:0,pages:[],file:null,lines:[],selected:null,tool:'select',zoom:0,undo:[],redo:[],showLines:false,busy:false,cancel:false};
let timer,revision=0;
function toast(message,ms=3600){const el=$('#toast');el.hidden=false;el.textContent=message;clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,ms)}
function modal(title,body){
  $('#modal-title').textContent=title;$('#content').innerHTML=body;
  if(!$('#dialog').open)$('#dialog').showModal()
}
function closeModal(){$('#dialog').close()}
on('#modal-x',closeModal);
function problem(e){
  console.error(e);
  const msg=e?.message||String(e);
  modal('Could not finish',"<p>"+esc(/password|encrypt|loading aborted|worker was destroyed/i.test(msg)?"This PDF may be locked. Open an unprotected copy that you have permission to edit.":msg.slice(0,245))+"</p><p>Your original file is unchanged.</p><button class='outline' id='back'>Go back</button>");
  on('#back',closeModal)
}
function busy(op,sub='',v=null,cancel=false){
  if(!S.busy)S.cancel=false;
  S.busy=true;$('#busy').hidden=false;$('#operation').textContent=op;$('#sub').textContent=sub;
  if(v==null)$('progress').removeAttribute('value');else $('progress').value=Math.round(100*v);
  $('#stop-wrap').hidden=!cancel;$('#stop').textContent=S.cancel?'Stopping…':'Stop after this page'
}
function idle(){S.busy=false;$('#busy').hidden=true}
on('#stop',()=>{S.cancel=true;$('#stop').textContent='Stopping…'});
on('#open',()=>$('#pick').click());on('#import',()=>$('#photos').click());
on('#sample',async()=>{try{await openFiles([new File([await asset('sample')],"Reading room.pdf",{type:'application/pdf'})])}catch(e){problem(e)}});
function wirePicker(id,fn){$(id).onchange=async e=>{let files=[...e.target.files];e.target.value='';if(files.length)try{await fn(files)}catch(err){problem(err)}}}
wirePicker('#pick',openFiles);wirePicker('#photos',openFiles);
for(const ev of ['dragover','drop'])window.addEventListener(ev,e=>{e.preventDefault();if(!S.doc)$('#drop').classList.toggle('over',ev==='dragover')});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#drop').classList.remove('over')});
window.addEventListener('drop',e=>{if(!S.doc&&!S.busy&&e.dataTransfer.files.length)openFiles([...e.dataTransfer.files])});
function choosePdfMode(file,count){
  const option=(id,icon,title,caption)=>'<button id="'+id+'" class="outline open-choice"><span>'+ic(icon)+'</span><span><b>'+title+'</b><small>'+caption+'</small></span>'+ic('chevron-right')+'</button>';
  return new Promise(resolve=>{
    let choice=null;
    modal('How do you want to open this PDF?',
      '<p class="open-name">'+esc(file.name)+' · '+count+(count===1?' page':' pages')+'</p>'+
      option('edit-original','file-pen-line','Edit as-is','Keep the original page directions and start editing right away.')+
      option('orient-pages','rotate-cw','Auto-orient pages','Check every page and rotate sideways or upside-down pages before editing.'));
    $('#dialog').addEventListener('close',()=>resolve(choice),{once:true});
    on('#edit-original',()=>{choice='original';closeModal()});
    on('#orient-pages',()=>{choice='auto';closeModal()});
    $('#edit-original').focus()
  })
}
function originalPage(num){
  return {num,rot:0,turn:0,auto:0,review:false,autoReview:false,reason:'Original orientation',
    original:true,thumb:null,w:0,h:0,chars:null,edits:[],ocr:null}
}
// Generate previews only for pages in or near the visible rail. Never run
// orientation detection in this path, even after the initial page opens.
const previews=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting||!target.isConnected||!S.doc)continue;
    previews.unobserve(target);
    const p=S.pages[Number(target.dataset.num)-1];
    if(p?.original&&!p.thumb&&!p.previewing)loadPreview(S.doc,p)
  }
},{root:$('#thumbs'),rootMargin:'220px 0px'});
async function loadPreview(doc,p){
  p.previewing=true;
  try{
    const pg=await doc.getPage(p.num);
    if(doc!==S.doc)return;
    const c=await render(pg,0,260);
    if(doc!==S.doc)return;
    p.thumb=thumbnail(c);c.width=1;
    const holder=$('.thumb[data-num="'+p.num+'"] div');
    if(holder){const img=new Image();img.alt='';img.src=p.thumb;img.style.transform='rotate('+totalRot(p)+'deg)';holder.replaceChildren(img)}
    if(current()!==p)pg.cleanup()
  }catch(e){if(doc===S.doc)console.warn('Preview unavailable',p.num,e)}
  finally{p.previewing=false}
}
async function openFiles(files){
  if(S.busy||S.doc||S.opening||$('#dialog').open)return;
  S.opening=true;
  const pdf=files[0].type==='application/pdf'||/\.pdf$/i.test(files[0].name);
  let doc;
  try{
    if((pdf&&files.length>1)||(!pdf&&files.some(f=>!/^image\//.test(f.type)&&!/\.(png|jpe?g|webp)$/i.test(f.name))))throw Error('Choose one PDF or one or more JPG, PNG or WebP photos.');
    busy('Opening document…');await wait(24);
    let file=files[0];
    if(!pdf){
      const bytes=await photosToPDF(files,(i,n)=>busy('Importing photos','Photo '+(i+1)+' of '+n,i/n));
      file=new File([bytes],files[0].name.replace(/\.[^.]+$/,'')+'.pdf',{type:'application/pdf'})
    }
    doc=await loadPDF(new Uint8Array(await file.arrayBuffer()));
    const pages=[];let rotated=0,failed=0;
    if(!doc.numPages)throw Error('The PDF has no pages.');
    let mode='auto';
    if(pdf){
      idle();
      mode=await choosePdfMode(file,doc.numPages);
      if(!mode){await doc.destroy();return}
      busy('Opening document…')
    }
    if(mode==='original'){
      for(let n=1;n<=doc.numPages;n++)pages.push(originalPage(n))
    }else for(let n=1;n<=doc.numPages;n++){
      busy('Checking page direction','Page '+n+' of '+doc.numPages+'  ·  '+rotated+' rotated',(n-1)/doc.numPages,true);
      let p;
      try{p=await analyze(doc,n)}catch(e){
        console.warn('Page '+n,e);failed++;
        p={num:n,rot:0,turn:0,auto:0,review:true,autoReview:true,reason:'Could not analyze page',w:595,h:842,thumb:null,chars:0,edits:[],ocr:null}
      }
      pages.push(p);if(p.rot)rotated++;
      if(n%3===0)await wait(0);
      if(S.cancel){await doc.destroy();return}
    }
    if(failed===pages.length)throw Error('Unable to render this PDF. Try another copy or a more recent browser.');
    const failedOCR=!pdf?await readPages(doc,pages,$('#lang').value):0;
    Object.assign(S,{doc,file,pages,index:0,selected:null,tool:'select',undo:[],redo:[],lines:[],zoom:0,photo:!pdf,showLines:!pdf,exportStatus:null});
    $('#file-title').textContent=file.name;document.body.classList.add('open');$('#rail').classList.remove('closed');
    $('#filter').value='';filters('all');
    await go(0,true);
    if(failedOCR)toast('Some photos have no recognized text. Choose a language and try Read text.');
    else if(!pdf)toast('Choose a recognized line to edit it.');
    else if(mode==='auto')toast(rotated+' of '+pages.length+' pages rotated.'+(pages.some(p=>p.review)?' Check flagged pages before export.':''))
  }catch(e){if(!S.doc&&doc)await doc.destroy().catch(()=>{});problem(e)}
  finally{S.opening=false;idle()}
}
async function readPages(doc,pages,lang,scope='all'){
  let failures=0;
  for(const [i,p] of pages.entries()){
    const update=v=>busy('Reading printed text','Page '+p.num+'  ·  '+(i+1)+' of '+pages.length+'  ·  '+Math.round(v*100)+'%',(i+v)/pages.length,true);
    update(0);
    try{
      let pg=await doc.getPage(p.num);
      if(p.original&&p.chars===null)await textItems(pg,p);
      if((scope==='scanned'&&p.chars>=24)||(scope==='missing'&&(p.chars||p.formText))){
        pg.cleanup();if(S.cancel)break;continue
      }
      let lines=await recognize(pg,p,lang,update);
      if(lines.length)p.ocr=lines;else failures++;
      pg.cleanup()
    }catch(e){failures++;console.warn('OCR',e);if(i===0){toast('Read text failed. Try a clearer photo or restart the app.');break}}
    if(S.cancel)break
  }
  return failures
}
function openRead(){
  modal("Read text from a scan",'<p>Turn printed words into editable lines. Correct the page direction first. Check names and numbers after recognition.</p>'+
  '<label>Language<select id="ol">'+$('#lang').innerHTML+'</select></label><label>Pages<select id="scope"><option value="this">Current page</option><option value="scanned">All pages without selectable text</option><option value="all">All pages</option></select></label>'+
  '<p class="subtle">Pages with edits are skipped. Reading a full book can take several minutes.</p><button class="primary" id="go-read">'+ic('scan-text')+' Read text</button>');
  $('#ol').value=$('#lang').value;
  on('#go-read',async()=>{
    let scope=$('#scope').value,lang=$('#ol').value;$('#lang').value=lang;
    closeModal();hideSides();
    const targets=(scope==='this'?[current()]:S.pages.filter(p=>scope==='all'||p.chars<24)).filter(p=>!p.edits.length);
    if(!targets.length)return toast('No matching pages without edits. Undo edits to re-read this page.');
    try{
      const failures=await readPages(S.doc,targets,lang,scope);S.showLines=true;
      await go(S.index,true);filters();
      toast(failures?'Some text could not be read. Try a clearer scan or a different language.':'Select a recognized line to edit it.')
    }catch(e){problem(e)}finally{idle()}
  })
}
on('#read',openRead);
function returnToUpload(){
  closeModal();revision++;previews.disconnect();
  const doc=S.doc;
  Object.assign(S,{doc:null,file:null,index:0,pages:[],selected:null,draft:null,undo:[],redo:[],lines:[],
    loading:false,tool:'select',photo:false,zoom:0,showLines:false,exportStatus:null,cancel:false});
  doc?.destroy().catch(()=>{});
  gesture=null;
  for(const pic of pictures.values())pic.close?.();
  pdfFaces.clear();pictures.clear();if(oWorker){oWorker.terminate();oWorker=null}
  for(const id of ['#pick','#photos','#insert'])$(id).value='';
  hideSides();$('#thumbs').replaceChildren();$('#targets').replaceChildren();$('#inspector').replaceChildren();
  $('#base').width=$('#paint').width=1;$('#file-title').textContent=$('#summary').textContent='';
  clearTimeout(timer);$('#toast').hidden=true;$('#tools').scrollLeft=0;
  document.body.classList.remove('open');$('#open').focus({preventScroll:true})
}
function endDocument(){
  if(!S.doc||S.busy)return;
  if(!S.photo&&!S.pages.some(p=>p.edits.length||p.ocr?.length||totalRot(p)))return returnToUpload();
  modal('Back to uploads?','<p>Going back closes this document. Export a copy first to keep your changes. Your original file stays unchanged.</p><div class="row"><button id="stay" class="outline">Keep editing</button><button id="leave" class="primary">Back to uploads</button></div>');
  on('#stay',closeModal);on('#leave',returnToUpload)
}
on('#home',endDocument);
on('#back-upload',endDocument);
on('#help',()=>{
  modal('Using Smit PDF', '<p><b>1. Open a PDF or import photos.</b><br>Choose Edit as-is to keep all pages unchanged or Auto-orient pages to check and correct their direction. Use the rotate buttons to adjust a page manually. Choose Back to open a different file.</p><p><b>2. Click a line to edit it.</b><br>On a scan, use Read text first. For mixed pages, read the whole page. Click the font name to preview other styles. Scans and missing letters may use substitutes. Pick Region to move or replace an image or part of a document. Drag the blue handle to resize an object.</p><p><b>3. Export a copy.</b><br>Choose a regular PDF for printing. Choose Fillable to make detected lines interactive in a form-compatible PDF reader.</p><p class="subtle">Printed text works best. Check small print, tables, handwriting, and mixed directions. Covering content is a visual edit, not secure redaction. Editing may invalidate signatures. Use an unlocked PDF. Keep the original.</p><button id="lic" class="outline">About and licenses</button>');
  on('#lic',async()=>modal('Smit PDF 1.1','<p>Local PDF editor for Windows and Android.</p><pre>'+esc(textOf(await asset('licenses')))+'</pre>'))
});
function filters(preferred){
  const counts=S.pages.reduce((a,p)=>{a.rot+=!!totalRot(p);a.review+=p.review?1:0;a.edited+=p.edits.length>0?1:0;return a},{rot:0,review:0,edited:0});
  $('#count').textContent=S.pages.length;
  $('#summary').textContent=S.pages.length+(S.pages.length===1?' page · ':' pages · ')+counts.rot+' rotated'+(counts.review?' · '+counts.review+' to check':'');
  const f=$('#filter'),old=preferred||f.value;
  f.innerHTML=['all','review','rot','edited'].map((k,i)=>'<option value="'+k+'">'+['All pages','To check ('+counts.review+')','Rotated ('+counts.rot+')','Edited ('+counts.edited+')'][i]+'</option>').join('');
  f.value=old&&old!=='all'&&!counts[old]?'all':old||'all';listPages()
}
function listPages(){
  previews.disconnect();
  const f=$('#filter').value;
  $('#thumbs').innerHTML=S.pages.filter(p=>f==='all'||(f==='rot'&&totalRot(p))||(f==='review'&&p.review)||(f==='edited'&&p.edits.length)).map(p=>{
    const a=totalRot(p);
    return '<button class="thumb '+(S.index===p.num-1?'selected':'')+'" data-num="'+p.num+'" title="'+esc(p.reason)+'"><div>'+(p.thumb?'<img loading="lazy" alt="" style="transform:rotate('+a+'deg)" src="'+p.thumb+'">':ic('file-text'))+'</div>'+
    'Page '+p.num+(p.edits.length?' · Edited':'')+(p.review||a?'<span class="badge '+(p.review?'amber':'')+'">'+ic(p.review?'triangle-alert':a===270?'rotate-ccw':'rotate-cw')+'</span>':'')+'</button>'
  }).join('');
  if(S.pages[0]?.original)for(const node of $$('.thumb'))if(!S.pages[Number(node.dataset.num)-1].thumb)previews.observe(node)
}
$('#filter').onchange=listPages;
$('#thumbs').onclick=e=>{let el=e.target.closest('[data-num]');if(el){hideSides();go(+el.dataset.num-1)}};
function updateButtons(){
  const p=current();if(!p)return;
  $('#number').value=p.num;$('#number').max=S.pages.length;$('#total').textContent='/ '+S.pages.length;
  $('#prev').disabled=S.index===0;$('#next').disabled=S.index===S.pages.length-1;
  $('#undo').disabled=!S.undo.length;$('#redo').disabled=!S.redo.length;
  $('#notice').hidden=!p.review;$('#notice span').textContent=p.reason+'. Check this page.';
  $('#dismiss').textContent='Looks right';
  $$('.thumb.selected').forEach(x=>x.classList.remove('selected'));
  const th=$('.thumb[data-num="'+p.num+'"]');if(th){th.classList.add('selected');th.scrollIntoView({block:'nearest'})}
}
async function go(i,keep=false){
  if(!S.doc||i<0||i>=S.pages.length)return;
  const rev=++revision;S.index=i;S.lines=[];S.selected=null;S.draft=null;S.tool='select';S.loading=true;
  if(!keep)S.zoom=0;
  updateButtons();hideSides();const p=current();$('#targets').replaceChildren();$('#paper').style.visibility='hidden';
  $('#inspector').replaceChildren();
  try{
    const pg=await S.doc.getPage(p.num),vp=view(pg,p.rot);
    p.w=vp.width;p.h=vp.height;
    const [c,lines]=await Promise.all([render(pg,p.rot,compact()?1710:2120,3800000),textItems(pg,p)]);
    if(rev!==revision)return;
    S.lines=lines;p.formText=lines.some(t=>t.id.startsWith('f'));c.id='base';$('#base').replaceWith(c);
    $('#paint').width=c.width;$('#paint').height=c.height;$('#paper').style.visibility='visible';
    S.loading=false;
    layout();$('#scroll').scrollTo(0,0);selectTool('select');pg.cleanup()
  }catch(e){if(rev===revision){S.loading=false;problem(e)}}
}
function layout(){
  const p=current();if(!p||!p.w||!p.h)return;
  const el=$('#scroll'),gap=2*parseFloat(getComputedStyle(el).paddingLeft),odd=p.turn%180!==0;
  const width=odd?p.h:p.w,height=odd?p.w:p.h,fitW=Math.max(50,el.clientWidth-gap-2)/width;
  const fitH=Math.max(50,el.clientHeight-gap-2)/height;
  S.scale=S.zoom===-1?fitW:S.zoom||(compact()?fitW:Math.min(fitW,fitH));
  const scale=S.scale;
  $('#bounds').style.width=width*scale+'px';$('#bounds').style.height=height*scale+'px';
  Object.assign($('#paper').style,{width:p.w*scale+'px',height:p.h*scale+'px',left:((width-p.w)/2*scale)+'px',top:((height-p.h)/2*scale)+'px',transform:'rotate('+p.turn+'deg)'});
  $('#zoom').textContent=Math.round(scale*100)+'%'
}
new ResizeObserver(layout).observe($('#scroll'));
on('#prev',()=>go(S.index-1));on('#next',()=>go(S.index+1));$('#number').onchange=e=>{let n=Math.floor(Number(e.target.value));if(n>0&&n<=S.pages.length)go(n-1);else updateButtons()};
$('#number').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
for(const [k,z] of [['in',1.22],['out',1/1.22],['fit',-1],['zoom',0]])on('#'+k,()=>{S.zoom=z<=0?z:Math.max(.15,Math.min(5,S.scale*z));layout()});
function hideSides(){$$('#side,#rail').forEach(e=>e.classList.remove('show'))}
on('#veil',hideSides);
on('#list',()=>{if(compact()){$('#side').classList.remove('show');$('#rail').classList.toggle('show');updateButtons()}else $('#rail').classList.toggle('closed')});
on('#close-rail',()=>{if(compact())hideSides();else $('#rail').classList.add('closed')});
on('#options',()=>{hideSides();$('#side').classList.add('show')});
on('#close-side',()=>{hideSides();selectTool('select')});
function snap(p){return {edits:structuredClone(p.edits),review:p.review,rot:p.rot,turn:p.turn,ocr:p.ocr}}
function record(){const p=current();S.undo.push({i:S.index,data:snap(p)});if(S.undo.length>65)S.undo.shift();S.redo=[];updateButtons()}
function historyMove(from,to){
  if(!from.length||S.loading||S.busy)return;
  const {i,data}=from.pop(),p=S.pages[i];to.push({i,data:snap(p)});Object.assign(p,data);filters();go(i,true)
}
on('#undo',()=>historyMove(S.undo,S.redo));on('#redo',()=>historyMove(S.redo,S.undo));
function rotate(delta){
  if(S.loading)return;
  const p=current();record();p.review=false;
  if(p.edits.length)p.turn=mod(p.turn+delta);
  else{p.rot=mod(p.rot+p.turn+delta);p.turn=0;if(p.ocr){p.ocr=null;toast('Rotated. Use Read text again to update the lines.')}}
  filters();go(S.index)
}
on('#ccw',()=>rotate(-90));on('#cw',()=>rotate(90));
on('#dismiss',()=>{record();current().review=false;filters();updateButtons();inspect()});
on('#export',()=>{
  if(S.loading)return;
  if(S.draft){hideSides();selectTool('select')}
  let n=S.pages.filter(p=>p.review).length,edits=S.pages.some(p=>p.edits.length);
  const pending=S.pages.filter(p=>!p.chars&&!p.ocr&&!p.edits.length&&!p.formText&&p.reason!=='Blank or nearly blank');
  const readLabel=pending.some(p=>p.chars===null)?'Read text on pages without selectable text':'Read text on '+pending.length+' scanned page'+(pending.length>1?'s':'');
  const stem=S.file.name.replace(/\.pdf$/i,'').substring(0,100);
  modal('Export a copy','<label>File name<input id="save-name"></label>'+
  '<label class="choice"><input type="radio" name="format" value="normal" checked><span>Standard PDF<small>Best for reading and printing. Rotation keeps the original page quality. Recognized text is searchable.</small></span></label>'+
  '<label class="choice"><input type="radio" name="format" value="fields"><span>Fillable PDF<small>Turn detected lines into editable form fields. Spacing and fonts can change.</small></span></label>'+
  (pending.length?'<div id="export-read" hidden><label class="choice"><input type="checkbox" checked id="autoRead"><span>'+readLabel+'<small>Large scans can take several minutes. For better control, run Read text and review each page first.</small></span></label><select id="exportLang" aria-label="Read text language" style="margin-top:8px;width:100%">'+$('#lang').innerHTML+'</select></div>':'')+
  (n?'<p>'+n+' page(s) flagged for review. Check their orientation before printing.</p>':'')+
  '<p class="subtle">'+(edits?'Edited pages are rebuilt at print resolution. ':'')+'Rebuilt pages can lose links, layers and existing form controls. Saving can invalidate signatures. Keep the original.</p><button class="primary" id="save">'+ic('download')+' Save PDF</button>');
  $('#save-name').value=stem+'-fixed.pdf';
  if($('#exportLang'))$('#exportLang').value=$('#lang').value;
  $$('input[name=format]').forEach(el=>el.onchange=()=>{if($('#export-read'))$('#export-read').hidden=el.value==='normal';if([stem+'-fixed.pdf',stem+'-fillable.pdf'].includes($('#save-name').value))$('#save-name').value=stem+(el.value==='normal'?'-fixed.pdf':'-fillable.pdf')});
  on('#save',async()=>{
    const fields=$('input[name=format]:checked').value==='fields';
    let name=$('#save-name').value.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/\.pdf$/i,'').trim().slice(0,130);
    if(!name)name='Smit PDF';name+='.pdf';
    if(name.toLowerCase()===S.file.name.toLowerCase())name=name.slice(0,-4)+'-copy.pdf';
    closeModal();S.exportStatus=null;
    try{
      let missing=0;
      if(fields&&pending.length&&$('#autoRead').checked){
        missing=await readPages(S.doc,pending,$('#exportLang').value,'missing');
        await go(S.index,true);
        if(S.cancel){toast('Export stopped. Completed text recognition is available for review.');return}
      }
      busy('Preparing your PDF…');await wait(20);
      const bytes=await buildExport(S,fields,(i,n)=>busy('Preparing your PDF',i<n?'Page '+(i+1)+' of '+n:'Finishing…',i/n));
      busy('Saving PDF…',name);
      const result=await deliver(bytes,name);
      if(result)modal('PDF ready','<p><b>'+esc(name)+'</b><br>'+esc(result)+'</p>'+(fields?'<p>'+S.exportStatus.fcount+' editable fields created. Review the layout in a form-compatible reader.</p>':'')+(missing?'<p>'+missing+' page(s) had no readable text and were kept as images.</p>':'')+(S.exportStatus?.warn?'<p>Some scripts or symbols are preserved visually only.</p>':'')+'<button class="primary" id="done">Done</button>');
      if(result)on('#done',closeModal)
    }catch(e){problem(e)}finally{idle()}
  })
});
window.backSmit=()=>{
  if(S.busy){if(!$('#stop-wrap').hidden)$('#stop').click();return true}
  if($('#dialog').open){closeModal();return true}
  if($('aside.show')){hideSides();return true}
  if(S.doc){if(S.selected||S.tool!=='select')selectTool('select');else endDocument();return true}
  return false
};
window.addEventListener('keydown',e=>{
  if(!S.doc||S.busy||$('#dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(e.key==='Escape'){hideSides();selectTool('select')}
  if((e.ctrlKey||e.metaKey)&&['s','z','y'].includes(e.key.toLowerCase())){
    e.preventDefault();$(e.key.toLowerCase()==='s'?'#export':e.shiftKey||e.key==='y'?'#redo':'#undo').click();return
  }
  if(e.key==='ArrowLeft')$('#prev').click();
  if(e.key==='ArrowRight')$('#next').click();
  if(e.key==='Delete'&&S.selected)removeSelection()
});
