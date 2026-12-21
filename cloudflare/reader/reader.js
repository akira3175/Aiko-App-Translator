import {setupEditor} from '/editor.js';
import {createMedia,notify} from '/media.js';
import {lineChanges} from '/diff.js';
const $=id=>document.getElementById(id);
const status=text=>$('status').textContent=text;
const invitation=location.hash.slice(1).split('.');
history.replaceState(null,'','/');
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>status('Chưa tải được chế độ ngoại tuyến.'));
const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('aiko-reader',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('data');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
function store(method,...args){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('data',method==='get'||method==='getAllKeys'?'readonly':'readwrite');
    const req=tx.objectStore('data')[method](...args);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(new Error('Không lưu được trên thiết bị. Hãy kiểm tra dung lượng.'));
  });
}
const get=k=>store('get',k),put=(k,v)=>store('put',v,k);
let accounts=await get('accounts')||{},book=await get('last'),chapters=[],current=null,busy=false,collision=null;
let personal=await get('personal'),cardsVisible=false;
const access=id=>accounts[id]?.personal&&personal?personal.token:accounts[id]?.token;
const key=name=>book+':'+name;
const show=id=>{for(const s of ['connect','library','reading','bookshelf'])$(s).hidden=s!==id;};
async function api(action,data={},id=book){
  const res=await fetch('/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+((id==='library'?personal?.token:access(id))||'')},
    body:JSON.stringify({book:id,action,...data}),signal:AbortSignal.timeout(20000)});
  const value=await res.json();
  if(res.status===403&&value.revoked&&action!=='join'){
    if(id==='library'){
      personal=null;await store('delete','personal');
      for(const [key,item] of Object.entries(accounts)){
        if(item.token)delete item.personal;else delete accounts[key];
      }
    }else delete accounts[id];
    await put('accounts',accounts);
  }
  if(!res.ok)throw Object.assign(new Error(value.error),{code:res.status});
  return value;
}
function run(fn){
  return async e=>{
    e?.preventDefault();
    if(busy)return status('Đang đồng bộ. Vui lòng chờ.');
    busy=true;
    try{await fn(e);}catch(err){
      if(err.code===403&&!cardsVisible&&!accounts[book]&&$('connect').hidden)await showCards(false);
      status(err.message||'Không thể đồng bộ.');
    }
    finally{busy=false;}
  };
}
let editing=false,positionTimer,lastScroll=0;
const media=createMedia({api,get,put,context:()=>({book,current,chapters,token:access(book)})});
const editor=setupEditor({media,context:()=>({book,current}),get,put,remove:k=>store('delete',k),notify});
function remember(){
  if(!current||$('raw').ariaPressed==='true')return;
  const range=document.documentElement.scrollHeight-innerHeight;
  localStorage.setItem('position:'+book,JSON.stringify({name:current.name,ratio:range>0?scrollY/range:0}));
}
const position=()=>JSON.parse(localStorage.getItem('position:'+book)||'null');
function renderList(){
  const saved=position(),resume=chapters.find(x=>x.name===saved?.name);
  $('resume').hidden=!resume;
  if(resume){
    $('resume').textContent='Đọc tiếp · '+resume.title;
    $('resume').onclick=run(()=>read(resume.name));
  }
  const term=$('search').value.trim().toLowerCase();
  $('chapters').replaceChildren();
  for(const item of chapters){
    if(!(item.title+' '+item.name).toLowerCase().includes(term))continue;
    const btn=document.createElement('button');
    const label=document.createElement('small');
    label.textContent=item.name.replace(/\.md$/,'');
    btn.append(label,item.title||item.name);
    btn.onclick=run(()=>read(item.name));
    $('chapters').append(btn);
  }
}
function library(){
  remember();media.cleanup();
  current=null;editing=false;document.body.classList.remove('quiet','editing');show('library');
  cardsVisible=false;$('home').textContent='Thư viện';$('catalogTitle').textContent=accounts[book].title;
  renderList();scrollTo(0,0);
}
function render(){
  $('home').textContent='Mục lục';show('reading');
  const raw=$('raw').ariaPressed==='true',text=raw?current.raw:current.text;
  $('bookTitle').textContent=accounts[book].title;
  $('raw').textContent=raw?'Bản dịch':'Bản gốc';
  $('mode').disabled=raw;
  $('mode').ariaPressed=String(editing);
  $('mode').textContent=editing?'Xong':'Biên tập';
  $('editBar').hidden=!editing;
  document.body.classList.toggle('editing',editing);
  const {node}=media.markup(text);
  $('prose').replaceChildren(...node.children);
  if(!text)$('prose').textContent='Chưa có bản gốc.';
  for(const el of $('prose').children){
    if(raw)continue;
    if(!editing){
      const begin=()=>{if(!busy&&!$('sheet').open)edit(Number(el.dataset.start),Number(el.dataset.end));};
      let hold,pressed=false,lastTap=0,x,y;
      el.ondblclick=e=>{if(e.target.tagName!=='IMG')begin();};
      el.onpointerdown=e=>{
        if(e.target.tagName==='IMG')return;
        pressed=false;x=e.clientX;y=e.clientY;
        hold=setTimeout(()=>{
          if(!el.isConnected||busy)return;
          pressed=true;
          $('excerpt').textContent=el.innerText;
          $('passageSource').hidden=true;$('passageSource').textContent=current.raw||'Chưa có bản gốc.';
          $('passage').showModal();
        },550);
      };
      el.onpointermove=e=>{if(Math.abs(e.clientX-x)+Math.abs(e.clientY-y)>12)clearTimeout(hold);};
      el.onpointercancel=el.onpointerleave=()=>clearTimeout(hold);
      el.onpointerup=e=>{
        clearTimeout(hold);
        if(pressed||e.target.tagName==='IMG'||e.pointerType==='mouse')return;
        const now=Date.now();
        if(now-lastTap<350)begin();
        lastTap=now;
      };
      el.oncontextmenu=e=>{if(pressed)e.preventDefault();};
      continue;
    }
    el.tabIndex=0;el.setAttribute('role','button');
    el.onclick=()=>edit(Number(el.dataset.start),Number(el.dataset.end));
    el.onkeydown=e=>{if(e.key==='Enter')el.click();};
  }
  const i=chapters.findIndex(c=>c.name===current.name);
  $('chapter').replaceChildren(...chapters.map(c=>new Option(c.title||c.name,c.name,false,c.name===current.name)));
  $('prev').disabled=i<=0;$('next').disabled=i<0||i===chapters.length-1;
  $('prev').onclick=run(()=>read(chapters[i-1].name));$('next').onclick=run(()=>read(chapters[i+1].name));
}
$('chapter').onchange=run(()=>read($('chapter').value));
$('mode').onclick=()=>{editing=!editing;render();};
window.addEventListener('scroll',()=>{
  if(!current)return;
  const y=scrollY,range=document.documentElement.scrollHeight-innerHeight;
  $('progress').value=range>0?y/range:0;
  if(Math.abs(y-lastScroll)>6||y<4){
    document.body.classList.toggle('quiet',!editing&&y>100&&y>lastScroll&&y<range-50);
    lastScroll=y;
  }
  clearTimeout(positionTimer);positionTimer=setTimeout(remember,250);
},{passive:true});
window.addEventListener('pagehide',remember);
$('prose').addEventListener('click',e=>{
  if(!editing&&e.target.tagName!=='IMG'&&!getSelection()?.toString())document.body.classList.toggle('quiet');
});
async function read(name){
  const same=current?.name===name;
  const savedPosition=position();
  if(!same&&current)remember();

  const saved=await get(key(name));
  let row=saved;
  if(!saved?.pending&&navigator.onLine){
    try{
      const fresh=await api('get',{name});
      row={name,...fresh};await put(key(name),row);status('Đã tải về máy');
    }catch(err){if(err.code===403||!saved)throw err;status('Đang đọc bản đã lưu trên máy.');}
  }
  if(!row)throw Error('Cần mở chương này khi có mạng trước.');
  if(!same)media.cleanup();
  current=row;localStorage.setItem('recent:'+book,String(Date.now()));
  $('recoverDraft').hidden=true;await editor.check();
  editing=false;document.body.classList.remove('quiet');
  $('raw').ariaPressed='false';render();
  if(!same){
    const ratio=savedPosition?.name===name?savedPosition.ratio:0;
    scrollTo(0,Math.max(0,document.documentElement.scrollHeight-innerHeight)*ratio);
    document.body.classList.remove('quiet');
  }
  remember();
  if(row.pending)status('Đã lưu trên máy · Đang chờ đồng bộ');
  else if(!navigator.onLine)status('Ngoại tuyến · Đang đọc bản đã tải');
}
function edit(start,end){
  if(busy)return status('Vui lòng chờ đồng bộ xong.');
  editor.begin(start,end);
}
$('copyExcerpt').onclick=()=>media.copy($('excerpt').textContent);
$('seeOriginal').onclick=()=>{$('passageSource').hidden=!$('passageSource').hidden;};
function merge(base,mine,theirs){
  const edits=[];
  for(const value of [mine,theirs]){
    for(const h of lineChanges(base,value)){
      const a=h.oldFrom,b=h.oldTo,s=value.slice(h.newFrom,h.newTo);
      if(edits.some(x=>x.a===a&&x.b===b&&x.s===s))continue;
      if(edits.some(x=>x.a===a||x.a<b&&a<x.b))return null;
      edits.push({a,b,s});
    }
  }
  for(const {a,b,s} of edits.sort((x,y)=>y.a-x.a))base=base.slice(0,a)+s+base.slice(b);
  return base;
}
async function commit(row,id=book){
  const response=await api('save',{name:row.name,text:row.text,base:row.rev},id);
  const fresh={name:row.name,rev:response.rev,raw:row.raw,text:row.text};
  await put(id+':'+row.name,fresh);
  if(book===id&&current?.name===row.name){current=fresh;render();}
}
async function push(row){
  try{await commit(row);}
  catch(err){
    if(err.code!==409)throw err;
    const remote=await api('get',{name:row.name});
    const merged=merge(row.base,row.text,remote.text);
    if(merged!==null){
      await commit({...row,...remote,text:merged});return true;
    }
    collision={row,remote};
    $('remote').textContent=remote.text;$('mine').value=row.text;
    $('conflict').showModal();status('Xung đột · '+row.name);return false;
  }
  return true;
}
async function synchronize(){
  if($('sheet').open||$('conflict').open)return;
  if(cardsVisible)return showCards(true);
  if(!accounts[book])return;
  if(!navigator.onLine){status('Ngoại tuyến · Thay đổi đã lưu trên máy');return;}
  status('Đang đồng bộ…');
  try{
    for(const k of await store('getAllKeys')){
      if(!k.startsWith(book+':'))continue;
      const row=await get(k);
      if(row.pending&&!await push(row))return;
    }
    await media.catalogue(true);
    const items=[];let after='';
    while(true){
      const page=await api('list',{after});items.push(...page.items);
      if(page.items.length<500)break;
      after=items.at(-1).name;
    }
    const order=new Intl.Collator('vi',{numeric:true});
    chapters=items.sort((a,b)=>order.compare(a.name,b.name));
    await put('list:'+book,chapters);
    if(current&&chapters.some(c=>c.name===current.name&&c.rev!==current.rev))await read(current.name);
    if(!current)renderList();else render();
    status('Đã đồng bộ · '+items.length+' chương');
  }catch(err){
    if(err.code===403){await showCards(false);}
    status(err.code?err.message:'Chưa đồng bộ được · Bản đã lưu trên máy vẫn còn.');
  }
}
$('edit').onsubmit=run(async()=>{
  const {start,end}=editor.range();
  const text=current.text.slice(0,start)+$('draft').value+current.text.slice(end);
  if(!text.trim())return alert('Không thể xóa toàn bộ chương.');
  const row={...current,text,base:current.base??current.text,pending:true};
  try{await put(key(row.name),row);}catch(e){alert(e.message);return;}
  await editor.clear();current=row;$('sheet').close();render();status('Đã lưu trên máy');
  await synchronize();
});

