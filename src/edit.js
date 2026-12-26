let uid=0,gesture=null,matchRequest=0;
const unique=()=>String(++uid);
const active=()=>S.draft||current()?.edits.find(e=>e.id===S.selected);
const limits=(x,min,max)=>Math.min(Math.max(x,min),Math.max(min,max));
const toolNames={text:"Add text",cover:"Cover",lift:"Select region",highlight:"Highlight",draw:"Draw",image:"Image"};
const colors={text:'#1a1d21',cover:'#ffffff',highlight:'#ffce24',draw:'#214c96'};
function selectTool(tool){
  if(S.loading)return;
  matchRequest++;
  S.tool=tool;S.selected=null;S.draft=null;gesture=null;
  $$('[data-tool]').forEach(el=>el.classList.toggle('active',el.dataset.tool===tool));
  $('#paper').classList.toggle('drawing',tool!=='select');
  paint();inspect();
  if(compact()&&tool!=='select')toast(tool==='text'?'Tap the page to place text.':tool==='lift'?'Drag across the area you want to move.':tool==='draw'?'Draw on the page with your finger.':'Drag on the page to mark an area.')
}
$$('[data-tool]').forEach(el=>el.onclick=()=>selectTool(el.dataset.tool));
function paint(overlay){
  const p=current();if(!p||S.loading)return;
  const c=$('#paint'),g=c.getContext('2d');g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,c.width,c.height);g.scale(c.width/p.w,c.height/p.h);
  for(const e of p.edits)drawEdit(g,e);
  if(overlay)drawEdit(g,overlay);
  const target=$('#targets');target.classList.toggle('outlined',S.showLines);
  const box=(e,obj)=>'<div '+(obj?'data-obj':'data-line')+'="'+e.id+'" class="'+(obj?'object':'line')+(S.selected===e.id?' selected':'')+(e.confidence<75?' low':'')+'" style="left:'+100*e.x/p.w+'%;top:'+100*e.y/p.h+'%;width:'+100*e.w/p.w+'%;height:'+100*e.h/p.h+'%" '+(obj?'':'title="Edit text"')+'>'+(obj&&e.id===S.selected&&e.kind!=='draw'?'<span class="handle"></span>':'')+'</div>';
  const shown=S.draft?[...p.edits,S.draft]:p.edits;
  target.innerHTML=remaining(S.lines,shown).map(e=>box(e,false)).join('')+shown.map(e=>box(e,true)).join('')
}
function recordObject(){
  record();
  if(S.draft){
    current().edits.push(S.draft);S.draft=null;filters()
  }
}
function newEdit(e,show=true){
  e.id=unique();selectTool('select');
  if(e.ref)S.draft=e;
  else{record();current().edits.push(e);filters()}
  S.selected=e.id;paint();inspect();updateButtons();
  if(compact()&&show)$('#side').classList.add('show')
}
function removeSelection(){
  const p=current(),e=active();if(!e)return;
  if(!S.draft){record();p.edits=p.edits.filter(x=>x!==e)}hideSides();selectTool('select');filters();updateButtons()
}
function sampled(t){
  const c=$('#base'),ctx=c.getContext('2d'),p=current();
  const x=Math.max(0,(t.x-1)*c.width/p.w|0),y=Math.max(0,(t.y-1)*c.height/p.h|0);
  const w=Math.max(1,Math.min(c.width-x,Math.ceil((t.w+2)*c.width/p.w))),h=Math.max(1,Math.min(c.height-y,Math.ceil((t.h+2)*c.height/p.h)));
  const pixels=ctx.getImageData(x,y,w,h).data;
  const shades=[];
  for(let i=0;i<pixels.length;i+=4*Math.max(1,pixels.length/50000|0)){
    shades.push([pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114,i])
  }
  shades.sort((a,b)=>a[0]-b[0]);
  const hex=v=>{const n=shades[Math.floor((shades.length-1)*v)][1];return '#'+[0,1,2].map(i=>pixels[n+i].toString(16).padStart(2,'0')).join('')};
  return shades[Math.floor(shades.length*.5)][0]>126?[hex(.01),hex(.88)]:[hex(.96),hex(.1)]
}
async function editLine(t){
  if(!t||S.busy)return;
  $('#toast').hidden=true;
  const [color,bg]=sampled(t),p=current(),edge=Math.min(t.h*.11,1.65),rev=revision,request=++matchRequest;
  let match;
  const delay=setTimeout(()=>{if(rev===revision&&request===matchRequest)toast('Matching font…',8000)},220);
  try{match=await detectFace(t)}finally{
    clearTimeout(delay);
    if(request===matchRequest&&$('#toast').textContent==='Matching font…')$('#toast').hidden=true
  }
  if(request!==matchRequest||rev!==revision||current()!==p||S.tool!=='select'||S.busy||$('#dialog').open)return;
  const style={kind:'text',ref:t.id,text:t.text,color,bg,bold:!!t.bold,italic:false,font:t.serif?'serif':'sans',fs:t.fs,confidence:t.confidence,...match};
  const len=runWidth(style,t.text);
  if(!match&&t.text.length>2&&len<t.w*.87&&len>.5*t.w)style.bold=true;
  style.scaleX=len>0&&t.w/len>.78&&t.w/len<1.21?t.w/len:1;
  const next=S.lines.filter(q=>q.x>=t.x+t.w-.2&&q!==t&&Math.min(q.y+q.h,t.y+t.h)>Math.max(q.y,t.y)+t.h*.3);
  const maxWidth=Math.max(t.w,Math.min(p.w,...next.map(l=>l.x-1))-t.x);
  const box={...style,x:t.x,y:Math.max(0,(style.baseline||t.base||t.y+t.h*.83)-.91*style.fs),w:Math.min(maxWidth,t.w+1.2),h:style.fs*1.21,maxWidth,
    cover:{x:t.x-edge,y:t.y-edge,w:t.w+edge*2,h:Math.max(t.h+edge*2,t.faceRef?t.base-t.y+.32*t.fs+edge:0)}};
  box.source={...box,words:t.words};
  newEdit(box);
  $('#words').focus();$('#words').select()
}
function inspect(){
  const p=current();if(!p)return;const t=S.tool,e=active(),el=$('#inspector');
  $('#close-side').hidden=!compact()&&!e&&t==='select';
  $('#side-title').textContent=e?(e.kind==='text'?'Edit text':toolNames[e.kind]):t==='select'?'Page '+p.num:toolNames[t];
  if(!e&&t==='select'){
    let n=S.lines.length,uncertain=S.lines.filter(l=>l.confidence<75).length;
    const status=p.review?'Check direction':totalRot(p)?'Rotated '+angleLabel(totalRot(p)):p.original?'Original orientation':'Upright';
    const reason=totalRot(p)!==p.auto?'Manually adjusted':p.original?'Automatic rotation skipped':p.reason;
    el.innerHTML='<section><h3 class="'+(p.review?'warn':'good')+'">'+ic(p.review?'triangle-alert':'circle-check')+status+'</h3><p>'+esc(reason)+'</p><div class="row"><button id="left" class="outline">'+ic('rotate-ccw')+' Left</button><button id="right" class="outline">'+ic('rotate-cw')+' Right</button></div>'+
    '<button id="reset-dir" class="link" '+(totalRot(p)===p.auto?'disabled':'')+'>'+(p.original?'Reset to original':'Use detected angle')+'</button></section>'+
    '<section><h3>'+ic('scan-text')+(n?(p.ocr?n+' recognized lines':'Editable text'):'Scan or image')+'</h3><p>'+(n?'Choose a line on the page to edit it. Drag the corner to change its width.':'Read printed text to turn this page into editable lines.')+'</p>'+
    (uncertain?'<p class="warn">'+uncertain+' uncertain lines. Check orange outlines.</p>':'')+
    (n?'<label><input id="show-lines" type="checkbox" '+(S.showLines?'checked':'')+'> Show text outlines</label><button id="copy-lines" class="outline">'+ic('clipboard-copy')+' Copy text</button>':'')+
    '<button id="ocr-btn" class="'+(n?'outline':'primary')+'">'+ic('scan-text')+' '+(p.ocr?'Read again':'Read text')+'</button></section>'+
    '<section><h3>'+ic('square-dashed-mouse-pointer')+' Edit a picture</h3><p>Use Region to select, move or replace part of the page.</p></section>';
    on('#left',()=>rotate(-90));on('#right',()=>rotate(90));on('#reset-dir',()=>rotate(p.auto-totalRot(p)));
    on('#ocr-btn',openRead);
    if(n){
      $('#show-lines').onchange=ev=>{S.showLines=ev.target.checked;paint()};
      on('#copy-lines',async()=>{
        const txt=[...remaining(S.lines,p.edits),...p.edits.filter(e=>e.kind==='text')].sort((a,b)=>a.y-b.y||a.x-b.x).map(x=>x.text).join('\n');
        try{await navigator.clipboard.writeText(txt);toast('Text copied.')}catch{modal('Copy text','<textarea rows="9" id="clip"></textarea>');$('#clip').value=txt;$('#clip').select()}
      })
    }
    return
  }
  if(!e){
    const hint={text:'Click the page to place a new text box.',lift:'Draw a rectangle over part of the page. Move, resize or replace the selected picture.',cover:'Drag over anything you want to hide. This is a visual cover only.',draw:'Drag to draw a line or sign the page.',highlight:'Drag across the words to highlight them.'};
    el.innerHTML='<section><p>'+hint[t]+'</p>'+(colors[t]?'<label>Color <input type="color" id="preset" value="'+colors[t]+'"></label>':'')+'<button id="cancel-tool" class="outline">Cancel</button></section>';
    if($('#preset'))$('#preset').oninput=x=>colors[t]=x.target.value;
    on('#cancel-tool',()=>selectTool('select'));return
  }
  const isText=e.kind==='text',img=e.kind==='image';
  el.innerHTML='<section>'+(isText?
    (e.confidence<75?'<p class="warn">Uncertain match. Check this line.</p>':'')+
    '<textarea id="words" aria-label="Edit text" rows="3" placeholder="Enter text"></textarea>'+
    '<div class="row font-row"><button id="face" class="outline" title="Choose font"><span>'+esc(fontLabel(e))+'</span>'+ic('chevron-down')+'</button>'+
    '<input type="number" id="size" min="2" max="300" title="Text size" step="0.5" value="'+Number(e.fs.toFixed(1))+'"></div><p id="font-note" class="small"></p>'+
    '<div class="row"><button id="bold" title="Bold" class="'+(e.bold?'active':'outline')+'">'+ic('bold')+'</button><button id="italic" title="Italic" class="'+(e.italic?'active':'outline')+'">'+ic('italic')+'</button><button id="grow" class="outline" title="Expand to fit text">'+ic('expand')+' Fit text</button></div>':'')+
    (img?'<button id="swap" class="outline">'+ic('replace')+' Replace picture</button>':'<div class="row"><label>Color<input id="ink" type="color" value="'+e.color+'"></label></div>')+
    (e.cover?'<label>Background <input id="bg" type="color" value="'+e.bg+'"></label>':'')+
    (e.kind==='draw'?'<label>Thickness <input type="range" min=".5" max="12" step=".5" id="stroke" value="'+e.size+'"></label>':'')+
    '<p>'+(isText?'Click the font name to browse styles. Widen the box for longer edits.':'Drag the selection to move it.')+'</p><button id="apply" class="primary">'+ic('check')+' Done</button></section><section>'+
    (e.cover?'<button id="erase-src" class="outline danger">'+ic('eraser')+' Remove original content</button>':'')+
    '<button id="delete" class="outline">'+ic('trash-2')+(e.cover?' Restore original':' Delete object')+'</button></section>';
  const bind=(id,prop,change=v=>v)=>{
    const x=$(id);if(!x)return;
    x.onfocus=()=>{x.dataset.modified=''};
    x.oninput=()=>{if(!x.dataset.modified){recordObject();x.dataset.modified='1'}e[prop]=change(x.value);if(isText){e.h=e.fs*1.21*e.text.split('\n').length;fitWords(e);refreshFontStatus(e)}paint()}
  };
  if(isText){
    $('#words').value=e.text;on('#face',()=>browseFonts(e));refreshFontStatus(e);
    bind('#words','text');bind('#size','fs',v=>limits(+v,2,300));
    for(const k of ['italic','bold'])on('#'+k,async()=>{
      const changed={...e,[k]:!e[k],scaleX:1};
      if(k==='bold')changed.weight=changed.bold?700:400;
      const v=chosenVariant(changed);
      if(v)await loadVariant(v).catch(()=>{});
      if(active()!==e)return;
      recordObject();e[k]=changed[k];e.weight=fontWeight(changed);e.scaleX=1;
      fitWords(e);paint();inspect()
    });
    on('#grow',()=>{recordObject();ctxMeasure.font=cssFont(e);e.w=Math.max(2,Math.min(p.w-e.x,Math.max(...e.text.split('\n').slice(0,5000).map(x=>runWidth(e,x)*(e.scaleX||1)))+2));paint()})
  }
  if(img)on('#swap',()=>{S.swap=e.id;$('#insert').click()});
  bind('#ink','color');bind('#bg','bg');bind('#stroke','size',Number);
  on('#apply',()=>{hideSides();selectTool('select')});on('#delete',removeSelection);
  if(e.cover)on('#erase-src',()=>{recordObject();Object.assign(e,e.cover,{kind:'cover',color:e.bg});delete e.cover;paint();inspect()})
}
function point(e){
  const r=$('#paper').getBoundingClientRect(),p=current();
  const a=(e.clientX-r.left)/r.width,b=(e.clientY-r.top)/r.height;
  const [u,v]=p.turn===90?[b,1-a]:p.turn===180?[1-a,1-b]:p.turn===270?[1-b,a]:[a,b];
  return {x:limits(u*p.w,0,p.w),y:limits(v*p.h,0,p.h)}
}
function rectangle(a,b){return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}}
function shape(g,b){
  if(g.tool==='draw'){
    const path=g.path.map(pt=>({x:pt.x,y:pt.y})),xs=path.map(q=>q.x),ys=path.map(q=>q.y);
    const x=Math.min(...xs)-1,y=Math.min(...ys)-1;
    return {kind:'draw',color:colors.draw,x,y,w:Math.max(...xs)-x+1,h:Math.max(...ys)-y+1,size:2.2,path:path.map(q=>({x:q.x-x,y:q.y-y}))}
  }
  return {kind:g.tool==='lift'?'highlight':g.tool,color:colors[g.tool]||'#5693ff',...rectangle(g.from,b)}
}
const paper=$('#paper');
paper.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||S.loading)return;
  matchRequest++;
  if($('#toast').textContent==='Matching font…')$('#toast').hidden=true;
  const from=point(e),obj=e.target.closest('[data-obj]'),line=e.target.closest('[data-line]');
  let g=gesture={from,tool:S.tool,hit:line?.dataset.line,path:[from],moved:false};
  if(obj&&S.tool==='select'){
    if(S.draft&&S.draft.id!==obj.dataset.obj)S.draft=null;
    const item=S.draft||current().edits.find(t=>t.id===obj.dataset.obj);if(!item)return;
    Object.assign(g,{item,orig:structuredClone(item),resize:e.target.classList.contains('handle')});S.selected=item.id;
    paint();inspect()
  }
  paper.setPointerCapture(e.pointerId)
};
paper.onpointermove=e=>{
  if(!gesture||!e.isPrimary)return;
  const g=gesture,pt=point(e),dx=pt.x-g.from.x,dy=pt.y-g.from.y,p=current();
  if(!g.moved&&Math.hypot(dx,dy)*S.scale<3)return;
  if(!g.moved&&g.item)recordObject();g.moved=true;
  if(g.item){
    const o=g.orig,it=g.item;
    if(g.resize){
      it.resized=true;it.w=limits(o.w+dx,3,p.w-o.x);if(it.kind!=='text')it.h=limits(o.h+dy,3,p.h-o.y)
    }else{it.resized=true;it.x=limits(o.x+dx,0,p.w-o.w);it.y=limits(o.y+dy,0,p.h-o.h)}
    paint()
  }else if(!['select','text'].includes(g.tool)){g.path.push(pt);paint(shape(g,pt))}
};
paper.onpointercancel=()=>{gesture=null;paint()};
paper.onpointerup=e=>{
  if(!gesture||!e.isPrimary)return;
  const g=gesture,p=current(),pt=point(e);gesture=null;
  if(g.item){if(!g.moved&&compact())$('#side').classList.add('show');paint();return}
  if(g.tool==='select'){if(!g.moved&&g.hit)editLine(S.lines.find(x=>x.id===g.hit));else selectTool('select');return}
  if(g.tool==='text'){
    const fs=Math.max(9,Math.min(22,p.w*.027));
    newEdit({kind:'text',x:Math.min(pt.x,p.w*.85),y:Math.min(p.h-1.21*fs,Math.max(0,pt.y-.75*fs)),w:Math.min(p.w*.46,p.w-Math.min(pt.x,p.w*.85)),h:1.21*fs,text:'New text',fs,font:'sans',color:colors.text});
    $('#words').focus();$('#words').select();return
  }
  g.path.push(pt);let item=shape(g,pt);
  if(item.w<1||item.h<1||!g.moved){paint();return}
  if(g.tool==='lift'){
    const base=$('#base'),sx=base.width/p.w,sy=base.height/p.h;
    const {x,y,w,h}=item,c=board(w*sx,h*sy);
    c.getContext('2d').drawImage(base,x*sx,y*sy,w*sx,h*sy,0,0,c.width,c.height);
    const key=unique();pictures.set(key,c);item={kind:'image',x,y,w,h,key,bg:'#ffffff',cover:{x,y,w,h}}
  }
  newEdit(item,g.tool==='lift')
};
on('#add-image',()=>{S.swap=null;$('#insert').click()});
wirePicker('#insert',async files=>{
  const bmp=await createImageBitmap(files[0]),key=unique();pictures.set(key,bmp);
  const p=current(),e=active();
  if(e&&S.swap===e.id){recordObject();e.key=key;paint();inspect();return}
  let r=Math.min(.4*p.w/bmp.width,.4*p.h/bmp.height),w=bmp.width*r,h=bmp.height*r;
  newEdit({kind:'image',key,x:(p.w-w)/2,y:(p.h-h)/2,w,h},false);toast('Drag the picture to move it. Drag the blue handle to resize.')
});
