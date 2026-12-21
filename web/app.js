import {createReaderSync} from './features/reader-sync.js';
import {createQuality} from './features/quality.js';
import {bindHistory} from './features/translation-history.js';
import {bindImageShelf} from './features/image-shelf.js';
import { chapterReviewMap } from './features/chapter-review.js';
import { createStorySearchFeature } from './features/story-search.js';
import { createProjectLoadingFeature } from './features/project-loading.js';
import { createLibraryFeature } from './features/library.js';
import { api } from './api.js';
import { createAppShellFeature } from './features/app-shell.js';
import { createApiKeyFeature } from './features/api-keys.js';
import { createAiLogFeature } from './features/ai-logs.js';
import { createBookExportFeature } from './features/book-export.js';
import { createChapterImportFeature } from './features/chapter-import.js';
import { createEditorFeature } from './features/editor.js';
import { createPolishReviewFeature } from './features/polish-review.js';
import { createHakoEditFeature } from './features/hako-edit.js';
import { createPipelineFeature } from './features/pipeline.js';
import { createPublishingBooksFeature } from './features/publishing-books.js';
import { createProjectMemoryFeature } from './features/project-memory.js';
import { createR19Feature } from './features/r19.js';
import { createSakugaVfxFeature } from './features/sakuga-vfx.js';
import { createSettingsFeature } from './features/settings.js';
import { createSharingFeature } from './features/sharing.js';
import { createUpdateFeature } from './features/updates.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = { projects: [], project: null, projectRevision: 0, chapters: [], reviews: [], context: {index:0,glossary:[],style_notes:'',prompt_preset:'default',prompt_role:'',prompt_task:'',prompt_presets:[],polish_prompt_preset:'default',polish_prompt_role:'',polish_prompt_task:'',polish_prompt_presets:[],raw_json:''}, characters: {content:'',count:0,exists:false,backup:false}, pronouns: {pairs:[],count:0,locked_count:0,raw_json:''}, pronounCurrent: null, characterDirty: false, glossaryDirty: false, reviewCurrent: null, currentImages: [], imageUrls: {}, current: null, dirty: false, sourceEditing: false, sourceDirty: false, sourceSaving: false, timer: null };
const navigationCounts={chapters:0,characters:0,pronouns:0};
async function loadChapters({strict=false}={}) {
  if (!state.project) return;
  const project=state.project, revision=state.projectRevision;
  try {
    const data = await api('/api/chapters?project=' + encodeURIComponent(project));
    if(state.project!==project||state.projectRevision!==revision)return;
    state.chapters = data.items;
    navigationCounts.chapters=data.total; if($('#chapterBadge'))$('#chapterBadge').textContent=data.total;
    renderChapterList(); renderPopover();
    const currentItem=state.chapters.find(item=>item.name===state.current);
    if(currentItem)$('#currentChapter').textContent=currentItem.title||prettyName(currentItem.name);
    sharingFeature.render();
    updateChapterNavigation();
    if (!state.current && state.chapters.length) await openChapter(state.chapters.find(x => !x.translated)?.name || state.chapters[0].name,project,revision,{strict});
  } catch (error) { if(state.project===project&&state.projectRevision===revision){if(strict)throw error;toast(error.message);} }
}

function renderProjectPicker() {
  const names=state.projects.filter(name=>!(state.hiddenProjects||[]).includes(name));
  $('#projectItems').innerHTML=names.length
    ? names.map(name=>`<button class="pop-item" data-project="${escapeHtml(name)}"><span>${escapeHtml(name)}</span></button>`).join('')
    : '<p class="library-empty">Không có truyện đang hiện. Mở Quản lý thư viện để hiện lại.</p>';
}
async function loadProjects(preferredProject='') {
  try {
    const data = await api('/api/projects');
    state.projects = data.items;
    state.hiddenProjects=data.hidden||[];
    renderProjectPicker();
    const visible=state.projects.filter(name=>!state.hiddenProjects.includes(name));
    const remembered = localStorage.getItem('novel-project');
    const first = visible.includes(preferredProject) ? preferredProject : (visible.includes(remembered) ? remembered : visible[0]);
    if (first) await selectProject(first); else if(!state.project)showView('library');
  } catch (error) { toast(error.message); }
}

