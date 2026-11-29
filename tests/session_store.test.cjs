const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
test('serializes concurrent mutations and keeps ordered conversation in shared storage',async()=>{
 const data={};let listener;const chrome={storage:{local:{async get(k){return {[k]:data[k]}},async set(values){Object.assign(data,structuredClone(values))}}},runtime:{onMessage:{addListener(fn){listener=fn}}}};
 vm.runInNewContext(fs.readFileSync('skynet-mascot-extension/session-worker.js','utf8'),{chrome,console});
 const call=(m)=>new Promise(resolve=>listener(m,{},resolve));
 await Promise.all([call({type:'session.append',entry:{id:'1',kind:'message',text:'Привет',user:true}}),call({type:'session.append',entry:{id:'2',kind:'message',text:'Здравствуйте',user:false}}),call({type:'session.patch',patch:{phone:'89990000000'}})]);
 const result=await call({type:'session.get'});assert.deepEqual(result.state.timeline.map(x=>x.id),['1','2']);assert.equal(result.state.phone,'89990000000');
});

test('only one tab can start an order and sensitive patch fields are ignored',async()=>{
 const data={};let listener;const chrome={storage:{local:{async get(k){return {[k]:data[k]}},async set(v){Object.assign(data,structuredClone(v))}}},runtime:{onMessage:{addListener(fn){listener=fn}}}};
 vm.runInNewContext(fs.readFileSync('skynet-mascot-extension/session-worker.js','utf8'),{chrome,console});
 const call=m=>new Promise(resolve=>listener(m,{},resolve));
 const result=await Promise.all([call({type:'session.claim_order'}),call({type:'session.claim_order'})]);
 assert.equal(result.filter(r=>r.claimed).length,1);
 await call({type:'session.patch',patch:{smsCode:'123456',orderToken:'secret',phone:'89990000000'}});
 const state=(await call({type:'session.get'})).state;assert.equal(state.smsCode,undefined);assert.equal(state.orderToken,undefined);assert.equal(state.orderStatus,'pending');
});
test('another tab restores history, form fields and tariff selection from a shared snapshot',()=>{
 const code=fs.readFileSync('skynet-mascot-extension/content.js','utf8');const begin=code.indexOf('  function applySession(state)'),end=code.indexOf('  function connect()',begin);
 const phone={value:''},address={value:''},house={replaceChildren(option){this.option=option}};
 const messages=[];const ctx={history:[],tariffs:[],selectedTariffId:'',orderInFlight:false,orderStatus:'not_created',tariffStatus:'not_requested',root:{activeElement:null},tq:k=>k==='#order-phone'?phone:address,autoPhone:'',capturedPhone:'',autoAddress:'',capturedAddress:'',houseSelect:house,Option:function(label,value){this.label=label;this.value=value},seenSessionEntries:new Set(),test:{hidden:true},showAddressForm(){this.test.hidden=false},message:(text,user)=>messages.push({text,user}),renderTariffCard(){},renderRouterSources(){},updateButton(){},status:{textContent:''},lastResetAt:null,applyingSession:false};
 vm.createContext(ctx);vm.runInContext(code.slice(begin,end),ctx);
 ctx.applySession({history:[{role:'user',content:'Нужен интернет'}],timeline:[{id:'a',kind:'message',text:'Нужен интернет',user:true}],phone:'+7 999',address:'Примерная 4',houseId:'42',houseLabel:'Примерная 4',selectedTariffId:'7',tariffs:[{id:7}]});
 assert.equal(phone.value,'+7 999');assert.equal(address.value,'Примерная 4');assert.equal(house.option.value,'42');assert.equal(ctx.selectedTariffId,'7');assert.equal(ctx.history[0].content,'Нужен интернет');assert.equal(messages.length,1);
 ctx.applySession({history:[],timeline:[{id:'a',kind:'message',text:'Нужен интернет',user:true}]});assert.equal(messages.length,1);
});


