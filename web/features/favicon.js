const source='https://raw.githubusercontent.com/akira3175/Aiko-App-Translator/main/web/assets/favicon-48.png';
const key='aiko-favicon-v1';
const icon=document.querySelector('link[rel="icon"]');
const hour=3600000;
let pending=false,lastCheck=0;

async function updateIcon(){
  if(pending||!navigator.onLine)return;
  pending=true;
  lastCheck=Date.now();
  try{
    const response=await fetch(source,{
      cache:'no-cache',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',signal:AbortSignal.timeout(8000)
    });
    if(!response.ok||response.headers.get('Content-Type')?.split(';')[0]!=='image/png')return;
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length<24||bytes.length>262144)return;
    const header=new DataView(bytes.buffer);
    if(header.getUint32(0)!==0x89504e47||header.getUint32(4)!==0x0d0a1a0a)return;
    if(header.getUint32(16)>1024||header.getUint32(20)>1024)return;
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=48;
    canvas.getContext('2d').drawImage(bitmap,0,0,48,48);
    bitmap.close();
    const png=canvas.toDataURL();
    if(icon.href!==png)icon.href=png;
    localStorage.setItem(key,png);
  }catch{
    // Keep the last working icon if GitHub, decoding or storage is unavailable.
  }finally{pending=false;}
}

if(icon){
  try{
    const saved=localStorage.getItem(key);
    if(saved?.startsWith('data:image/png;base64,'))icon.href=saved;
  }catch{/* Storage is optional. */}
  updateIcon();
  window.addEventListener('online',updateIcon);
  setInterval(()=>{if(!document.hidden)updateIcon();},hour);
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&Date.now()-lastCheck>=hour)updateIcon();
  });
}