let projectSelection=0;
const projectLoadingFeature=createProjectLoadingFeature({retry:()=>selectProject(state.project)});
async function selectProject(name) {
  const releaseReview=polishReviewFeature.freeze();
  try {
  if(polishReviewFeature.busy||!await polishReviewFeature.flush())return;
  if(!editorFeature.confirmDiscardSource())return;
  const selection=++projectSelection;
  if (state.dirty) await saveChapter();
  if(selection!==projectSelection||state.dirty)return;
  if (state.characterDirty) {
    await saveCharacters();
    if (selection!==projectSelection||state.characterDirty) return;
  }
  if(state.glossaryDirty){
    await saveGlossaryChanges();
    if(selection!==projectSelection||state.glossaryDirty)return;
  }
  state.projectLoading=true;
  projectLoadingFeature.begin(selection,name);
  let timeout;
  try {
  storySearchFeature.reset();
  state.projectRevision+=1;
  state.project = name; state.current = null; state.chapters = [];
  quality.refresh();
  polishReviewFeature.open(null);
  localStorage.setItem('novel-project', name);
  $('#currentProject').textContent = name; $('#activeProjectLabel').textContent = name;
  $('#currentChapter').textContent = 'Chọn một chương';
  updateChapterNavigation();
  setEditorValue('source',''); setEditorValue('target','');
  editorFeature.lockSource();
  updateLineNumbers('source'); updateLineNumbers('target');
  state.reviews=[]; state.context={index:0,glossary:[],style_notes:'',prompt_preset:'default',prompt_role:'',prompt_task:'',prompt_presets:[],polish_prompt_preset:'default',polish_prompt_role:'',polish_prompt_task:'',polish_prompt_presets:[],raw_json:''};
  sharingFeature.render();
  renderContext();
  state.currentImages=[]; state.imageUrls={}; renderMarkdownEditors();
  $('#projectPopover').classList.remove('open');
  $('#chapterPopover').classList.remove('open');
  $('#hakoPublicUrl').value=localStorage.getItem(`hako-public-url:${name}`)||'';
  hakoEditFeature.reset();
  const strict={strict:true};
  await Promise.race([
    Promise.all([loadChapters(strict),loadReviews('',strict),loadContext(strict),loadCharacters(strict),loadPronouns(strict),publishingBooksFeature.load(strict),sharingFeature.load(strict),r19Feature.load(strict)]),
    new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Tải quá lâu. Hãy thử lại hoặc chọn truyện khác.')),30000);}),
  ]);
  if(selection!==projectSelection)return;
  state.projectLoading=false;
  projectLoadingFeature.finish(selection);
  readerSync.load();
  toast('Đã mở ' + name);
  if($('#aiLogDrawer').classList.contains('open'))aiLogFeature.load(true);
  } catch(error) {
    if(selection!==projectSelection)return;
    state.projectRevision+=1;
    projectLoadingFeature.fail(selection,name,error);
  } finally {clearTimeout(timeout);}
  } finally {releaseReview();}
}

