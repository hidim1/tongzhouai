import {KnowledgeStore,KNOWLEDGE_PARSER_VERSION} from './knowledge-store.mjs';

// Callers resolve the version from a source already seen in this run.
export function readKnowledgePage(dataDir,versionId,ordinal,offset=0) {
  if(!Number.isSafeInteger(ordinal)||ordinal<1||!Number.isSafeInteger(offset)||offset<0)throw Error('原文位置无效');
  const store=new KnowledgeStore({dataDir,readOnly:true});
  try{
    const doc=store.db.prepare('SELECT id,collection_id,title FROM documents WHERE current_version_id=?').get(versionId);
    if(!doc)throw Error('资料版本已更新');
    const {position}=store.db.prepare(
      'SELECT COUNT(*) AS position FROM document_versions v JOIN extractions e ON e.blob_sha256=v.blob_sha256 AND e.parser_version=? JOIN content_units u ON u.extraction_id=e.id WHERE v.id=? AND u.ordinal<?'
    ).get(KNOWLEDGE_PARSER_VERSION,versionId,ordinal);
    const page=store.units({collectionId:doc.collection_id,versionId,offset:position,limit:1})[0];
    if(!page||page.ordinal!==ordinal)throw Error('没有此页');
    const end=offset+3200, native=page.text||'',ocr=page.ocr?.text||'';
    if(offset>=Math.max(native.length,ocr.length,1))throw Error('已到页末');
    return {documentId:doc.id,versionId,title:doc.title,ordinal,label:page.label,kind:page.kind,nativeText:native.slice(offset,end),ocrText:ocr.slice(offset,end),ocrNeedsReview:!!page.ocr?.review_required,textHash:page.text_sha256,ocrHash:page.ocr?.text_sha256||null,nextOffset:Math.max(native.length,ocr.length)>end?end:null};
  }finally{store.close();}
}
