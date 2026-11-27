// macOS Office conversion can synthesize an unreadable bold Han glyph from
// Arial Unicode / missing Windows faces. Use the verified native CJK bold
// family only for newly generated assistant content. Native edits bypass it.
export function officeBoldTypeface(font,text,bold,assistant=false,platform=process.platform){
 return assistant&&platform==='darwin'&&bold&&/\p{Script=Han}/u.test(String(text??''))?'Hiragino Sans GB':font;
}
export function officeWorkbookFont(font,text,assistant=false,platform=process.platform){
 const name=officeBoldTypeface(font.name,text,font.bold,assistant,platform);
 return name===font.name?font:{...font,name,charset:134};
}