function escapeHtml(value){return String(value??'').replace(/[&<>'"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));}

async function copyPlainText(text){
  try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);else{const input=document.createElement('textarea');input.value=text;document.body.appendChild(input);input.select();document.execCommand('copy');input.remove();}}
  catch(_error){toast('Không thể sao chép vào clipboard');}
}

let pipelineFeature;
const editorFeature=createEditorFeature({api,escapeHtml,positionPopover,saveChapter,saveSourceChapter,state,toast});
const {markdownToHtml,refreshFind,renderMarkdownEditors,runtime:editorRuntime,setEditorValue,updateCounts,updateLineNumbers,value:editorValue,views:editorViews}=editorFeature;
const polishReviewFeature=createPolishReviewFeature({api,state,toast,escapeHtml,editorFeature,reload:async(name,project)=>{if(state.project!==project||state.current!==name)return;await openChapter(name);await loadChapters();}});
const projectMemoryFeature=createProjectMemoryFeature({onGlossarySaved:()=>quality.refresh(),api,copyPlainText,escapeHtml,executePipeline:(...args)=>pipelineFeature.execute(...args),getSetting:key=>settingsFeature.getValue(key),onReviewsChanged:()=>renderChapterList(),markdownToHtml,navigationCounts,prettyName,saveChapter,state,toast});
const {loadCharacters,loadContext,loadPronouns,loadReviews,renderContext,renderWorkspaceReview,requireProject,saveCharacters,saveGlossaryChanges}=projectMemoryFeature;
const aiLogFeature=createAiLogFeature({api,copyPlainText,escapeHtml,getProject:()=>state.project,toast});
const apiKeyFeature=createApiKeyFeature({api,escapeHtml,toast});
const {open:openAiLog,close:closeAiLog}=aiLogFeature;
const sakugaVfxFeature=createSakugaVfxFeature();
const appShellFeature=createAppShellFeature({api,escapeHtml,navigationCounts,onSakugaVfxChange:()=>sakugaVfxFeature.syncState(),openAiLog,refreshEditors:editorFeature.refreshEditors,showView,toast});
const r19Feature=createR19Feature({api,getProject:()=>state.project,getRevision:()=>state.projectRevision,showView,toast});
const bookExportFeature=createBookExportFeature({escapeHtml,getChapters:()=>state.chapters,getProject:()=>state.project,toast});
const chapterImportFeature=createChapterImportFeature({api,escapeHtml,getProject:()=>state.project,loadChapters,openChapter,toast});
const publishingBooksFeature=createPublishingBooksFeature({api,escapeHtml,getProject:()=>state.project,getRevision:()=>state.projectRevision,toast});
const hakoEditFeature=createHakoEditFeature({api,escapeHtml,executePipeline:(...args)=>pipelineFeature.execute(...args),getProject:()=>state.project,getTargets:()=>pipelineFeature.publishingTargets(),toast});
const updateFeature=createUpdateFeature({api,escapeHtml,hasUnsavedChanges:()=>state.dirty||state.sourceDirty||state.characterDirty,toast});
const settingsFeature=createSettingsFeature({api,escapeHtml,refreshUpdate:updateFeature.load,showView,toast});
const sharingFeature=createSharingFeature({api,copyPlainText,escapeHtml,getChapters:()=>state.chapters,getProject:()=>state.project,getRevision:()=>state.projectRevision,openSettings:()=>settingsFeature.openGroup('sharing'),toast});
const quality=createQuality({api,state,toast,escapeHtml,openChapter,showView,editorFeature,
  replaceTerm:hit=>storySearchFeature.replaceTerm(hit)});
pipelineFeature=createPipelineFeature({aiLogFeature,api,editorRuntime,openQuality:quality.open,editorViews,escapeHtml,loadChapters,loadProjects,openChapter,projectMemoryFeature,publishingBooksFeature,saveChapter,selectProject,settingsFeature,showView,state,toast,updateCounts});

function renderChapterList(filter=$('#chapterSearch').value) {
  const query=filter.trim().toLocaleLowerCase('vi');
  const items = state.chapters.filter(item => !query||[item.title,item.id,item.name].some(value=>String(value||'').toLocaleLowerCase('vi').includes(query)));
  const scores=chapterReviewMap(state.reviews);
  const scoreFor=item=>scores.get(item.name.replace(/\.md$/,''))??null;
  if($('#chapterReviewSort').value==='score')items.sort((a,b)=>(scoreFor(a)??Infinity)-(scoreFor(b)??Infinity));
  $('#chapterList').innerHTML = items.length ? items.map(item => `<div class="chapter-row" data-chapter="${escapeHtml(item.name)}"><span class="chapter-row-copy"><strong>${escapeHtml(item.title||item.id)}</strong><small>${escapeHtml(item.id)}</small></span><span class="words">${item.words.toLocaleString('vi-VN')} ${escapeHtml(item.word_unit||'từ')}</span><span class="status ${item.translated?'':'pending'}">${item.translated?'Đã dịch':'Chờ dịch'}</span><span class="chapter-review-cell">${scoreFor(item)===null?'<span class="chapter-unreviewed">Ch&#432;a ch&#7845;m</span>':`<button class="chapter-review-score" type="button" data-chapter-review="${escapeHtml(item.name)}" aria-label="AI review ${scoreFor(item).toFixed(1)}/10: ${escapeHtml(item.title||item.id)}">${scoreFor(item).toFixed(1)}<small>/10</small></button>`}</span><span class="chapter-action">Mở chương →</span></div>`).join('') : '<div class="empty-state"><p>Không tìm thấy chương phù hợp.</p></div>';
}

function renderPopover(filter='') {
  const query=filter.trim().toLocaleLowerCase('vi');
  const items = state.chapters.filter(item => !query||[item.title,item.id,item.name].some(value=>String(value||'').toLocaleLowerCase('vi').includes(query)));
  $('#popoverItems').innerHTML = items.length
    ? items.map(item => `<button class="pop-item chapter-option${item.name===state.current?' current':''}" data-chapter="${escapeHtml(item.name)}" ${item.name===state.current?'aria-current="true"':''}><span class="chapter-option-copy"><strong>${escapeHtml(item.title||item.id)}</strong><small>${escapeHtml(item.id)}</small></span><span class="chapter-option-status ${item.translated?'':'pending'}">${item.translated?'Đã dịch':'Chờ dịch'}</span></button>`).join('')
    : '<div class="chapter-option-empty">Không tìm thấy chương phù hợp.</div>';
}

function focusCurrentChapterInPopover() {
  const current=$('#popoverItems [aria-current="true"]');
  if(current){current.scrollIntoView({block:'center'});current.focus();}
  else $('#popoverSearch').focus();
}

function updateChapterNavigation() {
  const index=state.chapters.findIndex(item=>item.name===state.current);
  $('#previousChapter').disabled=index<=0;
  $('#nextChapter').disabled=index<0||index>=state.chapters.length-1;
}

function openAdjacentChapter(offset) {
  const index=state.chapters.findIndex(item=>item.name===state.current);
  const chapter=state.chapters[index+offset];
  if(chapter)openChapter(chapter.name);
}

async function openChapter(name,project=state.project,revision=state.projectRevision,{strict=false}={}) {
  const releaseReview=polishReviewFeature.freeze();
  try {
  if(polishReviewFeature.busy||!await polishReviewFeature.flush())return false;
  if(!editorFeature.confirmDiscardSource())return false;
  if (state.dirty) await saveChapter();
  if (state.dirty) return false;
  const request=state.chapterRequest=(state.chapterRequest||0)+1;
  try {
    const chapter = await api('/api/chapter/' + encodeURIComponent(name) + '?project=' + encodeURIComponent(project));
    if(state.project!==project||state.projectRevision!==revision||request!==state.chapterRequest)return false;
    state.current = name; state.dirty = false;
    const currentItem=state.chapters.find(item=>item.name===name);
    $('#currentChapter').textContent = currentItem?.title||prettyName(name);
    renderPopover(); updateChapterNavigation();
    setEditorValue('source',chapter.raw);
    editorFeature.lockSource();
    setEditorValue('target',chapter.translated);
    state.savedTarget=editorValue('target');
    state.currentImages=chapter.images||[]; state.imageUrls={...(state.imageUrls||{}),...(chapter.image_urls||{})}; renderMarkdownEditors();
    updateCounts(); updateLineNumbers('source'); updateLineNumbers('target'); refreshFind('source'); refreshFind('target'); setSaveState('Đã đồng bộ'); renderWorkspaceReview();
    $('#chapterPopover').classList.remove('open'); showView('workspace');
    polishReviewFeature.open(chapter.polish_review||null);
    quality.refresh();
    return true;
  } catch (error) { if(state.project!==project||state.projectRevision!==revision)return false;if(strict)throw error;toast(error.message); }
  } finally {releaseReview();}
}

async function createProject() {
  const name=$('#newProjectName').value.trim(), volume=$('#newProjectVolume').value, segmentLimit=Number($('#newProjectSegmentLimit').value), file=$('#newProjectFile').files[0], button=$('#confirmNewProject');
  if(!name)return toast('Hãy nhập tên truyện');
  if(name.length>60)return toast('Tên truyện quá dài; tối đa 60 ký tự');
  if(state.projects.some(project=>project.toLocaleLowerCase('vi')===name.toLocaleLowerCase('vi')))return toast(`Truyện “${name}” đã tồn tại`);
  if(!/^[\p{L}\p{N}_ .-]+$/u.test(name)||/[ .]$/.test(name))return toast('Tên truyện chứa ký tự không hợp lệ');
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))return toast('Tên truyện trùng với tên hệ thống Windows');
  if(!file)return toast('Hãy chọn file EPUB hoặc TXT');
  const format=file.name.toLowerCase().endsWith('.epub')?'epub':file.name.toLowerCase().endsWith('.txt')?'txt':'';
  if(!format)return toast('File phải có định dạng EPUB hoặc TXT');
  if(!Number.isInteger(segmentLimit)||segmentLimit<500||segmentLimit>50000)return toast('Giới hạn segment phải từ 500 đến 50.000');
  const splitMethod=format==='txt'?$('#newProjectSplitMethod').value:'auto';
  button.disabled=true; $('#cancelNewProject').disabled=true; button.textContent=splitMethod==='ai'?'AI đang đọc và tách TXT…':`Đang tách ${format.toUpperCase()}…`;
  try {
    const query=new URLSearchParams({name,volume,format,segment_limit:String(segmentLimit),split_method:splitMethod});
    const result=await api('/api/projects?'+query,{method:'POST',headers:{'Content-Type':format==='epub'?'application/epub+zip':'text/plain;charset=utf-8'},body:file});
    $('#newProjectModal').classList.remove('open');
    await loadProjects(); await selectProject(result.project);
    toast(`Đã tạo ${result.chapters} chương · ${result.segments} segment`);
  } catch(error){toast(error.message);} finally {button.disabled=false;$('#cancelNewProject').disabled=false;button.textContent='Tạo và tách truyện';}
}