$('later').onclick=()=>$('conflict').close();
function resolve(mine){
  return run(async()=>{
    const {row,remote}=collision;
    const next={...remote,name:row.name};
    if(mine){
      if(!$('mine').value.trim())return alert('Bản dịch trống.');
      Object.assign(next,{text:$('mine').value,base:remote.text,pending:true});
    }else if(!confirm('Bỏ thay đổi trên điện thoại của chương này?'))return;
    await put(key(row.name),next);
    if(current?.name===row.name){current=next;render();}
    $('conflict').close();await synchronize();
  });
}
$('useMine').onclick=resolve(true);$('useCloud').onclick=resolve(false);
$('sync').onclick=run(synchronize);
$('home').onclick=run(async()=>{if(current)library();else if(!invitation[1]||Object.keys(accounts).length)await showCards(true);});
$('font').onclick=()=>$('typography').showModal();
const prefs=JSON.parse(localStorage.getItem('aiko:reading')||'{}');
const fonts={sans:'system-ui,sans-serif',serif:'"Times New Roman","Noto Serif",serif' ,mono:'monospace'};
function typography(){
  const {theme,family,size,height}=prefs;
  document.documentElement.dataset.theme=theme;
  document.querySelector('meta[name=theme-color]').content=getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  $('prose').style.fontFamily=fonts[family];
  $('prose').style.fontSize=size+'px';$('prose').style.lineHeight=height;
  $('sizeLabel').textContent=size+' px';$('heightLabel').textContent=height;
}
for(const [id,value] of Object.entries({theme:'dark',family:'sans',size:19,height:1.8})){
  prefs[id]??=value;$(id).value=prefs[id];
  $(id).oninput=()=>{prefs[id]=$(id).value;localStorage.setItem('aiko:reading',JSON.stringify(prefs));typography();};
}
typography();
$('full').onclick=()=>edit(0,current.text.length);
$('raw').onclick=()=>{editing=false;$('raw').ariaPressed=String($('raw').ariaPressed!=='true');render();};
$('search').oninput=renderList;
async function select(id){
  if(!accounts[id])return;
  cardsVisible=false;book=id;$('search').value='';await put('last',book);await media.catalogue(false);
  chapters=await get('list:'+book)||[];library();await synchronize();
}
$('allBooks').onclick=run(()=>showCards(true));
$('forget').onclick=run(async()=>{
  if(!confirm('Xóa bản tải về và cả những sửa đổi chưa đồng bộ của truyện này trên thiết bị?'))return;
  for(const k of await store('getAllKeys'))if(k.startsWith(book+':')||k==='list:'+book||k==='cover:'+book||k.startsWith('draft:'+book+':')||k==='media:'+book||k.startsWith('blob:'+book+':'))await store('delete',k);
  localStorage.removeItem('position:'+book);
  if(personal&&accounts[book].personal){
    personal.hidden=[...new Set([...(personal.hidden||[]),book])];await put('personal',personal);
  }
  delete accounts[book];await put('accounts',accounts);location.reload();
});
$('join').onsubmit=run(async()=>{
  const [id,code,title]=invitation;
  const {token}=await api('join',{book:id,code,label:$('label').value});
  if(id==='library'){
    personal={token};await put('personal',personal);await showCards(true);return;
  }
  accounts[id]={...accounts[id],personal:false,token,title:decodeURIComponent(title||'Truyện của tôi')};
  await put('accounts',accounts);await select(id);
});
let cardGeneration=0;
async function updateBooks(){
  if(!personal||!navigator.onLine)return;
  const items=[];let after='';
  while(true){
    const page=await api('library',{after},'library');
    items.push(...page.items);
    if(page.items.length<250)break;
    after=items.at(-1).book;
  }
  const active=new Set(items.map(i=>i.book));
  for(const [id,item] of Object.entries(accounts)){
    if(item.personal&&!active.has(id)){
      if(item.token)delete item.personal;else delete accounts[id];
    }
  }
  for(const item of items){
    if(personal.hidden?.includes(item.book))continue;
    accounts[item.book]={...accounts[item.book],title:item.title,personal:true,total:item.total};
  }
  await put('accounts',accounts);
}
async function showCards(refresh){
  remember();current=null;cardsVisible=true;media.cleanup();
  document.body.classList.remove('quiet','editing');
  $('home').textContent='Thư viện';show('bookshelf');scrollTo(0,0);
  let message=navigator.onLine?'Thư viện trên thiết bị':'Ngoại tuyến · Bản đã lưu';
  if(refresh&&personal&&navigator.onLine){
    status('Đang cập nhật thư viện…');
    try{await updateBooks();message='Đã cập nhật thư viện';}
    catch(e){message=e.code===403?'Quyền thư viện đã bị thu hồi. Bản đã tải vẫn còn trên máy.':'Chưa tải được danh sách mới.';}
  }
  if(refresh&&navigator.onLine){
    for(const [id,item] of Object.entries(accounts)){
      if(item.personal)continue;
      try{await api('checkAccess',{},id);}
      catch(e){
        if(e.code===403)message=e.message+' Hãy quét QR mới.';
        else break;
      }
    }
    let pending=0,sent=0;
    for(const k of await store('getAllKeys')){
      const id=k.split(':')[0];
      if(!Object.hasOwn(accounts,id))continue;
      const row=await get(k);
      if(!row?.pending)continue;
      try{await commit(row,id);sent++;}
      catch{pending++;}
    }
    if(sent)message+=' · Đã gửi '+sent+' chương';
    if(pending)message+=' · Mở truyện có thay đổi chờ gửi để đối chiếu.';
  }
  $('unlink').hidden=!personal;
  status(message);
  await renderCards();
}
async function renderCards(){
  const ticket=++cardGeneration;
  const query=$('bookSearch').value.toLocaleLowerCase('vi').trim(),fragment=document.createDocumentFragment();
  const recent=id=>Number(localStorage.getItem('recent:'+id)||0);
  const keys=await store('getAllKeys');
  const ids=Object.keys(accounts).sort((a,b)=>recent(b)-recent(a)||accounts[a].title.localeCompare(accounts[b].title,'vi'));
  for(const id of ids){
    const item=accounts[id];
    if(!item.title.toLocaleLowerCase('vi').includes(query))continue;
    const saved=JSON.parse(localStorage.getItem('position:'+id)||'null');
    const list=await get('list:'+id)||[];
    const continuation=list.find(c=>c.name===saved?.name);
    const card=document.createElement('article');
    const cover=document.createElement('div');
    cover.className='cover';
    cover.textContent=item.title.slice(0,1).toUpperCase();
    media.cover(cover,id,access(id));
    const info=document.createElement('div'),title=document.createElement('button');
    title.className='card-title';title.textContent=item.title;
    title.onclick=run(()=>select(id));
    const summary=document.createElement('small');
    const hasDraft=keys.some(k=>k.startsWith('draft:'+id+':'));
    let pending=0;
    for(const k of keys.filter(k=>k.startsWith(id+':')))if((await get(k))?.pending)pending++;
    summary.textContent=(item.total??list.length)+' chương · '+(pending?pending+' chờ gửi':hasDraft?'Có nháp':!navigator.onLine?'Ngoại tuyến':list.length?'Đã tải mục lục':'Chưa tải');
    const open=document.createElement('button');
    open.className='continue';open.textContent=continuation?'Đọc tiếp · '+continuation.title:'Mở mục lục';
    open.onclick=run(async()=>{await select(id);if(continuation&&!cardsVisible&&!$('conflict').open)await read(continuation.name);});
    info.append(title,summary,open);card.append(cover,info);fragment.append(card);
  }
  if(ticket!==cardGeneration||!cardsVisible)return;
  $('bookCards').replaceChildren(fragment.childElementCount?fragment:'Chưa có truyện phù hợp.');
}
$('bookSearch').oninput=renderCards;
$('unlink').onclick=run(async()=>{
  if(!confirm('Gỡ quyền toàn thư viện khỏi trình duyệt này? Dữ liệu đã tải vẫn còn. Để thu hồi khóa kết nối, mở Thiết bị cá nhân trên PC.'))return;
  await store('delete','personal');personal=null;
  for(const [id,item] of Object.entries(accounts)){
    if(!item.token)delete accounts[id];else delete item.personal;
  }
  await put('accounts',accounts);location.reload();
});

