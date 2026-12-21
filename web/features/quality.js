const kinds={ai:'Dữ liệu AI',foreign:'Sót chữ',repeat:'Trùng đoạn',punct:'Dấu câu',term:'Glossary',image:'Ảnh',short:'Độ dài'};
const levels={high:'Nghiêm trọng',warn:'Cảnh báo',hint:'Gợi ý'};
const size=30;

export function createQuality({api,state,toast,escapeHtml,openChapter,showView,editorFeature,replaceTerm}){
  function addTermAction(row,hit){
    if(!hit.expected||!replaceTerm)return;
    const button=document.createElement('button');
    button.type='button';button.className='secondary';button.textContent='Tìm và thay';
    button.onclick=()=>{
      if(dialog.open)dialog.close();
      quick.close();
      replaceTerm(hit);
    };
    row.append(button);
  }
  const dialog=document.createElement('dialog');
  dialog.className='quality-scan';
  dialog.setAttribute('aria-labelledby','quality-title');
  const options=map=>Object.entries(map).map(([id,text])=>`<option value="${id}">${text}</option>`).join('');
  dialog.innerHTML=`
    <header><strong id="quality-title">Quét không dùng AI</strong><button class="secondary" data-close>Đóng</button></header>
    <div class="qc-toolbar"><button class="primary" data-start>Quét toàn truyện</button><span role="status"></span></div>
    <div class="qc-toolbar"><select data-kind aria-label="Loại lỗi"><option value="">Tất cả loại lỗi</option>${options(kinds)}</select>
      <select data-level aria-label="Mức độ"><option value="">Mọi mức độ</option>${options(levels)}</select>
      <label><input type="checkbox"> Đã bỏ qua</label></div>
    <p></p><section></section>
    <footer><button class="secondary" data-prev>Trước</button><span></span><button class="secondary" data-next>Sau</button></footer>`;
  document.body.append(dialog);
  const find=s=>dialog.querySelector(s),status=find('[role=status]'),start=find('[data-start]');
  const kind=find('[data-kind]'),level=find('[data-level]'),ignored=find('input'),list=find('section');
  let rows=[],page=0,project=null,run=0,running=false,scanned=0,total=0,done=false;
  const post=(action,body,story=project)=>api('/api/quality/'+action+'?project='+encodeURIComponent(story),
    {method:'POST',body:JSON.stringify(body)});
  function render(){
    const active=rows.filter(row=>row.ignored===ignored.checked);
    const filtered=active.filter(row=>(!kind.value||row.kind===kind.value)&&(!level.value||row.level===level.value));
    const pages=Math.max(1,Math.ceil(filtered.length/size));
    page=Math.min(page,pages-1);
    find('p').textContent=Object.entries(levels).map(([id,label])=>label+' '+active.filter(row=>row.level===id).length).join('   ·   ');
    find('footer span').textContent=`${filtered.length} kết quả · Trang ${page+1}/${pages}`;
    find('[data-prev]').disabled=page===0;
    find('[data-next]').disabled=page+1>=pages;
    list.replaceChildren();
    if(!filtered.length)list.textContent=running?'Đang kiểm tra…':done||scanned?'Không có kết quả phù hợp.':'Chỉ kiểm tra bản dịch và glossary đã lưu. Không gửi dữ liệu đến AI.';
    for(const hit of filtered.slice(page*size,page*size+size)){
      const row=document.createElement('article');
      row.innerHTML=`<div><small class="${hit.level}">${levels[hit.level]} · ${kinds[hit.kind]}</small>
        <b>${escapeHtml(hit.name)} · Dòng ${hit.line}</b>
        <div>${escapeHtml(hit.message)}</div><small>${escapeHtml(hit.match)}</small></div>
        <button class="secondary">Xem</button><button class="secondary">${hit.ignored?'Hoàn tác':'Bỏ qua'}</button>`;
      const [view,toggle]=row.querySelectorAll('button');
      addTermAction(row,hit);
      view.onclick=()=>jump(hit,project);
      toggle.onclick=async()=>{
        toggle.disabled=true;
        try{
          await post('ignore',{id:hit.id,ignored:!hit.ignored});
          hit.ignored=!hit.ignored;
          quick.sync(hit);
          render();
        }catch(e){status.textContent=e.message;toggle.disabled=false;}
      };
      list.append(row);
    }
  }
  function stop(){
    run++;running=false;
    start.textContent='Quét toàn truyện';
    if(!done&&total)status.textContent=`Đã dừng · ${scanned}/${total} chương`;
  }
  async function scan(){
    if(running){stop();render();return;}
    if(state.dirty||state.sourceDirty||state.glossaryDirty||state.polishReview){
      status.textContent='Hãy lưu hoặc xử lý các chỉnh sửa đang chờ trước khi quét.';return;
    }
    const names=state.chapters.filter(item=>item.translated).map(item=>item.name);
    const token=++run;
    total=names.length;scanned=page=0;rows=[];running=true;done=false;
    kind.value=level.value='';ignored.checked=false;
    start.textContent='Dừng quét';
    render();
    try{
      let skipped=0;
      while(scanned<total){
        status.textContent=`Đang quét ${scanned}/${total} chương`;
        const batch=names.slice(scanned,scanned+40);
        const result=await post('scan',{names:batch});
        if(run!==token||project!==state.project)return;
        for(const hit of result.items)rows.push(hit);
        skipped+=result.skipped.length;
        scanned+=batch.length;
      }
      done=true;
      status.textContent=total?`Đã quét ${total-skipped}/${total} chương có bản dịch`:'Chưa có chương đã dịch.';
    }catch(e){if(run===token)status.textContent=`Lỗi sau ${scanned}/${total} chương · ${e.message}`;}
    finally{if(run===token){running=false;start.textContent='Quét toàn truyện';render();}}
  }
  async function jump(hit,project){
    if(state.project!==project)return;
    if(dialog.open)dialog.close();
    quick.close();
    if(state.current!==hit.name&&!await openChapter(hit.name))return;
    if(state.project!==project||state.current!==hit.name)return;
    showView('workspace');
    editorFeature.setWorkspaceMode(window.innerWidth<1000?'target':'split',false);
    editorFeature.setEditorMode('target-text');
    const view=editorFeature.views.target,end=hit.start+hit.match.length;
    if(view.getValue().slice(hit.start,end)!==hit.match)return toast('Nội dung đã đổi. Hãy quét lại để cập nhật vị trí.');
    requestAnimationFrame(()=>{
      if(state.current!==hit.name||state.project!==project)return;
      const from=view.posFromIndex(hit.start),to=view.posFromIndex(end);
      view.refresh();view.setSelection(from,to);view.scrollIntoView({from,to},100);view.focus();
    });
  }
  for(const field of [kind,level,ignored])field.onchange=()=>{page=0;render();list.scrollTop=0;};
  find('[data-prev]').onclick=()=>{page--;render();list.scrollTop=0;};
  find('[data-next]').onclick=()=>{page++;render();list.scrollTop=0;};
  find('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(running)stop();};
  start.onclick=scan;
  function open(){
    if(!state.project)return toast('Hãy chọn truyện trước.');
    if(project!==state.project){
      project=state.project;rows=[];page=scanned=total=0;done=false;
      kind.value=level.value='';ignored.checked=false;status.textContent=project;
    }
    render();dialog.showModal();
  }
  const quick=bindQuickReview({state,post,jump,open,toast,escapeHtml,addTermAction,onIgnore(hit){
    if(project!==state.project)return;
    for(const row of rows)if(row.id===hit.id)row.ignored=hit.ignored;
    if(dialog.open)render();
  }});
  return {open,refresh:quick.refresh,showAI:quick.showAI};
}

function bindQuickReview({state,post,jump,open,toast,escapeHtml,addTermAction,onIgnore}){
  const $=selector=>document.querySelector(selector);
  const panel=$('#workspaceReview'),toggle=$('#reviewToggle'),quick=$('#quickPanel');
  const summary=quick.querySelector('.quick-summary'),list=quick.querySelector('.quick-list');
  const quickTab=$('#quickTab'),aiTab=$('#aiTab'),refreshButton=$('#quickRefresh');
  const aiControls=[$('#reviewCurrentChapter'),panel.querySelector('.review-source-row'),$('#workspaceReviewBody')];
  let generation=0,timer,hits=[],notice='',limit=size;
  function selectTab(ai){
    quick.hidden=ai;
    quickTab.setAttribute('aria-pressed',String(!ai));
    aiTab.setAttribute('aria-pressed',String(ai));
    for(const control of aiControls)control.hidden=!ai;
  }
  function visible(value){
    panel.classList.toggle('open',value);
    toggle.setAttribute('aria-expanded',String(value));
  }
  function count(value){
    const suffix=value?' ('+value+')':'';
    $('#quickCount').textContent=suffix;
    const badge=$('#quickTabCount');
    badge.hidden=!value;
    badge.textContent=value?String(value):'';
  }
  function render(){
    const active=hits.filter(h=>!h.ignored);
    count(active.length);
    summary.textContent=notice||Object.entries(levels).map(([key,label])=>label+' '+active.filter(h=>h.level===key).length).join(' · ');
    list.replaceChildren();
    if(notice)return;
    if(!active.length)list.textContent='Không có cảnh báo trong bản đã lưu.';
    const story=state.project,token=generation;
    for(const hit of active.slice(0,limit)){
      const item=document.createElement('article');
      item.className='quick-item '+hit.level;
      const whole=['short','image'].includes(hit.kind)||hit.kind==='term'&&hit.start===0;
      item.innerHTML=`<header><strong>${kinds[hit.kind]}</strong><small>${whole?'Cả chương':'Dòng '+hit.line}</small></header>
        <p>${escapeHtml(hit.message)}</p>
        ${whole?'':'<blockquote>'+escapeHtml(hit.match)+'</blockquote>'}
        <button type="button" class="secondary">${whole?'Đến đầu chương':'Đến vị trí'}</button>
        <button type="button" class="secondary">Bỏ qua</button>`;
      const [go,ignore]=item.querySelectorAll('button');
      addTermAction(item,hit);
      go.onclick=()=>jump(hit,story);
      ignore.onclick=async()=>{
        ignore.disabled=true;
        try{
          await post('ignore',{id:hit.id,ignored:true},story);
          if(state.project!==story)return;
          hit.ignored=true;
          onIgnore(hit);
          if(token===generation)render();else refresh();
        }catch(e){ignore.disabled=false;toast(e.message);}
      };
      list.append(item);
    }
    if(active.length>limit){
      const more=document.createElement('button');
      more.className='secondary';more.textContent='Xem thêm';
      more.onclick=()=>{limit+=size;render();};
      list.append(more);
    }
  }
  function refresh(immediate=false){
    clearTimeout(timer);
    const token=++generation,story=state.project,name=state.current,revision=state.projectRevision;
    hits=[];limit=size;list.scrollTop=0;
    notice=!name?'Chọn một chương để kiểm tra.':state.polishReview?'Hãy lưu hoặc bỏ phiên hiệu đính trước khi kiểm tra.':'Đang quét bản đã lưu…';
    refreshButton.disabled=!name||!!state.polishReview;
    render();
    if(refreshButton.disabled)return;
    const valid=()=>token===generation&&story===state.project&&name===state.current&&revision===state.projectRevision;
    timer=setTimeout(async()=>{
      if(!valid())return;
      try{
        const result=await post('scan',{names:[name]},story);
        if(!valid())return;
        hits=result.items;
        notice=result.skipped.length?'Chương này chưa có bản dịch.':'';
      }catch(e){if(!valid())return;notice=e.message;}
      render();
    },immediate?0:250);
  }
  toggle.onclick=()=>{
    const opening=!panel.classList.contains('open');
    if(opening)selectTab(true);
    visible(opening);
  };
  quickTab.onclick=()=>{selectTab(false);refresh(true);};
  aiTab.onclick=()=>selectTab(true);
  $('#closeWorkspaceReview').onclick=()=>visible(false);
  refreshButton.onclick=()=>refresh(true);
  $('#quickAll').onclick=open;
  selectTab(true);
  return {refresh,close:()=>visible(false),showAI:()=>{selectTab(true);visible(true);},sync(hit){
    if(hit.name!==state.current)return;
    const item=hits.find(row=>row.id===hit.id);
    if(item){item.ignored=hit.ignored;render();}else refresh();
  }};
}