async function saveSourceChapter() {
  if (!state.current) return toast('Hãy chọn một chương trước');
  if (!state.sourceEditing || state.sourceSaving) return;
  const project = state.project, name = state.current, content = editorValue('source');
  state.sourceSaving = true;
  editorFeature.updateSourceEditUi();
  setSaveState('Đang lưu bản gốc…');
  try {
    const res = await api('/api/chapter/' + encodeURIComponent(name) + '?project=' + encodeURIComponent(project), {
      method: 'POST',
      body: JSON.stringify({ raw: content }),
    });
    if (state.project !== project || state.current !== name) return;
    state.sourceEditing = false;
    state.sourceDirty = false;
    state.sourceSaving = false;
    setEditorValue('source', res.raw);
    editorFeature.lockSource();
    state.currentImages = res.images || state.currentImages;
    renderMarkdownEditors();
    updateCounts();
    updateLineNumbers('source');
    refreshFind('source');
    setSaveState(state.dirty ? 'Chưa lưu' : 'Đã đồng bộ');
    quality.refresh();
    toast(res.has_translation
      ? 'Đã lưu và chuẩn hoá bản gốc (bản dịch hiện tại giữ nguyên)'
      : 'Đã lưu và chuẩn hoá bản gốc');
    await loadChapters();
  } catch (error) {
    if (state.project === project && state.current === name) {
      state.sourceSaving = false;
      editorFeature.updateSourceEditUi();
      setSaveState(state.dirty ? 'Chưa lưu' : 'Đã đồng bộ');
    }
    toast(error.message);
  }
}

