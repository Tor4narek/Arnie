const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync('skynet-mascot-extension/content.js','utf8');
function setup(){const fields={'#order-phone':{value:'',dispatchEvent(){}},'#order-address':{value:'',dispatchEvent(){}}};const ctx={capturedPhone:'',capturedAddress:'',autoPhone:'',autoAddress:'',fieldVersions:{phone:0,address:0},test:{hidden:true},tq:k=>fields[k],Event:class{},formatPhone:s=>s.replace(/\D/g,''),showAddressForm(){ctx.test.hidden=false;ctx.applyCapturedData()}};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function spokenPhoneDigits('),source.indexOf('  function parseSmsCode(')),ctx);return {ctx,fields}}
test('recognized speech fills address and phone, including incremental transcript',()=>{const {ctx,fields}=setup();ctx.prefillFromMessage('бульвар Новаторов, дом 56');assert.equal(fields['#order-address'].value,'бульвар Новаторов, дом 56');ctx.prefillFromMessage('телефон восемь девять один один восемь один один семь четыре пять пять');assert.equal(fields['#order-phone'].value,'89118117455');});
test('street type after name also fills the form',()=>{const {ctx,fields}=setup();ctx.prefillFromMessage('Новаторов бульвар 56');assert.equal(fields['#order-address'].value,'Новаторов бульвар 56')});
test('grouped spoken phone is written to the actual form field',()=>{const {ctx,fields}=setup();ctx.prefillFromMessage('у меня телефон плюс семь девятьсот одиннадцать восемьсот одиннадцать семьдесят четыре пятьдесят пять');assert.equal(fields['#order-phone'].value,'79118117455')});
test('partial recognition of a suffix preserves the full number until the utterance ends',()=>{
 const {ctx,fields}=setup();
 ctx.prefillFromMessage('телефон 79990007355');
 ctx.prefillFromMessage('телефон 7455');
 assert.equal(fields['#order-phone'].value,'79990007355');
});

test('intermediate speech hypotheses only update the transcript, then the full utterance is sent once',()=>{
 const heard=[],sent=[];
 const c=vm.createContext({
  activeRequestId:null,workflowSpeechId:null,awaitingSpeech:true,discardAudioInput:false,recording:null,
  partial:'',recognized:[],liveTranscript:null,voiceMode:true,tq:()=>({hidden:true}),
  showLiveTranscript:text=>heard.push(text),
  prefillFromMessage:()=>assert.fail('partial recognition must not update the form'),
  send:(text,voice)=>sent.push({text,voice}),
 });
 vm.runInContext(source.slice(source.indexOf('  function handleEvent('),source.indexOf('  async function send(')),c);
 c.handleEvent({type:'transcript.partial',text:'телефон плюс семь девятьсот одиннадцать восемьсот одиннадцать семьдесят четыре пятьдесят'});
 c.handleEvent({type:'transcript.final',text:'телефон плюс семь девятьсот одиннадцать восемьсот одиннадцать семьдесят четыре пятьдесят пять'});
 c.handleEvent({type:'audio.input.ended'});
 assert.equal(heard.length,2);
 assert.equal(sent.length,1);
 assert.ok(sent[0].text.endsWith('пятьдесят пять'));
});

