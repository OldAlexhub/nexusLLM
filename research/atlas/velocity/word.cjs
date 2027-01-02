const os=require('os'),fs=require('fs');
if(os.hostname().toUpperCase()!=='SERVER-OAH')throw Error('host');
const lib=require('@oai/artifact-tool');
(async()=>{
 const doc=await lib.DocumentFile.importDocx(fs.readFileSync(process.argv[2]||'VELOCITY.docx'));
 const pages=lib.layoutDocumentPages(doc,new OffscreenCanvas(1,1).getContext('2d'));
 const images=await lib.preloadDocumentImageBitmaps(doc,pages);
 console.log('Pages',pages.length,'images',images.size);
 for(const [i,page] of pages.entries()){
 const canvas=new OffscreenCanvas(Math.ceil(page.widthPx),Math.ceil(page.heightPx));
 lib.drawDocumentToCtx(doc,canvas.getContext('2d'),{imageBitmaps:images,pageIndex:i});
 const blob=await canvas.convertToBlob({type:'image/png'});
 fs.writeFileSync('../../../../velocity-word-'+i+'.png',Buffer.from(await blob.arrayBuffer()));
 }
 fs.writeFileSync('../../../../velocity-word-count.txt',String(pages.length));
})().catch(e=>{console.error(e.message);process.exitCode=1})
