import {lineChanges} from './polish-diff.js';

const reasons={edit:'Trước khi lưu',auto:'Trước khi tự lưu',retry:'Trước khi dịch lại',
  translate:'Trước khi dịch',polish:'Trước khi duyệt hiệu đính'};

export function bindHistory({api,state,toast,editorViews,editorValue,review}) {
  const dialog=document.createElement('dialog');
  dialog.className='translation-history';
  dialog.setAttribute('aria-labelledby','historyTitle');
  dialog.innerHTML=`
    <header><strong id="historyTitle">Lịch sử bản dịch</strong>
      <button type="button" class="secondary">Đóng</button></header>
    <select aria-label="Phiên bản đã lưu"></select>
    <section aria-live="polite"></section>
    <footer><span></span><button class="primary" type="button" disabled>Khôi phục cả chương</button></footer>`;
  document.body.append(dialog);
  const select=dialog.querySelector('select'), body=dialog.querySelector('section');
  const all=dialog.querySelector('footer button'),status=dialog.querySelector('footer span');
  const close=()=>dialog.close();
  dialog.querySelector('header button').onclick=close;
  let request=0;
  dialog.onclose=()=>{request++;body.replaceChildren();all.onclick=select.onchange=null;};

  document.querySelector('#historyButton').onclick=async()=>{
    const {project,current}=state;
    if(!current)return toast('Hãy chọn một chương trước');
    if(review.active)return toast('Hãy lưu hoặc bỏ phiên hiệu đính trước khi khôi phục.');
    const url='/api/translation-history/'+encodeURIComponent(current)+'?project='+encodeURIComponent(project);
    const live=editorValue('target');
    const valid=()=>state.project===project&&state.current===current&&!review.active&&editorValue('target')===live;
    function restore(from,to,text,whole=false){
      if(!valid()){close();return toast('Chương đã thay đổi. Hãy mở lại lịch sử.');}
      const auto=document.querySelector('#autosave').checked;
      if(!confirm((whole?'Khôi phục cả chương?':'Khôi phục đoạn này?')+
        (auto?' Tự động lưu đang bật.':' Bấm Lưu bản dịch để ghi thay đổi.')))return;
      const editor=editorViews.target;
      close();
      editor.replaceRange(text,editor.posFromIndex(from),editor.posFromIndex(to),'history');
      editor.focus();
      toast('Đã khôi phục. Nhấn Ctrl+Z để hoàn tác.');
    }
    function render(old){
      const changes=lineChanges(old,live);
      status.textContent=changes.length?changes.length+' đoạn khác biệt':'Giống bản đang mở';
      all.disabled=!changes.length;
      all.onclick=()=>restore(0,live.length,old,true);
      body.replaceChildren();
      let cursor=0;
      for(const {oldFrom,oldTo,newFrom,newTo} of changes){
        body.append(live.slice(cursor,newFrom));
        const row=document.createElement('article');
        const before=old.slice(oldFrom,oldTo),after=live.slice(newFrom,newTo);
        row.innerHTML='<small>Bản đã lưu</small><div></div><small>Đang mở</small><div></div><button type="button" class="secondary">Khôi phục đoạn</button>';
        const fields=row.querySelectorAll('div');
        fields[0].textContent=before||'∅';
        fields[1].textContent=after||'∅';
        row.querySelector('button').onclick=()=>restore(newFrom,newTo,before);
        body.append(row);
        cursor=newTo;
      }
      body.append(live.slice(cursor));
      body.scrollTop=Math.max(0,(body.querySelector('article')?.offsetTop||0)-35);
    }
    async function preview(){
      const id=++request;
      all.disabled=true;
      body.textContent='Đang tải…';
      status.textContent='';
      try{
        const data=await api(url+'&version='+encodeURIComponent(select.value));
        if(id===request)render(data.text);
      }catch(error){if(id===request)body.textContent=error.message;}
    }
    const id=++request;
    select.replaceChildren();
    select.hidden=all.disabled=true;
    body.textContent='Đang tải…';
    status.textContent=current;
    dialog.showModal();
    try{
      const {items}=await api(url);
      if(id!==request)return;
      if(!items.length){
        body.textContent='Chưa có phiên bản cũ. App sẽ giữ lại bản dịch hiện tại khi bạn lưu thay đổi hoặc dịch lại.';
        return;
      }
      select.hidden=false;
      for(const item of items)select.add(new Option(new Date(item.time).toLocaleString('vi-VN')+' · '+reasons[item.reason],item.key));
      select.onchange=preview;
      await preview();
    }catch(error){if(id===request)body.textContent=error.message;}
  };
}
