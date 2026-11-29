const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
require('../skynet-mascot-extension/order-workflow.js');
const source=fs.readFileSync('skynet-mascot-extension/content.js','utf8');
test('extracts a spoken code without accepting unrelated text',()=>{
 const start=source.indexOf('  function parseSmsCode('),end=source.indexOf('  async function handleOrderMessage(',start);assert.ok(start>=0);
 const c=vm.createContext({});vm.runInContext(source.slice(start,end),c);
 assert.equal(c.parseSmsCode('код один два три четыре пять шесть'),'123456');
 assert.equal(c.parseSmsCode('код 123 456'),'123456');
 assert.equal(c.parseSmsCode('вот код из смс это один два, три четыре, пять шесть'),'123456');
 assert.equal(c.parseSmsCode('мой телефон 123456'),null);
 assert.equal(c.parseSmsCode('один два три'),null);
});
test('card uses only a returned tariff and a safe official link',()=>{
 const a=source.indexOf('  function renderTariffCard('),b=source.indexOf('  const tariffStyle=',a);assert.ok(a>=0);
 function element(tag){return {tag,children:[],appendChild(x){this.children.push(x)},addEventListener(){},scrollIntoView(){}}}
 const messages=element('div');const c=vm.createContext({workflowRules:SkyNetOrderWorkflow,document:{createElement:element},messages,URL,saveEntry(){},savePatch(){},recommendedTariffId:'',renderedTariffIds:new Set(),crypto:{randomUUID(){return 'id'}},tariffs:[{id:42,title:'Домашний',speed_mbits:100,price_month:1200,period:120,url:'https://example.com/other'}]});
 vm.runInContext(source.slice(a,b),c);c.renderTariffCard('999');assert.equal(messages.children.length,0);
 c.renderTariffCard('42');const card=messages.children[0];assert.equal(card.children.find(x=>x.tag==='h3').textContent,'Домашний');assert.equal(card.children.find(x=>x.tag==='a').href,'https://skynet.ru/internet/tarify/');
});