async function saveChapter(autosave=false) {
  if(polishReviewFeature.active)return polishReviewFeature.flush();
  if (!state.current) return toast('Hãy chọn một chương trước');
  const project=state.project,name=state.current,content=editorValue('target');
  setSaveState('Đang lưu…');
  try {
    await api('/api/chapter/' + encodeURIComponent(name) + '?project=' + encodeURIComponent(project), {method:'POST', body:JSON.stringify({translated:content,autosave:autosave===true,expected:state.savedTarget})});
    if(state.project!==project||state.current!==name)return;
    state.savedTarget=content;readerSync.schedule();
    if(editorValue('target')!==content){state.dirty=true;setSaveState('Chưa lưu thay đổi mới');return;}
    quality.refresh();
    state.dirty = false; setSaveState('Đã đồng bộ'); toast('Đã lưu bản dịch'); await loadChapters();
  } catch (error) { setSaveState('Lưu thất bại'); toast(error.message); }
}

function showView(name) {
  const viewMeta=appShellFeature.getView(name);
  if(!viewMeta||!$('#' + name + 'View'))return;
  $$('.view').forEach(x => x.classList.remove('active'));
  $$('.nav-item').forEach(x => x.classList.toggle('active', x.dataset.view === name));
  $('#' + name + 'View').classList.add('active');
  if(name==='devices')readerSync.showDevices?.();
  $('#viewEyebrow').textContent = viewMeta[0]; $('#viewTitle').textContent = viewMeta[1];
  $('#saveButton').style.display = name === 'workspace' ? '' : 'none';
  $('#retranslateButton').style.display = name === 'workspace' ? '' : 'none';
  $('#historyButton').style.display = name === 'workspace' ? '' : 'none';
  $('#polishButton').style.display = name === 'workspace' ? '' : 'none';
  if ($('#topActionsSep')) $('#topActionsSep').style.display = name === 'workspace' ? '' : 'none';
  if ($('#saveState')) $('#saveState').style.display = name === 'workspace' ? '' : 'none';
  $('#sidebar').classList.remove('open');
  appShellFeature.renderNavigation();
  if(name==='library'){
    $('#projectPopover').classList.remove('open');
    libraryFeature.load();
  }
}

