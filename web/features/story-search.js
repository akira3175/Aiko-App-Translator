const $=selector=>document.querySelector(selector);
const perPage=80;

export function createStorySearchFeature({api,escapeHtml,state,saveChapter,openChapter,loadChapters,showView,editorFeature,toast}) {
  let controller,timer,revision=0,items=[],busy=false,page=0,preview=null,batch=null,groups=new Map(),pending=false;
  const panel=document.createElement('aside');
  panel.id='storySearchPanel';panel.hidden=true;panel.setAttribute('aria-label','Tìm trong truyện');
  panel.innerHTML=`<header><h2>Tìm trong truyện</h2><button type="button" id="closeStorySearch" aria-label="Đóng tìm kiếm">×</button></header>
    <form id="storySearchForm">
      <input id="storySearchQuery" aria-label="Từ cần tìm" type="search" maxlength="200" autocomplete="off" placeholder="Nhập từ cần tìm…">
      <div class="story-search-options">
        <label><input id="storySearchCase" type="checkbox">Hoa thường</label>
        <label><input id="storySearchWord" type="checkbox">Nguyên từ</label>
        <label><input id="storyRegex" type="checkbox">Regex</label>
      </div>
      <select id="storySearchScope" aria-label="Tìm trong"><option value="target">Bản dịch</option><option value="source">Bản gốc</option><option value="both">Cả hai</option></select>
      <div class="story-range"><select id="storyFirst" aria-label="Từ chương"></select><select id="storyLast" aria-label="Đến chương"></select></div>
      <label class="story-mode"><input id="storyReplaceMode" type="checkbox"> Thay thế trong bản dịch</label>
      <input id="storyReplacement" hidden aria-label="Thay bằng" maxlength="500" placeholder="Thay bằng… Để trống để xóa">
      <small hidden id="storyRegexHint">Nhóm Regex: $1, $2… · $$ để chèn dấu $</small>
      <button id="storySubmit" type="submit" class="secondary">Tìm kiếm</button>
    </form>
    <p id="storySearchStatus" role="status" aria-live="polite">Nhập từ để tìm trong truyện đang mở.</p>
    <label id="storySelectRow" hidden><input id="storySelectAll" type="checkbox"> Chọn tất cả các trang</label>
    <div id="storySearchResults"></div>
    <div id="storyPages" hidden><button class="secondary" id="storyPrev">Trước</button><span></span><button class="secondary" id="storyNext">Sau</button></div>
    <button id="storyApply" hidden class="primary"></button>
    <button id="storyUndo" hidden class="secondary">Hoàn tác đợt gần nhất</button>`;
  document.body.appendChild(panel);
  const mode=$('#storyReplaceMode'),scope=$('#storySearchScope'),status=$('#storySearchStatus'),results=$('#storySearchResults');
  const apply=$('#storyApply'),undo=$('#storyUndo'),all=$('#storySelectAll'),query=$('#storySearchQuery');
  const lock=document.createElement('dialog');
  lock.className='story-writing';lock.textContent='Đang cập nhật bản dịch…';lock.oncancel=e=>e.preventDefault();
  document.body.appendChild(lock);
  const request=(project,data)=>api('/api/story-replace?project='+encodeURIComponent(project),{method:'POST',body:JSON.stringify(data)});
  function cancel(){revision++;controller?.abort();clearTimeout(timer);}
  function close(){cancel();panel.hidden=true;document.body.classList.remove('story-search-open');$('#storySearchToggle').setAttribute('aria-expanded','false');$('#storySearchToggle').focus();}
  function clear(){
    cancel();items=[];groups=new Map();preview=null;page=0;results.replaceChildren();
    apply.hidden=$('#storySelectRow').hidden=$('#storyPages').hidden=true;
    status.textContent=mode.checked?'Bấm Xem trước để kiểm tra các thay đổi.':'Nhập từ để tìm trong truyện đang mở.';
  }
  function reset(){
    clear();batch=null;undo.hidden=true;
    $('#storyFirst').replaceChildren();$('#storyLast').replaceChildren();
    if(!panel.hidden)close();
  }
  function controls(){
    if(mode.checked)scope.value='target';
    scope.disabled=mode.checked;
    $('#storyReplacement').hidden=!mode.checked;
    $('#storyRegexHint').hidden=!mode.checked||!$('#storyRegex').checked;
    $('#storySubmit').textContent=mode.checked?'Xem trước':'Tìm kiếm';
    undo.hidden=!mode.checked||!batch;
  }
  function check(box,hits){
    const n=hits.filter(x=>x.selected).length;
    box.checked=n===hits.length;box.indeterminate=n>0&&n<hits.length;
    return n;
  }
  function counts(){
    const count=check(all,items);
    apply.disabled=!count;apply.textContent='Thay thế đã chọn ('+count+')';
    for(const box of results.querySelectorAll('[data-group]'))check(box,groups.get(items[box.dataset.group].name));
  }
  function render(){
    const start=page*perPage,sections=[];
    let previous;
    for(let i=start;i<Math.min(items.length,start+perPage);i++){
      const hit=items[i];
      if(hit.name!==previous){
        if(previous)sections.push('</section>');
        previous=hit.name;
        sections.push(`<section class="story-search-group"><h3><label>${preview?'<input type="checkbox" data-group="'+i+'"> ':''}${escapeHtml(hit.title)}</label></h3><small>${escapeHtml(hit.name)} · ${groups.get(hit.name).length} kết quả</small>`);
      }
      const old=escapeHtml(hit.match);
      const diff=preview?`<del>${old}</del> <ins>${escapeHtml(hit.replacement)||'∅'}</ins>`:`<mark>${old}</mark>`;
      sections.push(`<div class="story-hit">${preview?'<input type="checkbox" aria-label="Chọn kết quả '+(i+1)+'" data-item="'+i+'" '+(hit.selected?'checked':'')+'>':''}<button type="button" data-search-hit="${i}"><small>${hit.kind==='source'?'Bản gốc':'Bản dịch'}</small><span>${escapeHtml(hit.before)}${diff}${escapeHtml(hit.after)}</span></button></div>`);
    }
    results.innerHTML=sections.join('')+(previous?'</section>':'');results.scrollTop=0;
    $('#storyPages').hidden=items.length<=perPage;
    $('#storyPages span').textContent=(page+1)+' / '+Math.ceil(items.length/perPage);
    $('#storyPrev').disabled=!page;$('#storyNext').disabled=start+perPage>=items.length;
    apply.hidden=$('#storySelectRow').hidden=!preview||!items.length;
    if(preview)counts();
  }
  async function search(){
    if(pending)return;
    clear();
    const run=revision,project=state.project,q=query.value.trim(),replace=mode.checked;
    if(!project||!q){status.textContent=project?'Nhập từ cần tìm.':'Hãy mở một truyện trước.';return;}
    controller=new AbortController();const signal=controller.signal;
    status.textContent='Đang tìm…';
    try{
      if(state.sourceDirty)throw new Error('Hãy lưu hoặc hủy thay đổi bản gốc trước.');
      if(state.dirty)await saveChapter();
      if(run!==revision||project!==state.project)return;
      if(state.dirty)throw new Error('Hãy lưu bản dịch trước khi tìm.');
      const options={q,case:$('#storySearchCase').checked,word:$('#storySearchWord').checked,regex:$('#storyRegex').checked,replacement:replace?$('#storyReplacement').value:''};
      const params=new URLSearchParams({project,q,scope:replace?'target':scope.value,first:$('#storyFirst').value,last:$('#storyLast').value});
      for(const key of ['case','word','regex'])params.set(key,options[key]?'1':'0');
      if(replace)params.set('replacement',options.replacement);
      let cursor='0:0';
      do{
        params.set('cursor',cursor);
        const data=await api('/api/story-search?'+params,{signal});
        if(run!==revision||project!==state.project)return;
        for(const hit of data.items){
          if(replace&&hit.match===hit.replacement)continue;
          if(!groups.has(hit.name))groups.set(hit.name,[]);
          const group=groups.get(hit.name);
          if(group.length&&group[0].version!==hit.version)throw new Error('Chương đã thay đổi. Hãy tìm lại.');
          hit.selected=true;group.push(hit);items.push(hit);
        }
        cursor=data.next;
        status.textContent=`${items.length} ${replace?'thay đổi':'kết quả'} trong ${groups.size} chương${cursor?' · Đang tìm…':''}`;
        if(!replace&&items.length>=2000&&cursor){status.textContent='Đã dừng ở '+items.length+' kết quả. Hãy thu hẹp phạm vi.';break;}
      }while(cursor);
      preview=replace?options:null;render();
    }catch(error){if(run===revision&&error.name!=='AbortError')status.textContent=error.message;}
  }
  async function latest(){
    const project=state.project;
    if(!project)return;
    try{
      const data=await request(project,{action:'status'});
      if(project===state.project&&!pending){batch=data.batch;controls();}
    }catch(error){status.textContent=error.message;}
  }
  async function write(action){
    if(pending||busy)return;
    if(state.dirty||state.sourceDirty||state.polishReview||state.sourceSaving)return toast('Hãy lưu hoặc xử lý chỉnh sửa đang chờ trước.');
    const project=state.project,body={action,batch};
    let message='Hoàn tác toàn bộ đợt thay thế gần nhất?';
    if(action==='apply'){
      if(!preview)return;
      Object.assign(body,preview,{files:{}});
      let n=0;
      for(const [name,hits] of groups){
        const positions=hits.filter(h=>h.selected).map(h=>h.position);
        if(positions.length){body.files[name]={version:hits[0].version,positions};n+=positions.length;}
      }
      if(!n)return;
      message=`${preview.replacement?'Thay thế':'Xóa'} ${n} kết quả trong ${Object.keys(body.files).length} chương? Mỗi chương sẽ được lưu lịch sử.${batch?' Đợt này sẽ thay thế mốc hoàn tác gần nhất.':''}`;
    }
    if(!confirm(message))return;
    pending=true;lock.showModal();
    try{
      const data=await request(project,body);
      if(state.project!==project)return;
      batch=data.batch;clear();controls();
      status.textContent=(action==='apply'?'Đã thay thế trong ':'Đã hoàn tác ')+data.names.length+' chương.';
      if(data.names.includes(state.current)&&!state.dirty)await openChapter(state.current);
      await loadChapters();
    }catch(error){status.textContent=error.message;}
    finally{lock.close();pending=false;latest();}
  }
  async function jump(index){
    if(busy)return;
    const hit=items[index],project=state.project,run=revision;if(!hit)return;
    busy=true;
    try{
      if(state.current!==hit.name){if(!await openChapter(hit.name))return;}
      if(project!==state.project||run!==revision)return;
      const view=editorFeature.views[hit.kind];
      if(view.getValue().slice(hit.start,hit.end)!==hit.match){toast('Nội dung đã thay đổi. Hãy tìm lại để cập nhật vị trí.');return;}
      showView('workspace');
      editorFeature.setWorkspaceMode(window.innerWidth<1000?hit.kind:'split',false);
      editorFeature.setEditorMode(hit.kind+'-text');
      if(window.innerWidth<1280)close();
      requestAnimationFrame(()=>{view.refresh();view.setSelection(view.posFromIndex(hit.start),view.posFromIndex(hit.end));view.scrollIntoView({from:view.posFromIndex(hit.start),to:view.posFromIndex(hit.end)},100);view.focus();});
    }finally{busy=false;}
  }
  function open(){if(state.projectLoading)return;for(const id of ['storyFirst','storyLast']){
      const select=$('#'+id),old=select.value;
      select.replaceChildren(new Option(id==='storyFirst'?'Từ đầu truyện':'Đến cuối truyện',''));
      for(const chapter of state.chapters)select.add(new Option(chapter.id||chapter.name,chapter.name));
      select.value=old||'';
    }
    panel.hidden=false;latest();document.body.classList.add('story-search-open');$('#storySearchToggle').setAttribute('aria-expanded','true');$('#storySearchQuery').focus();editorFeature.refreshEditors();}
  function bind(){
    $('#storySearchToggle').onclick=()=>panel.hidden?open():close();$('#closeStorySearch').onclick=close;
    $('#storySearchForm').onsubmit=event=>{event.preventDefault();search();};
    function changed(){
      clear();controls();
      if(!mode.checked)timer=setTimeout(search,350);
    }
    query.oninput=changed;$('#storyReplacement').oninput=changed;
    for(const id of ['storySearchScope','storySearchCase','storySearchWord','storyFirst','storyLast','storyRegex','storyReplaceMode'])$('#'+id).onchange=changed;
    all.onchange=()=>{for(const hit of items)hit.selected=all.checked;render();};
    results.onchange=e=>{
      const {group,item}=e.target.dataset;
      if(group!==undefined){
        for(const hit of groups.get(items[group].name))hit.selected=e.target.checked;
        for(const box of results.querySelectorAll('[data-item]'))box.checked=items[box.dataset.item].selected;
      }else if(item!==undefined)items[item].selected=e.target.checked;
      counts();
    };
    $('#storyPrev').onclick=()=>{page--;render();};
    $('#storyNext').onclick=()=>{page++;render();};
    apply.onclick=()=>write('apply');undo.onclick=()=>write('undo');
    $('#storySearchResults').onclick=event=>{const hit=event.target.closest('[data-search-hit]');if(hit)jump(Number(hit.dataset.searchHit));};
    panel.onkeydown=event=>{if(event.key==='Escape'){event.stopPropagation();close();}};
    document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.shiftKey&&event.key.toLowerCase()==='f'){event.preventDefault();event.stopImmediatePropagation();open();}},true);
  }
  function replaceTerm(hit){
    mode.checked=true;
    for(const id of ['storyRegex','storySearchCase','storySearchWord'])$('#'+id).checked=false;
    clear();controls();open();
    $('#storyFirst').value=$('#storyLast').value='';
    query.value=hit.retained?hit.original:'';
    $('#storyReplacement').value=hit.expected;
    if(!hit.retained)status.textContent='Nhập cách dịch cần sửa cho “'+hit.original+'”, sau đó bấm Xem trước.';
    query.focus();
  }
  return {bind,reset,replaceTerm};
}
