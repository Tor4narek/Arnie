const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync('skynet-mascot-extension/content.js','utf8');
test('voice mode uses one stop control and restores text controls',()=>{
 const start=source.indexOf('  function updateVoiceControls('),end=source.indexOf('  function exitVoice(',start);assert.ok(start>=0&&end>start);
 const elements={'.mic':{hidden:false},'.send':{setAttribute(k,v){this[k]=v},textContent:''}},input={disabled:false,placeholder:''};
 const c=vm.createContext({q:k=>elements[k],input,chrome:{runtime:{getURL:path=>path}}});vm.runInContext(source.slice(start,end),c);
 c.updateVoiceControls(true);assert.equal(elements['.mic'].hidden,true);assert.equal(elements['.send']['aria-label'],'Завершить голосовой режим');assert.equal(input.disabled,true);
 c.updateVoiceControls(false);assert.equal(elements['.mic'].hidden,false);assert.equal(elements['.send']['aria-label'],'Отправить');assert.equal(input.disabled,false);
});
test('partial recognition updates a single temporary user bubble',()=>{
 const start=source.indexOf('  function showLiveTranscript('),end=source.indexOf('  function connect(',start);assert.ok(start>=0&&end>start);
 const nodes=[];const c=vm.createContext({liveTranscript:null,message(){const el={textContent:'',scrollIntoView(){}};nodes.push(el);return el}});vm.runInContext(source.slice(start,end),c);
 c.showLiveTranscript('Привет');c.showLiveTranscript('Привет мир');assert.equal(nodes.length,1);assert.equal(nodes[0].textContent,'Привет мир');
});


