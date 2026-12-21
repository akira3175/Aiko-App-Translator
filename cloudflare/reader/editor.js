const $=id=>document.getElementById(id);

export function setupEditor({media,context,get,put,remove,notify}){
  const area=$('draft'),sheet=$('sheet'),preview=$('live');
  let undo=[],redo=[],last,initial='',record=null,version=0,renderTimer;
  const snapshot=()=>({value:area.value,a:area.selectionStart,b:area.selectionEnd});
  const key=()=>{const {book,current}=context();return 'draft:'+book+':'+current.name;};
  function resize(){
    if(!sheet.open)return;
    const v=window.visualViewport;
    sheet.style.height=(v?.height||innerHeight)+'px';
    sheet.style.top=(v?.offsetTop||0)+'px';
  }
  window.visualViewport?.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('scroll',resize);
  function refresh(){
    $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;
    clearTimeout(renderTimer);
    renderTimer=setTimeout(()=>{
      if(!sheet.open||preview.hidden)return;
      const {value,a,b}=snapshot();
      const start=value.lastIndexOf('\n',Math.max(0,a-1))+1,end=value.indexOf('\n',b);
      const line=value.slice(start,end<0?undefined:end);
      const {node}=media.markup(line,false,true);
      preview.replaceChildren(...node.children);
      if(!line)preview.textContent='Xem trước đoạn đang sửa';
    },90);
  }
  function persist(){
    const ticket=++version;
    if(!record)return;
    const changed=area.value!==initial;
    $('draftState').textContent=changed?'Đang lưu nháp…':'';
    const task=changed?put(key(),{...record,value:area.value,cursor:area.selectionStart}):remove(key());
    task.then(()=>{
      if(ticket!==version)return;
      $('draftState').textContent=changed?'Đã lưu nháp trên máy':'';
      $('recoverDraft').hidden=!changed;
    }).catch(()=>{$('draftState').textContent='Không lưu được nháp. Hãy sao chép trước khi thoát.';});
  }
  function update(){
    if(last.value!==area.value){
      undo.push(last);if(undo.length>80)undo.shift();
      redo=[];persist();
    }
    last=snapshot();refresh();count();
  }
  function restore(from,to){
    if(!from.length)return;
    to.push(snapshot());last=from.pop();area.value=last.value;
    area.focus();area.setSelectionRange(last.a,last.b);persist();refresh();count();
  }
  function change(a,b,text,start=a+text.length,end=start){
    last=snapshot();area.setRangeText(text,a,b,'end');area.focus();area.setSelectionRange(start,end);update();
  }
  function mark(symbol){
    const {value,a,b}=snapshot(),len=symbol.length,selection=value.slice(a,b);
    const around=a>=len&&value.slice(a-len,a)===symbol&&value.slice(b,b+len)===symbol;
    const double=symbol==='*'&&value.slice(Math.max(0,a-2),a)==='**'&&value.slice(b,b+2)==='**'&&value.slice(Math.max(0,a-3),a)!=='***';
    if(around&&!double)change(a-len,b+len,selection,a-len,b-len);
    else if(selection.length>=2*len&&selection.startsWith(symbol)&&selection.endsWith(symbol)&&!(symbol==='*'&&selection.startsWith('**')))
      change(a,b,selection.slice(len,-len),a,b-2*len);
    else change(a,b,symbol+selection+symbol,a+len,b+len);
  }
  for(const button of $('formatTools').querySelectorAll('button')){
    button.onpointerdown=e=>e.preventDefault();
    if(button.dataset.mark)button.onclick=()=>mark(button.dataset.mark);
  }
  $('undo').onclick=()=>restore(undo,redo);
  $('redo').onclick=()=>restore(redo,undo);
  area.onbeforeinput=e=>{
    if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){
      if(e.cancelable){e.preventDefault();$(e.inputType==='historyUndo'?'undo':'redo').click();}
    }else last=snapshot();
  };
  area.oninput=update;
  area.onselect=area.onclick=area.onkeyup=refresh;
  area.onkeydown=e=>{
    const action={b:()=>mark('**'),i:()=>mark('*'),z:()=>$(e.shiftKey?'redo':'undo').click(),y:()=>$('redo').click()}[e.key.toLowerCase()];
    if((e.ctrlKey||e.metaKey)&&action){e.preventDefault();action();}
  };
  function count(){
    const q=$('needle').value;
    $('findCount').textContent=q?(area.value.split(q).length-1)+' kết quả · Phân biệt hoa thường':'';
  }
  function next(){
    const q=$('needle').value;
    if(!q)return;
    let i=area.value.indexOf(q,area.selectionEnd);
    if(i<0)i=area.value.indexOf(q);
    if(i<0)return;
    area.focus();area.setSelectionRange(i,i+q.length);
    const mirror=document.createElement('div');
    mirror.style.cssText='position:absolute;visibility:hidden;white-space:pre-wrap;overflow-wrap:anywhere;pointer-events:none';
    const css=getComputedStyle(area);
    mirror.style.font=css.font;mirror.style.lineHeight=css.lineHeight;
    mirror.style.width=(area.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))+'px';
    mirror.textContent=area.value.slice(0,i)+'|';sheet.append(mirror);
    area.scrollTop=Math.max(0,mirror.offsetHeight-area.clientHeight/2);mirror.remove();
  }
  $('needle').oninput=count;$('findNext').onclick=next;
  $('replaceOne').onclick=()=>{
    const q=$('needle').value;
    if(!q)return;
    if(area.value.slice(area.selectionStart,area.selectionEnd)!==q)next();
    if(area.value.slice(area.selectionStart,area.selectionEnd)===q)change(area.selectionStart,area.selectionEnd,$('replacement').value);
    next();
  };
  $('replaceAll').onclick=()=>{
    const q=$('needle').value;
    if(!q||!area.value.includes(q))return;
    const parts=area.value.split(q);
    if(confirm('Thay '+(parts.length-1)+' kết quả trong bản đang sửa?'))change(0,area.value.length,parts.join($('replacement').value),0);
  };
  for(const [id,target] of [['sourceToggle','source'],['findToggle','findBox'],['previewToggle','live']]){
    $(id).onclick=()=>{
      const el=$(target);el.hidden=!el.hidden;$(id).ariaPressed=String(!el.hidden);
      if(id==='findToggle'&&!el.hidden){$('needle').focus();count();}
      if(id==='previewToggle')refresh();
    };
  }
  function open(start,end,draft){
    const {current}=context();
    record={start,end,base:current.text};
    initial=current.text.slice(start,end);
    const whole=start===0&&end===current.text.length;
    $('editTitle').textContent=whole?'Sửa chương':'Sửa đoạn';
    $('source').textContent=current.raw||'Chưa có bản gốc.';
    $('source').hidden=$('findBox').hidden=true;
    $('sourceToggle').ariaPressed=$('findToggle').ariaPressed='false';
    $('needle').value=$('replacement').value='';
    $('draftState').textContent=draft?'Đã khôi phục nháp trên máy':'';
    area.value=draft?.value??initial;
    undo=[];redo=[];version++;
    sheet.showModal();resize();area.focus();area.setSelectionRange(draft?.cursor||0,draft?.cursor||0);
    area.scrollTop=0;last=snapshot();refresh();
  }
  async function clear(){
    version++;record=null;
    await remove(key());$('recoverDraft').hidden=true;
  }
  $('cancel').onclick=async()=>{
    if(area.value!==initial&&!confirm('Bỏ bản nháp đang sửa?'))return;
    await clear();sheet.close();
  };
  sheet.oncancel=e=>{e.preventDefault();$('cancel').click();};
  async function check(){
    const id=key(),saved=await get(id);
    if(context().current&&key()===id)$('recoverDraft').hidden=!saved;
  }
  async function begin(start,end,recover=false){
    const id=key(),saved=await get(id);
    if(!context().current||id!==key()||sheet.open)return;
    if(saved){
      if(!recover&&!confirm('Chương có bản nháp. Mở lại bản nháp trước?'))return;
      if(saved.base!==context().current.text){
        const text=saved.base.slice(0,saved.start)+saved.value+saved.base.slice(saved.end);
        $('oldDraft').value=text;$('newText').textContent=context().current.text;
        $('stale').showModal();return;
      }
      open(saved.start,saved.end,saved);return;
    }
    open(start,end);
  }
  $('discardOld').onclick=async()=>{
    if(!confirm('Xóa bản nháp cũ trên điện thoại?'))return;
    await clear();$('stale').close();
  };
  $('copyOld').onclick=()=>media.copy($('oldDraft').value);
  $('recoverDraft').onclick=()=>begin(0,context().current.text.length,true);
  $('edit').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();next();}};
  return {begin,clear,check,range:()=>record,refresh};
}
