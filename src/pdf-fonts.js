// Local PDF.js worker extension. Pass font attributes and in-document
// character mappings with the text styles already returned to the editor.
const smitCachedFaces=new WeakMap();
function smitTypeface(font){
  if(smitCachedFaces.has(font))return smitCachedFaces.get(font);
  const out={name:String(font.name||'').slice(0,160),embedded:!font.missingFile&&!font.isType3Font,type3:!!font.isType3Font,
    bold:!!font.bold,italic:!!font.italic,black:!!font.black,system:font.systemFontInfo?.css||'',map:[]};
  if(out.embedded&&font.toFontChar&&font.toUnicode){
    let n=0;
    try{
      for(const key in font.toFontChar){
        if(++n>8192)break;
        if(!Object.hasOwn(font.toFontChar,key))continue;
        const u=font.toUnicode.get(+key),v=font.toFontChar[key];
        if(typeof u!=='string'||u.length!==1||!Number.isInteger(v)||v<1||v>1114111||font.seacMap?.[key])continue;
        out.map.push([u,String.fromCodePoint(v)])
      }
    }catch{}
  }
  smitCachedFaces.set(font,out);
  return out
}
