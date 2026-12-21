import {lineChanges} from './polish-diff.js';

export function createReaderSync({api,state,toast,openChapter,loadChapters,openSettings}){
  const mount=document.querySelector('#readerMount');
  if(!['127.0.0.1','localhost'].includes(globalThis.location?.hostname))return {load(){},schedule(){}};
  mount.innerHTML=`<section class="reader-settings">
    <h2>Đồng bộ bản dịch</h2>
    <p id="readerStatus" role="status">Chọn truyện để bắt đầu.</p>
    <button class="secondary" id="readerSettings" type="button">Đi đến cài đặt</button>
    <button class="primary" id="readerEnable" hidden>Bật đồng bộ truyện này</button>
    <div id="readerTools" hidden>
      <div class="reader-actions"><button class="primary" id="readerSync">Đồng bộ ngay</button>
      <button class="secondary" id="readerPause">Tạm dừng tự động</button></div>
      <div id="readerConflicts"></div>
    </div>
    <fieldset id="readerImages" hidden>
      <legend>Ảnh minh họa</legend>
      <select id="readerScope" aria-label="Ảnh đồng bộ">
        <option value="used">Chỉ ảnh xuất hiện trong chương</option>
        <option value="all">Toàn bộ kho ảnh</option>
        <option value="off">Không đồng bộ ảnh từ PC</option>
      </select>
      <label><input type="checkbox" id="readerReuse" checked> Dùng lại URL ảnh R2 đã công khai</label>
      <p>Ảnh cục bộ còn lại được lưu trong bucket riêng của Reader. Thay đổi phạm vi không xóa các bản đã tải về.</p>
      <button type="button" id="readerSaveImages" class="secondary">Lưu tùy chọn ảnh</button>
    </fieldset>
    <div id="readerAccess" hidden>
      <h3>Ghép nối bằng QR</h3>
      <div class="reader-line"><div><strong>Thư viện cá nhân</strong><small>Sửa mọi truyện đã và sẽ bật đồng bộ.</small></div>
        <button class="secondary" id="readerPairAll">QR thư viện</button></div>
      <div class="reader-line"><div><strong>Truyện đang mở</strong><small>Chỉ đọc và sửa truyện này.</small></div>
        <button class="secondary" id="readerPair">QR truyện này</button></div>
    </div>
  </section>
  <aside class="reader-settings">
    <div class="reader-head"><h2>Thiết bị đã kết nối</h2><button class="secondary" id="readerReload">Làm mới</button></div>
    <div id="readerQR" hidden>
      <strong id="readerGrant"></strong><img alt="Mã QR ghép nối">
      <p>Mã dùng một lần trong 5 phút. Không gửi cho người khác.</p>
      <div class="reader-actions"><button id="readerCopy" class="secondary">Sao chép liên kết</button>
      <button id="readerHide" class="secondary">Ẩn mã</button></div>
    </div>
    <select id="readerFilter" aria-label="Lọc theo quyền kết nối" hidden>
      <option value="all">Tất cả kết nối</option><option value="library">QR thư viện</option><option value="book">QR truyện đang mở</option>
    </select>
    <div id="readerList" aria-live="polite"></div>
  </aside>`;
  const $=id=>document.getElementById('reader'+id);
  let cfg={},timer,expiry,revision=state.projectRevision,working=false;
  $('LocalOnly').hidden=true;
  $('Setup').hidden=false;
  $('Settings').onclick=openSettings;
  const globalRequest=(action,data={})=>api('/api/reader',{method:'POST',body:JSON.stringify({action,...data})});
  function configuration(value){
    if($('Url').textContent!==(value.url||'')||!value.configured)$('Connection').textContent=value.configured?'Đã thiết lập · Chưa kiểm tra kết nối':'Chưa thiết lập Reader';
    $('Manage').hidden=$('Url').hidden=$('Check').hidden=!value.configured;
    $('Url').textContent=value.url||'';
    if(value.url)$('Url').href=value.url;
    if(value.account)$('Account').value=value.account;
    $('Account').readOnly=!!value.account;
    $('Deploy').textContent=value.configured?'Cập nhật Worker':'Thiết lập Reader';
    $('Settings').hidden=value.configured;
  }
  const message=s=>$('Status').textContent=s;
  const send=async(action,data={})=>{
    const ticket=revision;
    const value=await api('/api/reader?project='+encodeURIComponent(state.project||''),{method:'POST',body:JSON.stringify({action,...data})});
    if(ticket!==state.projectRevision)throw new Error('Đã chuyển truyện.');
    return value;
  };
  function run(task){
    return async()=>{
      if(working||!state.project||state.projectRevision!==revision)return;
      const ticket=revision;working=true;
      try{await task();}
      catch(e){if(ticket===revision)message(e.message);}
      finally{if(ticket===revision)working=false;}
    };
  }
  async function status(){
    cfg=await send('status');
    configuration(cfg);
    $('Images').hidden=!state.project||!cfg.configured;
    $('Scope').value=cfg.images?.scope||'used';
    $('Reuse').checked=cfg.images?.reuse!==false;
    $('Reuse').disabled=$('Scope').value==='off';
    $('Access').hidden=$('Tools').hidden=!cfg.enabled;$('Enable').hidden=!state.project||!cfg.configured||cfg.enabled;
    $('Reload').hidden=!cfg.configured;
    $('Filter').hidden=!cfg.enabled;
    if(mount.closest('.active'))showDevices();
    if(!state.project){message('Chọn truyện để bật đồng bộ.');return;}
    $('Pause').textContent=cfg.paused?'Bật lại tự động':'Tạm dừng tự động';
    message(state.project+' · '+(!cfg.configured?'Chưa thiết lập':!cfg.enabled?'Chưa bật đồng bộ':cfg.paused?'Đã tạm dừng tự động':'Tự đồng bộ khi mở truyện và sau khi lưu'));
  }
  function clean(){
    if(state.dirty||state.sourceDirty||state.sourceSaving||state.polishReview)throw Error('Hãy lưu hoặc xử lý bản đang chỉnh sửa trước.');
  }
  async function compare(hit,box){
    const {pc,mobile}=await send('compare',{name:hit.name});
    const compareBox=document.createElement('div');
    for(const h of lineChanges(pc,mobile)){
      const pre=document.createElement('pre');
      pre.textContent='PC\n'+pc.slice(h.oldFrom,h.oldTo)+'\nĐiện thoại\n'+mobile.slice(h.newFrom,h.newTo);
      compareBox.append(pre);
    }
    for(const [choice,label] of [['pc','Giữ bản PC'],['mobile','Giữ bản điện thoại']]){
      const button=document.createElement('button');button.className='secondary';button.textContent=label;
      button.onclick=run(async()=>{
        clean();
        if(!confirm(label+' cho '+hit.name+'?'))return;
        const result=await send('resolve',{...hit,choice});
        if(result.conflicts.length)throw Error('Phiên bản đã đổi. Hãy đồng bộ lại.');
        if(result.skipped.length)throw Error('Chương đang chờ duyệt.');
        await refresh(result.pulled);box.remove();message('Đã xử lý '+hit.name);
      });
      compareBox.append(button);
    }
    box.replaceChildren(hit.name,compareBox);
  }
  async function refresh(names){
    if(!names.length)return;
    if(names.includes(state.current)&&!state.dirty&&!state.sourceDirty&&!state.polishReview)await openChapter(state.current);
    await loadChapters();
  }
  async function sync(){
    clean();
    let sent=0,received=0,result;
    do{
      clean();message('Đang đồng bộ · Đã gửi '+sent+' · Đã nhận '+received);
      result=await send('sync');sent+=result.pushed;received+=result.pulled.length;
      await refresh(result.pulled);
    }while(result.more);
    $('Conflicts').replaceChildren();
    for(const hit of result.conflicts){
      const box=document.createElement('div'),button=document.createElement('button');
      button.className='secondary';button.textContent='Đối chiếu '+hit.name;
      button.onclick=run(()=>compare(hit,box));box.append(button);$('Conflicts').append(box);
    }
    message(state.project+' · Đã gửi '+sent+' · Đã nhận '+received+' · Cần đối chiếu '+result.conflicts.length+' · Tạm bỏ qua '+result.skipped.length);
    if(result.images){
      const {count,uploaded,reused,missing}=result.images;
      $('Status').textContent+=' · '+count+' ảnh trong kho Reader';
      if(reused)$('Status').textContent+=' · Dùng lại '+reused+' ảnh từ R2';
      if(uploaded)$('Status').textContent+=' · Đã tải lên '+uploaded+' ảnh mới';
      else if(count&&!missing.length&&!reused)$('Status').textContent+=' · Không có ảnh mới cần tải lên';
      if(missing.length)$('Status').textContent+=' · Thiếu hoặc quá 32 MB: '+missing.slice(0,6).join(', ');
    }
    if(result.imageError){$('Status').textContent+=' · '+result.imageError;toast(result.imageError);}
    if(result.conflicts.length||received)toast('Reader · Nhận '+received+' chương, '+result.conflicts.length+' xung đột. Xem mục Đồng bộ thiết bị.');
  }
  function schedule(){
    clearTimeout(timer);
    if(cfg.enabled&&!cfg.paused)timer=setTimeout(()=>{if(working)schedule();else run(sync)();},3500);
  }
  function hideQR(){clearTimeout(expiry);$('QR').hidden=true;$('QR').querySelector('img').removeAttribute('src');$('Copy').onclick=null;}
  function load(){
    requestNumber++;$('Filter').value='all';$('Reload').disabled=false;
    revision=state.projectRevision;working=false;cfg={};clearTimeout(timer);
    hideQR();$('List').replaceChildren();$('Conflicts').replaceChildren();$('Token').value='';
    run(async()=>{await status();if(cfg.enabled&&!cfg.paused)await sync();})();
  }
  async function manage(deploy){
    if(deploy&&!confirm('Triển khai Reader trên Cloudflare? Token chỉ dùng cho lần triển khai này.'))return;
    $('Deploy').disabled=$('Check').disabled=true;
    try{
      if(deploy){
        const api_token=$('Token').value.trim();$('Token').value='';
        $('Connection').textContent='Đang triển khai…';
        await globalRequest('setup',{account_id:$('Account').value.trim(),api_token});
        await status();
      }
      $('Connection').textContent='Đang kiểm tra kết nối…';
      await globalRequest('check');
      $('Connection').textContent='Đã kết nối Worker và D1';
    }catch(e){$('Connection').textContent=e.message;}
    finally{$('Deploy').disabled=$('Check').disabled=false;}
  }
  $('Deploy').onclick=()=>manage(true);
  $('Check').onclick=()=>manage(false);
  status().catch(e=>{if(revision===state.projectRevision)$('Connection').textContent=e.message;});
  const imageSettings=()=>({scope:$('Scope').value,reuse:$('Reuse').checked});
  $('Scope').onchange=()=>{$('Reuse').disabled=$('Scope').value==='off';};
  $('SaveImages').onclick=run(async()=>{
    await send('imageSettings',{images:imageSettings()});
    message('Đã lưu tùy chọn ảnh. Áp dụng ở lần đồng bộ tiếp theo.');
  });
  $('Enable').onclick=run(async()=>{
    clean();
    if(!confirm('Tải ảnh theo tùy chọn, bản gốc và bản dịch của các chương đã dịch trong “'+state.project+'” lên Cloudflare riêng và tự đồng bộ?'))return;
    await send('enable',{images:imageSettings()});await status();await sync();
  });
  $('Pause').onclick=run(async()=>{clearTimeout(timer);await send('pause',{paused:!cfg.paused});await status();});
  $('Sync').onclick=run(sync);
  async function pair(scope){
    hideQR();
    if(scope==='library'&&!confirm('Thiết bị quét mã này sẽ được sửa TẤT CẢ truyện đang và sẽ đồng bộ. Chỉ dùng trên điện thoại cá nhân. Tiếp tục?'))return;
    const result=await send('pair',{scope});
    $('Grant').textContent=scope==='library'?'Toàn bộ thư viện cá nhân':'Chỉ truyện '+state.project;
    $('QR').querySelector('img').src=result.qr;$('QR').hidden=false;
    $('Copy').onclick=run(async()=>{await navigator.clipboard.writeText(result.link);toast('Đã sao chép liên kết một lần.');});
    $('QR').scrollIntoView({block:'nearest'});
    expiry=setTimeout(hideQR,300000);
  }
  $('Pair').onclick=run(()=>pair('book'));
  $('PairAll').onclick=run(()=>pair('library'));
  const activity=device=>(device.seen?'Hoạt động ':'Kết nối ')+new Date(device.seen||device.created).toLocaleString('vi-VN');
  async function revokeAll(scope){
    const target=scope==='all'?'MỌI TRUYỆN':'“'+state.project+'”, kể cả thiết bị có quyền thư viện';
    if(!confirm('Thu hồi tất cả thiết bị đối với '+target+'? Mã QR liên quan sẽ hết hiệu lực. Phải quét mã mới để kết nối lại. Bản đã tải về vẫn có thể còn trên thiết bị.'))return;
    await (scope==='all'?globalRequest:send)('revokeAll',{scope,confirmed:true});
    hideQR();$('List').replaceChildren();$('Sessions').replaceChildren();
    toast('Đã thu hồi quyền trên tất cả thiết bị.');
    if(mount.closest('.active'))await showDevices();else await sessions();
  }
  function bulkButton(label,onclick){
    const button=document.createElement('button');
    button.type='button';button.className='secondary reader-revoke';button.textContent=label;button.onclick=onclick;
    return button;
  }
  $('Hide').onclick=hideQR;
  let requestNumber=0;
  async function showDevices(){
    const ticket=++requestNumber,scope=cfg.enabled?$('Filter').value:'all';
    const list=$('List');
    if(!cfg.configured){list.textContent='Thiết lập Reader để ghép nối thiết bị.';return;}
    $('Reload').disabled=true;
    if(!list.childElementCount)list.textContent='Đang tải thiết bị…';
    try{
      const {items}=scope==='all'?await globalRequest('allDevices'):await send('devices',{scope});
      if(ticket!==requestNumber)return;
      list.replaceChildren();
      if(!items.length)list.append('Chưa có thiết bị trong danh sách này.');
      for(const device of items){
        const row=document.createElement('div'),info=document.createElement('div');
        const label=document.createElement('strong'),detail=document.createElement('small');
        row.className='reader-line';
        label.textContent=device.label;
        detail.textContent=(device.title||(scope==='library'?'Toàn thư viện':state.project))+' · '+activity(device);
        info.append(label,detail);
        row.append(info,bulkButton('Thu hồi',manageSessions(async()=>{
          if(ticket!==requestNumber||!confirm('Thu hồi kết nối “'+device.label+'”? Bản đã tải về vẫn có thể còn trên thiết bị.'))return;
          if(scope==='all')await globalRequest('revokeDevice',{book:device.book,id:device.id});
          else await send('revoke',{scope,id:device.id});
          $('Sessions').replaceChildren();await showDevices();
        },list)));
        list.append(row);
      }
      if(scope==='all')list.append(bulkButton('Thu hồi tất cả thiết bị',manageSessions(()=>revokeAll('all'),list)));
      if(scope==='book')list.append(bulkButton('Thu hồi mọi thiết bị cho truyện này',run(()=>revokeAll('book'))));
    }catch(e){if(ticket===requestNumber)list.textContent=e.message;}
    finally{if(ticket===requestNumber)$('Reload').disabled=false;}
  }
  $('Reload').onclick=$('Filter').onchange=showDevices;
  function manageSessions(task,output=$('Sessions')){
    return async()=>{
      if($('Manage').disabled)return;
      $('Manage').disabled=true;
      try{await task();}catch(e){output.textContent=e.message;}
      finally{$('Manage').disabled=false;}
    };
  }
  async function sessions(){
    const {items}=await globalRequest('allDevices');
    const list=$('Sessions');
    list.replaceChildren(items.length?'Các kết nối Reader ('+items.length+')':'Chưa có thiết bị.');
    for(const device of items){
      const row=document.createElement('p');
      row.append(device.label+' · '+device.title+' · '+activity(device),bulkButton('Thu hồi',manageSessions(async()=>{
        if(!confirm('Thu hồi kết nối “'+device.label+'” · '+device.title+'? Bản đã tải về vẫn có thể còn trên thiết bị.'))return;
        await globalRequest('revokeDevice',{book:device.book,id:device.id});
        $('List').replaceChildren();await sessions();
      })));
      list.append(row);
    }
    list.append(bulkButton('Thu hồi tất cả thiết bị',manageSessions(()=>revokeAll('all'))));
  }
  $('Manage').onclick=manageSessions(sessions);
  return {load,schedule,showDevices};
}
