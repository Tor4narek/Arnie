const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('skynet-mascot-extension/content.js','utf8');
function environment() {
  const elements={};
  for(const name of ['#order-phone','#order-house','#order-code','#order-flat','#order-address','.code-area','.verify-code','.create-order']) elements[name]={value:'',hidden:false,onclick:null};
  elements['#order-phone'].value='8 (999) 123-45-67'; elements['#order-house'].value='42'; elements['#order-code'].value='123456';
  const calls=[]; const context={tq:n=>elements[n], status:{textContent:''},selectedPhone:'9991234567',verifiedPhone:null,smsVerificationInFlight:false,orderConsent:'42:9991234567',houseSelect:elements['#order-house'],phoneDigits:()=> '9991234567',api:async()=>({data:{result:'verified'}}),updateButton(){},message(){},calls};
  elements['.create-order'].onclick=async()=>{calls.push('create')};
  vm.createContext(context);return {elements,context,calls};
}
test('normalize valid Russian phone formats and reject extra text',()=>{
 const c=vm.createContext({}); const start=source.indexOf('  function formatPhone('); const end=source.indexOf('  async function api(',start);
 assert.ok(start>=0,'formatPhone must exist'); vm.runInContext(source.slice(start,end),c);
 assert.equal(c.formatPhone('8 (999) 123-45-67'),'+7 (999) 123-45-67');
 assert.equal(c.formatPhone('9991234567'),'+7 (999) 123-45-67');
 assert.equal(c.formatPhone('+7 999 123 45 67'),'+7 (999) 123-45-67');
 assert.equal(c.formatPhone('номер 89991234567'),null);
 assert.equal(c.formatPhone('+7 999 123'),null);
});
test('successful SMS verification submits a previously confirmed order',async()=>{
 const {context,calls}=environment();const start=source.indexOf("  tq('.verify-code').onclick="); const end=source.indexOf("  tq('.create-order').onclick=",start);vm.runInContext(source.slice(start,end),context);
 await context.tq('.verify-code').onclick(); assert.deepEqual(calls,['create']);
});
test('successful SMS verification does not create an unconfirmed order',async()=>{
 const {context,calls}=environment();context.orderConsent=null;const start=source.indexOf("  tq('.verify-code').onclick="); const end=source.indexOf("  tq('.create-order').onclick=",start);vm.runInContext(source.slice(start,end),context);
 await context.tq('.verify-code').onclick(); assert.deepEqual(calls,[]);
});
function fullFlow({sms=true,order={order_temp_ident:'temporary',order_id:1}}={}) {
 const {context,elements}=environment(); const requests=[],replies=[];
 elements['.send-code']={onclick:null};elements['.code-area'].hidden=true;context.showSmsPrompt=()=>{elements['.code-area'].hidden=false}; elements['.order-result']={hidden:true,textContent:''};
 context.sessionCall=async()=>({claimed:true});context.savePatch=()=>{};context.test={hidden:false};context.message=text=>replies.push(text);context.input={value:''};context.suggestions={hidden:true};
 context.orderStatus='not_created';context.orderInFlight=false;context.smsRequestInFlight=false;context.tariffStatus='not_requested';context.announcedConsent='42:9991234567';context.orderConsent=null;context.verifiedPhone=null;context.selectedPhone=null;context.result=elements['.order-result'];context.windowTariffs=records=>{ context.receivedTariffs=records;context.tariffStatus='received' };
 context.saveProgress=async()=>{};context.fieldVersions={address:0,phone:0};context.rejectedDetails=null;context.setState=()=>{};context.workflowReply=async text=>replies.push(text);
 context.api=async(path,method,payload)=>{requests.push({path,method,payload});
   if(path.endsWith('/status'))return {data:{status:sms?'new':'verified'}};
   if(path.endsWith('/verify'))return {data:{result:payload?.code?'verified':'sent'}};
   if(path==='/orders')return order;
   if(path.endsWith('/tarifs'))return {data:{one:{id:1}}};
   throw Error('unexpected request '+path);
 };
 context.fetch=async()=>({ok:true,json:async()=>[]});
 const start=source.indexOf('  function detailsConfirmationKey('),end=source.indexOf('  function formatPhone(',start);vm.runInContext(source.slice(start,end),context);
 vm.runInContext(source.slice(source.indexOf('  function spokenPhoneDigits('),source.indexOf('  function prefillFromMessage(')),context);
 const begin=source.indexOf("  tq('.send-code').onclick="),finish=source.indexOf('  // Панель для ручной проверки',begin);vm.runInContext(source.slice(begin,finish),context);
 return {context,elements,requests,replies,confirmation:async (route='confirm_details')=>{
   const request={id:'form',confirmation:context.detailsConfirmationKey(),...context.fieldVersions};
   await context.resolveInterpretedDetails(request,'form',route);
 }};
}
test('confirmation, typed SMS and order submission reach SkyNet once',async()=>{
 const {context,elements,requests,confirmation}=fullFlow();
 await confirmation();
 assert.equal(requests.filter(r=>r.path==='/orders').length,0);
 assert.equal(elements['.code-area'].hidden,false);
 elements['#order-code'].value='123456'; await elements['.verify-code'].onclick();
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
 assert.equal(requests.find(r=>r.path==='/orders').payload.home_id,42);
 assert.equal(requests.find(r=>r.path==='/orders').payload.phones[0],'9991234567');
 assert.equal(requests.some(r=>r.path==='/orders/temporary/tarifs'),true);
});
test('typing the sixth SMS digit completes the local flow even if the button is clicked too',async()=>{
 const {context,elements,requests,confirmation}=fullFlow();
 await confirmation();
 const field=elements['#order-code'];
 field.value='12345';
 field.oninput();
 assert.equal(requests.filter(r=>r.payload?.code).length,0);
 field.value='123456';
 field.oninput();
 await elements['.verify-code'].onclick();
 assert.equal(await context.handleOrderMessage('я ввел код'),true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(requests.filter(r=>r.payload?.code).length,1);
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
 assert.equal(requests.filter(r=>r.path.endsWith('/tarifs')).length,1);
 assert.equal(context.receivedTariffs[0].id,1);
});
test('confirmed order submits when phone already verified',async()=>{
 const {context,requests,confirmation}=fullFlow({sms:false}); await confirmation();
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
});
test('apartment is sent with the created order before loading tariffs',async()=>{
 const {context,elements,requests,confirmation}=fullFlow({sms:false});
 elements['#order-flat'].value='214';
 const original=context.api;
 context.api=async(path,method,payload)=>{
   if(method==='PATCH'){requests.push({path,method,payload});return {}}
   return original(path,method,payload);
 };
 await confirmation();
 const patch=requests.find(r=>r.method==='PATCH');
 assert.equal(patch.path,'/orders/temporary');
 assert.equal(patch.payload.flat,'214');
 assert.ok(requests.indexOf(patch)<requests.findIndex(r=>r.path.endsWith('/tarifs')));
});
test('an existing order without a token reports once and never sends a second order or tariff request',async()=>{
 const {context,requests,replies,confirmation}=fullFlow({sms:false,order:{order_exists:true,order_id:7}});
 await confirmation();
 await confirmation();
 assert.equal(context.orderStatus,'existing');
 assert.equal(context.tariffStatus,'not_requested');
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
 assert.equal(requests.filter(r=>r.path.endsWith('/tarifs')).length,0);
 assert.deepEqual(replies,['В SkyNet уже есть заявка. Открыть тарифы по ней сейчас не удалось.']);
});
test('an existing order with a returned token loads tariffs via that token',async()=>{
 const {context,requests,confirmation}=fullFlow({sms:false,order:{order_exists:true,order_temp_ident:'existing-token'}});
 await confirmation();
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
 assert.equal(requests.filter(r=>r.path==='/orders/existing-token/tarifs').length,1);
 assert.equal(context.tariffStatus,'received');
 assert.match(context.status.textContent,/Найдена существующая заявка/);
});
test('incorrect SMS never submits the order',async()=>{
 const {context,elements,requests,confirmation}=fullFlow(); await confirmation();
 context.api=async(path)=>path.endsWith('/verify')?{data:{result:'invalid'}}:null;
 elements['#order-code'].value='123456';await elements['.verify-code'].onclick();
 assert.equal(requests.filter(r=>r.path==='/orders').length,0);
});
test('unrecognized SMS speech is handled locally without requesting a new order',async()=>{
 const {context,requests,confirmation}=fullFlow();await confirmation();
 vm.runInContext(source.slice(source.indexOf('  function parseSmsCode('),source.indexOf('  async function handleOrderMessage(')),context);
 const before=requests.length;
 assert.equal(await context.handleOrderMessage('код один два'),true);
 assert.equal(requests.length,before);
 assert.match(context.status.textContent,/шесть цифр/);
});
test('bare подтверждаю accepts only the currently displayed order summary',async()=>{
 const {context,requests,confirmation}=fullFlow();await confirmation();
 assert.equal(requests.some(r=>r.path.endsWith('/status')),true);
});
test('bare подтверждаю does not accept an outdated summary',async()=>{
 const {context,requests,confirmation}=fullFlow();context.announcedConsent='42:9990000000';await confirmation();
 assert.equal(requests.length,0);
});
test('bare confirmation and spoken SMS create exactly one order',async()=>{
 const {context,requests,confirmation}=fullFlow();const start=source.indexOf('  function parseSmsCode('),end=source.indexOf('  async function handleOrderMessage(',start);vm.runInContext(source.slice(start,end),context);
 await confirmation();
 assert.equal(context.selectedPhone,'9991234567');assert.equal(requests.some(r=>r.path.endsWith('/verify')&&!r.payload?.code),true);
 await context.handleOrderMessage('код один два три четыре пять шесть');
 assert.equal(requests.filter(r=>r.path.endsWith('/verify')&&r.payload?.code==='123456').length,1);
 assert.equal(requests.filter(r=>r.path==='/orders').length,1);
});

test('mixed spoken confirmation goes to interpretation, then starts SMS once for the same form',async()=>{
 const {context,elements,requests,confirmation}=fullFlow();
 const text='говори ка передай да все верно давай погнали мне тарифчик самый вкусный';
 assert.equal(await context.handleOrderMessage(text),false);
 assert.equal(requests.length,0);
 const request={id:'speech',confirmation:context.detailsConfirmationKey(),address:0,phone:0,voice:true};
 await context.resolveInterpretedDetails(request,'wrong-turn','confirm_details');
 assert.equal(requests.length,0);
 await Promise.all([context.resolveInterpretedDetails(request,'speech','confirm_details'),context.resolveInterpretedDetails(request,'speech','confirm_details')]);
 assert.deepEqual(requests.map(r=>r.path.split('/').at(-1)),['status','verify']);
 assert.equal(elements['.code-area'].hidden,false);
 assert.equal(requests.some(r=>r.path==='/orders'),false);
});

test('semantic confirmation cannot submit changed or stale details',async()=>{
 const {context,requests,confirmation}=fullFlow();
 const request={id:'old',confirmation:context.detailsConfirmationKey(),address:0,phone:0};
 context.fieldVersions.phone++;
 await context.resolveInterpretedDetails(request,'old','confirm_details');
 assert.equal(requests.length,0);
});

test('a spoken suffix updates only four digits and requires fresh confirmation',async()=>{
 const {context,elements,requests,confirmation}=fullFlow();
 const phone=elements['#order-phone'];
 phone.value='+7 (900) 123-73-55';
 context.announcedConsent='42:9001237355';
 context.Event=class {};
 vm.runInContext(source.slice(source.indexOf('  function formatPhone('),source.indexOf('  async function api(')),context);
 phone.dispatchEvent=()=>{context.orderConsent=null;context.announcedConsent='42:'+context.phoneDigits()};
 const old={id:'before',confirmation:context.detailsConfirmationKey(),address:0,phone:0};
 assert.equal(await context.handleOrderMessage('у у меня телефон семьдесят четыре пятьдесят пять'),true);
 assert.equal(phone.value,'+7 (900) 123-74-55');
 assert.equal(elements['#order-house'].value,'42');
 assert.equal(requests.length,0);
 await context.resolveInterpretedDetails(old,'before','confirm_details');
 assert.equal(requests.length,0);
 await confirmation();
 assert.match(requests[1].path,/\/9001237455\/verify$/);
});

test('rejected details ask what to correct and cannot be submitted as-is',async()=>{
 const {context,requests,confirmation}=fullFlow();
 assert.equal(await context.handleOrderMessage('данные не верны'),false);
 await confirmation('correct_details');
 assert.match(context.status.textContent,/адрес или номер телефона/);
 assert.equal(context.detailsConfirmationKey(),null);
 await confirmation();
 assert.equal(requests.length,0);
});

test('asking where the SMS is does not send it or claim a tariff lookup is pending',async()=>{
 const {context,requests,confirmation}=fullFlow();
 assert.equal(await context.handleOrderMessage('а где смс'),false);
 assert.equal(requests.length,0);
});

test('a failed SMS request leaves the form available for retry',async()=>{
 const {context,confirmation}=fullFlow();
 context.api=async()=>{throw Error('offline')};
 await confirmation();
 assert.equal(context.orderConsent,null);
 assert.equal(context.detailsConfirmationKey(),'42:9991234567');
});