function filterHelp(query='') {
  const normalized=String(query).trim().toLocaleLowerCase('vi');
  let visible=0;
  $$('[data-help-topic]').forEach(article=>{
    const content=`${article.dataset.helpSearch||''} ${article.textContent}`.toLocaleLowerCase('vi');
    const matches=!normalized||content.includes(normalized);
    article.hidden=!matches;
    visible+=matches?1:0;
  });
  $$('[data-help-topic-button]').forEach(button=>{
    const article=$(`#help-${button.dataset.helpTopicButton}`);
    button.hidden=Boolean(normalized)&&Boolean(article?.hidden);
  });
  $('#helpEmpty').classList.toggle('open',visible===0);
}

function openHelpTopic(key) {
  const target=$(`#help-${key}`);
  if(!target)return;
  $$('[data-help-topic-button]').forEach(button=>{
    const active=button.dataset.helpTopicButton===key;
    button.classList.toggle('active',active);
    button.setAttribute('aria-current',active?'true':'false');
  });
  target.scrollIntoView({block:'start'});
}

function handleHelpAction(action) {
  if(action==='add-project'){
    $('#newProjectModal').classList.add('open');
    requestAnimationFrame(()=>$('#newProjectName').focus());
    return;
  }
  const settingsMap={
    'general-settings':'general',
    'pipeline-settings':'pipeline',
    'import-settings':'import',
    'gemini-web-settings':'gemini-web',
    'gemini-settings':'gemini-api',
    'publishing-settings':'publishing',
    'sharing-settings':'sharing',
  };
  if(settingsMap[action]){
    settingsFeature.openGroup(settingsMap[action]);
    return;
  }
  const group={translation:'translation',manual:'translation',quality:'quality',publishing:'publishing'}[action];
  if(!group)return;
  pipelineFeature.selectGroup(group);
  showView('pipeline');
  if(action==='manual')requestAnimationFrame(()=>document.querySelector('[data-run="manual"]')?.focus());
}

