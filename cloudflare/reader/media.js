const $=id=>document.getElementById(id);
const imagePattern=/!\[([^\]\n]*)\]\(((?:\.\.\/)?image\/[\w.\-\p{L}\p{M}\p{N}]+|https?:\/\/[^\s)]+)\)|\[img(?:=[^\]]+)?\](https?:\/\/[^\s\[]+)\[\/img\]/giu;
const web=url=>/^https:\/\//i.test(url||'');
const code=item=>item.remote?'[img]'+item.url+'[/img]':'!['+(item.alt||'')+'](../image/'+item.name+')';
let noticeTimer;
export function notify(text){
  clearTimeout(noticeTimer);$('notice').textContent=text;$('notice').hidden=false;
  const host=[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;
  host.append($('notice'));noticeTimer=setTimeout(()=>$('notice').hidden=true,3000);
}
function format(node,text){
  const patterns=/\*\*(.+?)\*\*|~~(.+?)~~|\*([^*\n]+)\*|__([^_\n]+)__|_([^_\n]+)_|\x60([^\x60]+)\x60/g;
  let pos=0;
  for(const match of text.matchAll(patterns)){
    node.append(text.slice(pos,match.index));
    const tag=match[1]||match[4]?'strong':match[2]?'s':match[6]?'code':'em';
    const el=document.createElement(tag);
    el.textContent=match.slice(1).find(Boolean);node.append(el);
    pos=match.index+match[0].length;
  }
  node.append(text.slice(pos));
}
export function createMedia({api,get,put,context}){
  let entries=new Map(),inserting=false;
  const urls=new Map(),pending=new Map();
  const observer=new IntersectionObserver(changes=>{
    for(const entry of changes)if(entry.isIntersecting){
      observer.unobserve(entry.target);entry.target.loadImage();
    }
  },{rootMargin:'450px'});
  function cleanup(){
    observer.disconnect();
    for(const url of urls.values())URL.revokeObjectURL(url);
    urls.clear();
  }
  async function catalogue(online){
    const {book}=context();
    const key='media:'+book;
    let items=await get(key)||[];
    if(online){
      try{
        const data=await api('images');items=data.items;
        await put(key,items);
      }catch(err){if(err.code===403)throw err;}
    }
    if(book!==context().book)return;
    entries=new Map(items.map(item=>[item.name,{...item,remote:web(item.name)}]));
  }
  function fromMatch(match){
    const src=match[2]||match[3];
    if(/^https?:/i.test(src))return {name:src,url:src,remote:true,alt:match[1]};
    const name=src.split('/').at(-1);
    return {name,...entries.get(name),alt:match[1]};
  }
  async function privateURL(item,session=context(),reload=false){
    const {book,token}=session,key='blob:'+book+':'+item.hash;
    if(!reload&&urls.has(key))return urls.get(key);
    if(!pending.has(key))pending.set(key,(async()=>{
      let blob=reload?null:await get(key);
      if(!blob){
        const res=await fetch('/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
          body:JSON.stringify({book,action:'image',name:item.name,hash:item.hash}),signal:AbortSignal.timeout(30000)});
        if(!res.ok||!res.headers.get('content-type')?.startsWith('image/'))throw Error();
        blob=await res.blob();
        await put(key,blob).catch(()=>notify('Không đủ bộ nhớ để giữ ảnh ngoại tuyến.'));
      }
      if(!session.cover&&context().book!==book)throw Error();
      if(urls.has(key))URL.revokeObjectURL(urls.get(key));
      const url=URL.createObjectURL(blob);urls.set(key,url);return url;
    })().finally(()=>pending.delete(key)));
    return pending.get(key);
  }
  let refresh;
  function picture(item){
    const img=document.createElement('img');
    const book=context().book,alt=item.alt||(!item.remote?item.name:'Ảnh minh họa');
    img.alt=alt;
    img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
    img.tabIndex=0;img.setAttribute('role','button');
    let retried=false,loading=false;
    const failure=()=>{
      loading=false;
      if(!retried&&navigator.onLine&&img.isConnected&&context().book===book){
        img.loadImage(true);return;
      }
      img.classList.add('unavailable');img.alt='Chưa tải được · Nhấn để thử lại';
    };
    img.onload=()=>{loading=false;img.classList.remove('unavailable');img.alt=alt;};
    img.onerror=failure;
    img.loadImage=async(retry=false)=>{
      if(loading||book!==context().book)return;
      loading=true;retried=retry;
      try{
        if(retry&&navigator.onLine){
          if(web(item.url)&&window.caches){
            // A cross-origin error can be cached as an opaque response by the service worker.
            await caches.open('reader-public-images').then(cache=>cache.delete(item.url)).catch(()=>{});
          }
          if(!item.remote){
            if(refresh?.book!==book){
              const task=catalogue(true).finally(()=>{if(refresh?.task===task)refresh=null;});
              refresh={book,task};
            }
            await refresh.task;
            if(book!==context().book||!img.isConnected)return;
            item=entries.get(item.name)||item;
          }
          img.removeAttribute('src');
        }
        if(item.url&&!web(item.url))return failure();
        if(!item.url&&!item.hash)return failure();
        if(retry&&navigator.onLine&&item.url&&!item.remote){
          const fresh=new URL(item.url);
          fresh.searchParams.set('_aiko_retry',Date.now());
          img.src=fresh.href;
        }else img.src=item.url||await privateURL(item,context(),retry&&navigator.onLine);
      }catch{failure();}
    };
    img.onclick=e=>{
      e.stopPropagation();
      if(!img.naturalWidth){img.loadImage(true);return;}
      $('large').src=img.src;$('large').classList.remove('expanded');$('magnify').textContent='Phóng to';$('zoom').showModal();
    };
    img.onkeydown=e=>{if(e.key==='Enter')img.click();};
    observer.observe(img);
    return img;
  }
  function markup(text,copy=false,preview=false){
    if(!copy&&!preview)for(const img of $('prose').querySelectorAll('img'))observer.unobserve(img);
    const node=document.createElement('div'),plain=[];
    let privateCount=0;
    for(const line of text.matchAll(/[^\n]+/g)){
      if(!line[0].trim())continue;
      const title=line[0].match(/^(#{1,3})\s+/);
      const body=title?line[0].slice(title[0].length):line[0];
      const el=document.createElement(title?'h'+title[1].length:'p');
      let pos=0;
      for(const m of body.matchAll(imagePattern)){
        format(el,body.slice(pos,m.index));
        const item=fromMatch(m);
        if(preview)el.append('〔'+(item.alt||'Ảnh')+'〕');
        else if(!copy)el.append(picture(item));
        else if(web(item.url)){
          const img=document.createElement('img');
          img.setAttribute('src',item.url);img.alt=item.alt||'';
          el.append(img);
        }else{el.append(m[0]);privateCount++;}
        pos=m.index+m[0].length;
      }
      if(/^(?:\*\s*){3}$/.test(body))el.textContent='* * *';
      else format(el,body.slice(pos));
      if(copy){
        const clone=el.cloneNode(true);
        for(const img of clone.querySelectorAll('img'))img.replaceWith('[img]'+img.getAttribute('src')+'[/img]');
        plain.push(clone.textContent);
        el.style.margin='0';
      }else{
        el.dataset.start=line.index;el.dataset.end=line.index+line[0].length;
      }
      node.append(el);
    }
    return {node,plain:plain.join('\n'),privateCount};
  }
  async function copy(text,rich=false){
    try{
      if(!text.trim())return notify('Nội dung trống.');
      const formatted=rich?markup(text,true):null,plain=formatted?.plain||text;
      if(rich&&window.ClipboardItem&&navigator.clipboard?.write){
        const html=new Blob([formatted.node.outerHTML],{type:'text/html'});
        try{
          await navigator.clipboard.write([new ClipboardItem({'text/html':html,'text/plain':new Blob([plain],{type:'text/plain'})})]);
        }catch{
          await navigator.clipboard.writeText(plain);
          $('clipboard').close();notify('Đã chép dạng văn bản thuần.');return;
        }
      }else if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(plain);
      else{
        const area=document.createElement('textarea');area.value=plain;
        (document.querySelector('dialog[open]')||document.body).append(area);area.select();
        const ok=document.execCommand('copy');area.remove();if(!ok)throw Error();
      }
      $('clipboard').close();
      notify(formatted?.privateCount?'Đã chép · '+formatted.privateCount+' ảnh chưa công khai được giữ dạng mã.':'Đã sao chép');
    }catch{notify('Không thể sao chép. Hãy kiểm tra quyền bộ nhớ tạm.');}
  }
  function gallery(){
    const {current}=context(),filter=$('filter').value;
    const available=new Map(entries);
    for(const match of (current.text+'\n'+current.raw).matchAll(imagePattern)){
      const item=fromMatch(match);
      available.set(item.name,{...item,chapters:[...new Set([...(item.chapters||[]),current.name])]});
    }
    const grid=$('grid');
    for(const img of grid.querySelectorAll('img'))observer.unobserve(img);
    grid.replaceChildren();
    for(const item of available.values()){
      if(filter&&!item.chapters?.includes(filter))continue;
      const card=document.createElement('figure'),label=document.createElement('figcaption');
      label.textContent=item.remote?'Ảnh liên kết':item.name;
      const action=document.createElement('button');
      action.textContent=inserting?'Chèn ảnh':'Chép mã';
      action.onclick=()=>{
        if(!inserting)return copy(code(item));
        const area=$('draft'),a=area.selectionStart,b=area.selectionEnd;
        area.setRangeText((a?'\n\n':'')+code(item)+(b<area.value.length?'\n\n':''),a,b,'end');
        $('gallery').close();area.focus();area.dispatchEvent(new Event('input'));
      };
      card.append(picture(item),label,action);grid.append(card);
    }
    if(!grid.childElementCount)grid.textContent='Không có ảnh trong phạm vi này.';
  }
  function openGallery(insert){
    inserting=insert;
    const {current,chapters}=context();
    $('filter').replaceChildren(new Option('Toàn bộ kho ảnh',''),...chapters.map(c=>new Option(c.title||c.name,c.name)));
    $('filter').value=insert?'':current.name;
    gallery();$('gallery').showModal();
  }
  $('filter').onchange=gallery;
  $('shelf').onclick=()=>openGallery(false);
  $('insert').onclick=()=>openGallery(true);
  $('magnify').onclick=()=>{$('magnify').textContent=$('large').classList.toggle('expanded')?'Thu nhỏ':'Phóng to';};
  $('zoom').onclose=()=>$('large').removeAttribute('src');
  $('copy').onclick=()=>$('clipboard').showModal();
  $('rich').onclick=()=>copy(context().current.text,true);
  $('markdown').onclick=()=>copy(context().current.text);
  $('original').onclick=()=>copy(context().current.raw);
  $('copyLine').onclick=()=>copy($('draft').value);
  for(const btn of document.querySelectorAll('[data-close]'))btn.onclick=()=>btn.closest('dialog').close();
  function cover(container,book,token){
    const img=document.createElement('img');
    img.alt='';img.referrerPolicy='no-referrer';
    img.onerror=()=>img.remove();
    img.loadImage=async()=>{
      try{
        const key='cover:'+book;
        let item=await get(key);
        if(navigator.onLine){
          try{
            const result=await api('cover',{},book);
            item=result.cover;
            await put(key,item);
          }catch(err){if(err.code===403)return img.remove();}
        }
        if(!item||!container.isConnected)return img.remove();
        img.src=web(item.url)?item.url:await privateURL(item,{book,token,cover:true});
      }catch{img.remove();}
    };
    container.append(img);observer.observe(img);
  }
  return {catalogue,cleanup,markup,copy,cover};
}
