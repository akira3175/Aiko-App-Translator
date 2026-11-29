import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSettingsFeature } from '../web/features/settings.js';
import { createChapterImportFeature } from '../web/features/chapter-import.js';

const items=JSON.parse(readFileSync(0,'utf8'));
const elements=new Map();
const element=selector=>{
  if(!elements.has(selector))elements.set(selector,{
    value:'',innerHTML:'',textContent:'',disabled:false,files:[],style:{},dataset:{},
    closest(){return null;},
    classList:{add(){},remove(){},toggle(){}},
  });
  return elements.get(selector);
};
let controls=[];
globalThis.document={querySelector:element,querySelectorAll:selector=>selector==='[data-python-setting]'?controls:[]};
const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const notices=[];
let saved;
const settings=createSettingsFeature({
  api:async(url,options)=>{
    if(options?.method==='POST'){saved=JSON.parse(options.body).values;return {items};}
    return {items};
  },escapeHtml,refreshUpdate:async()=>{},showView(){},toast:message=>notices.push(message),
});
settings.render(items);
assert.match(element('#settingsTabs').innerHTML,/Chung/);
assert.match(element('#settingsTabs').innerHTML,/Quy trình &amp; Nhập truyện/);
assert.match(element('#settingsTabs').innerHTML,/Nguồn AI/);
assert.match(element('#settingsTabs').innerHTML,/Xuất bản &amp; Chia sẻ/);
assert.match(element('#settingsTabs').innerHTML,/Quy trình dịch/);
assert.match(element('#settingsTabs').innerHTML,/Nhập truyện/);
assert.match(element('#settingsTabs').innerHTML,/ui-icon-chevron/);
assert.doesNotMatch(element('#settingsTabs').innerHTML,/Google AI Studio Web/);
assert.match(element('#pythonSettingsFields').innerHTML,/data-open-engine-group=/);
settings.openGroup('import');
assert.doesNotMatch(element('#settingsTabs').innerHTML,/data-settings-back/);
assert.match(element('#settingsTabs').innerHTML,/Nhập truyện/);
assert.match(element('#settingsTabs').innerHTML,/Quy trình dịch/);
assert.match(element('#pythonSettingsFields').innerHTML,/pipeline_import_model/);
assert.match(element('#pythonSettingsFields').innerHTML,/data-pipeline-stage="import" open/);
assert.match(element('#pythonSettingsFields').innerHTML,/data-open-engine-group=/);
assert.doesNotMatch(element('#pythonSettingsFields').innerHTML,/data-pipeline-stage="translate"/);
controls=[{dataset:{pythonSetting:'pipeline_import_provider'},value:'openai-api'},
  {dataset:{pythonSetting:'pipeline_import_model'},value:'chosen-model'},
  {dataset:{pythonSetting:'pipeline_import_thinking'},value:'high'}];
settings.bind();
await element('#savePythonSettings').onclick();
assert.equal(saved.pipeline_import_model,'chosen-model');
assert.equal(saved.pipeline_import_provider,'openai-api');
items.find(item=>item.key==='pipeline_import_provider').value='openai-api';
settings.openGroup('gpt-api');
assert.match(element('#settingsTabs').innerHTML,/OpenAI API/);
assert.match(element('#settingsTabs').innerHTML,/in-use-dot/);
assert.doesNotMatch(element('#settingsTabs').innerHTML,/data-settings-tab="import"/);
assert.doesNotMatch(element('#settingsTabs').innerHTML,/Quy trình dịch/);
assert.match(element('#settingsTabs').innerHTML,/Chung/);
assert.match(element('#settingsTabs').innerHTML,/Quy trình &amp; Nhập truyện/);
assert.equal(element('#settingsEngineUsage').hidden,false);
assert.match(element('#settingsEngineUsage').innerHTML,/Tách TXT/);
settings.openGroup('general');
assert.doesNotMatch(element('#settingsTabs').innerHTML,/OpenAI API/);
assert.doesNotMatch(element('#settingsTabs').innerHTML,/data-settings-tab="import"/);
assert.match(element('#settingsTabs').innerHTML,/data-settings-section="engines"/);
assert.equal(element('#settingsEngineUsage').hidden,true);
controls=[];

let request,fail=false;
const feature=createChapterImportFeature({
  api:async(url,options)=>{
    request={url,options};
    assert.equal(element('#analyzeChapterImport').disabled,true);
    assert.equal(element('#cancelChapterImport').disabled,true);
    if(fail)throw Error('AI lỗi thử nghiệm');
    return {source_from:0,source_to:0,target_volume:1,target_start:0,anchors:0,
      chapters:[{source_index:0,title:'Chương <một>',selected:true,source_line:12,end_line:50,
        characters:300,excerpt:'Nội dung <gốc>',warning:'Kiểm tra'}]};
  },escapeHtml,getProject:()=> 'Demo',loadChapters:async()=>{},openChapter:async()=>{},
  toast:message=>notices.push(message),
});
feature.bind();
element('#chapterImportFile').files=[{name:'sample.txt'}];
element('#chapterImportSegmentLimit').value='5000';
element('#chapterImportSplitMethod').value='ai';
await element('#analyzeChapterImport').onclick();
assert.equal(new URL(request.url,'http://localhost').searchParams.get('split_method'),'ai');
assert.match(element('#chapterImportRows').innerHTML,/Dòng 12–50/);
assert.match(element('#chapterImportRows').innerHTML,/Nội dung &lt;gốc>/);
assert.equal(element('#cancelChapterImport').disabled,false);
element('#chapterImportFile').files=[{name:'sample.epub'}];
await element('#analyzeChapterImport').onclick();
assert.equal(new URL(request.url,'http://localhost').searchParams.get('split_method'),'auto');
fail=true;
await element('#analyzeChapterImport').onclick();
assert.equal(element('#analyzeChapterImport').disabled,false);
assert.equal(element('#cancelChapterImport').disabled,false);
assert.ok(notices.includes('AI lỗi thử nghiệm'));
console.log('ai-import-ui-ok');