function prettyName(name) { const m=name.match(/c(\d+)/i); return m ? `Chương ${Number(m[1])} · ${name}` : name; }
function setSaveState(text) { $('#saveState span').textContent = text; }
function toast(message) { const el=$('#toast'); el.textContent=message; el.classList.add('show'); sakugaVfxFeature.celebrateToast(el,message); clearTimeout(el._timer); el._timer=setTimeout(()=>el.classList.remove('show'),2400); }

function positionPopover(popover, anchor) {
  if(!popover.classList.contains('open'))return;
  const box=anchor.getBoundingClientRect(), width=popover.offsetWidth||340, height=popover.offsetHeight||420, gap=7;
  const left=Math.max(12,Math.min(box.left,innerWidth-width-12));
  const below=box.bottom+gap, above=box.top-height-gap;
  const top=below+height<=innerHeight-12?below:Math.max(12,above);
  popover.style.left=left+'px'; popover.style.top=top+'px';
}

function togglePopover(popover, anchor) {
  const opening=!popover.classList.contains('open');
  $$('.popover.open').forEach(item=>item.classList.remove('open'));
  if(opening){popover.classList.add('open');positionPopover(popover,anchor);}
}

function repositionPopovers() {
  positionPopover($('#chapterPopover'),$('#chapterSelect'));
  positionPopover($('#projectPopover'),$('#projectSelect'));
}