async function verifyAccess(){
  if(!navigator.onLine||busy||document.hidden||!$('connect').hidden)return;
  if(cardsVisible){
    if(personal)await showCards(true);
    return;
  }
  if(!accounts[book])return;
  const id=book;
  try{await api('checkAccess',{},id);}
  catch(e){
    if(e.code!==403||book!==id)return;
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    await showCards(false);status(e.message+' Hãy quét QR mới.');
  }
}
window.addEventListener('online',async()=>{
  if($('sheet').open||$('conflict').open)await verifyAccess();
  else if(!busy)run(synchronize)();
});
document.addEventListener('visibilitychange',verifyAccess);
setInterval(()=>{if(!cardsVisible)verifyAccess();},60000);
if(invitation[1]||(!personal&&!Object.keys(accounts).length)){
  const ua=navigator.userAgent;
  const platform=/Android/.test(ua)?'Android':/iPhone|iPad/.exec(ua)?.[0]||(/Windows/.test(ua)?'Windows':'');
  const browser=/Edg/.test(ua)?'Edge':/Firefox|FxiOS/.test(ua)?'Firefox':/Chrome|CriOS/.test(ua)?'Chrome':/Safari/.test(ua)?'Safari':'';
  $('label').value=[browser,platform].filter(Boolean).join(' · ')||'Điện thoại';
  show('connect');$('join').hidden=!invitation[1];
  if(invitation[0]==='library'){
    $('connect').querySelector('p').textContent='Mã cá nhân cấp quyền sửa toàn bộ truyện đã bật đồng bộ, kể cả truyện bật sau này.';
    $('join').querySelector('button').textContent='Kết nối thư viện cá nhân';
  }
}else if(personal||Object.keys(accounts).length>1)await run(()=>showCards(true))();
else await run(()=>select(accounts[book]?book:Object.keys(accounts)[0]))();