document.addEventListener('click', (event) => {
  const featureAction=event.target.closest('[data-feature-action]');if(featureAction?.dataset.featureAction==='ai-log')openAiLog();
  const view=event.target.closest('[data-view]'); if(view) showView(view.dataset.view);
  const helpView=event.target.closest('[data-help-view]'); if(helpView) showView(helpView.dataset.helpView);
  const helpAction=event.target.closest('[data-help-action]'); if(helpAction) handleHelpAction(helpAction.dataset.helpAction);
  const review=event.target.closest('[data-chapter-review]');
  if(review){openChapter(review.dataset.chapterReview).then(opened=>{if(opened)quality.showAI();});return;}
  const chapter=event.target.closest('[data-chapter]'); if(chapter) openChapter(chapter.dataset.chapter);
  const project=event.target.closest('[data-project]'); if(project) selectProject(project.dataset.project);
  pipelineFeature.handleDocumentClick(event);
  if(projectMemoryFeature.handleDocumentClick(event))return;
  if(!event.target.closest('.popover,#chapterSelect,#projectSelect'))$$('.popover.open').forEach(item=>item.classList.remove('open'));
});
$('#chapterSelect').onclick = () => { togglePopover($('#chapterPopover'),$('#chapterSelect')); if($('#chapterPopover').classList.contains('open'))requestAnimationFrame(focusCurrentChapterInPopover); };
$('#previousChapter').onclick=()=>openAdjacentChapter(-1);
$('#nextChapter').onclick=()=>openAdjacentChapter(1);
$('#projectSelect').onclick = () => togglePopover($('#projectPopover'),$('#projectSelect'));
$('#addProjectButton').onclick=()=>$('#newProjectModal').classList.add('open');
$('#cancelNewProject').onclick=()=>$('#newProjectModal').classList.remove('open');
$('#confirmNewProject').onclick=createProject;
chapterImportFeature.bind();
const libraryFeature=createLibraryFeature({api,escapeHtml,state,renderProjectPicker,selectProject,showView,toast});
libraryFeature.bind();
$('#helpSearch').oninput=event=>filterHelp(event.target.value);
$$('[data-help-topic-button]').forEach(button=>button.onclick=()=>openHelpTopic(button.dataset.helpTopicButton));
$('#chapterReviewSort').onchange=()=>renderChapterList();
$('#chapterSearch').oninput = e => renderChapterList(e.target.value);
bookExportFeature.bind();
sharingFeature.bind();
$('#popoverSearch').oninput = e => renderPopover(e.target.value);
bindImageShelf({api,state,toast,openChapter,editorFeature,showView});
projectMemoryFeature.bind();
editorFeature.bind();
const readerSync=createReaderSync({api,state,toast,openChapter,loadChapters,openSettings:()=>settingsFeature.openGroup('reader')});
const storySearchFeature=createStorySearchFeature({api,escapeHtml,state,saveChapter,openChapter,loadChapters,showView,editorFeature,toast});
storySearchFeature.bind();
document.addEventListener('keydown',event=>{
  if(state.projectLoading){if((event.ctrlKey||event.metaKey)&&['s','f'].includes(event.key.toLowerCase()))event.preventDefault();return;}
  if(event.key==='Escape'){
    editorFeature.closeSelectionTranslation();
    closeAiLog();
    projectMemoryFeature.closeCharacterModals();
    if($('#whatsNewModal').classList.contains('open'))updateFeature.closeWhatsNew();
  }
  if(r19Feature.handleShortcut(event))return;
  editorFeature.handleShortcut(event);
});
$('#saveButton').onclick=()=>polishReviewFeature.active?polishReviewFeature.accept():saveChapter();
bindHistory({api,state,toast,editorViews,editorValue,review:polishReviewFeature});
$('#polishButton').onclick=pipelineFeature.startPolish;
$('#retranslateButton').onclick=()=>{if(!state.current)return toast('Hãy chọn một chương trước');$('#retranslateChapter').textContent=prettyName(state.current)+' · Bản cũ sẽ được giữ nếu dịch lỗi.';$('#retranslateModal').classList.add('open');};
$('#cancelRetranslate').onclick=()=>$('#retranslateModal').classList.remove('open');
$('#confirmRetranslate').onclick=pipelineFeature.startRetranslate;
appShellFeature.bind();
sakugaVfxFeature.bind();
aiLogFeature.bind();
r19Feature.bind();
pipelineFeature.bind();
$('#runCharacterAnalysis').onclick=()=>pipelineFeature.configureTask('characters');
$('#emptyRunCharacterAnalysis').onclick=()=>pipelineFeature.configureTask('characters');
settingsFeature.bind();
updateFeature.bind();
apiKeyFeature.bind();
publishingBooksFeature.bind();
hakoEditFeature.bind();
$('#openHakoSettings').onclick=()=>settingsFeature.openGroup('publishing');
window.addEventListener('beforeunload', e=>{if(state.dirty||state.sourceDirty||state.characterDirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('resize',()=>{repositionPopovers();updateLineNumbers('source');updateLineNumbers('target');});
window.addEventListener('scroll',repositionPopovers,true);
editorFeature.setEditorMode('source-text');
updateLineNumbers('source'); updateLineNumbers('target');
editorFeature.init();
editorFeature.setWorkspaceMode(window.matchMedia('(max-width:560px)').matches?(localStorage.getItem('mobileWorkspaceMode')||'target'):'split',false);
appShellFeature.load();appShellFeature.renderThemes();pipelineFeature.init();pipelineFeature.bootstrap();settingsFeature.load();apiKeyFeature.load();updateFeature.load().then(updateFeature.autoCheck);updateFeature.loadWhatsNew();settingsFeature.loadLanStatus();
