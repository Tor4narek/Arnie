const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {test} = require('node:test');
require('../skynet-mascot-extension/order-workflow.js');

const source = fs.readFileSync('skynet-mascot-extension/content.js', 'utf8');
const cudy = {model: 'Cudy WR3000', price_rub: 3500};
const mesh = {model: 'Cudy M3000 (1-Pack)', price_rub: 4500};
const tariff = {id: 800, title: 'T-800 (90 дней)', speed_mbits: 800};
const alternative = {id: 400, title: 'T-400 (30 дней)', speed_mbits: 400};
const schedule = {'2026-11-30': {'17:00': 1}, '2026-12-01': {'12:00': 1}};

function session(saved = {}) {
  const requests = [], replies = [], spoken = [], inputs = [], transmitted = [];
  const ctx = {
    ...structuredClone(saved),
    orderProgress: structuredClone(saved.orderProgress || {}),
    orderStatus: 'created', tariffStatus: 'received', orderToken: 'mock', tariffs: [tariff, alternative],
    selectedTariffId: saved.selectedTariffId || '', recommendedTariffId: '800',
    renderedTariffIds: new Set(['800']), pendingRouterChoices: null, routerStepComplete: true,
    selectedInstallation: null, installationSlots: [], suggestions:{hidden:true}, installationBusy: false, progressBusy: false,
    activeRequestId: null, busy: false, voiceMode: true, history: [], input: {value: ''},
    houseSelect: {value: '1'}, verifiedPhone: null, test: {hidden: false},
    tq: () => ({hidden: true, value: ''}), phoneDigits: () => null, updateButton() {}, status: {},
    root: {querySelectorAll: () => [], querySelector: () => null}, setState() {},
    renderInstallationSlots() {}, renderEquipmentConfirmation() {}, renderInstallationNext() {}, sessionReady: Promise.resolve(),
    pauseVoiceForRouterSelection() {}, handleOrderMessage: async () => false, detailsConfirmationKey: () => null,
    fieldVersions: {address: 0, phone: 0},
    workflowRules: SkyNetOrderWorkflow,
    message(text, user) {
      (user ? inputs : replies).push(text);
      return {sessionWrite: Promise.resolve()};
    },
    connect: async () => {}, crypto: require('node:crypto').webcrypto,
    transmit(event) {
      transmitted.push(event);
      if (event.type === 'speech.say') spoken.push(event.text);
    },
    sessionCall: async ({patch}) => {
      Object.assign(saved, patch, {orderProgress: {...saved.orderProgress, ...patch.orderProgress}});
      return {state: structuredClone(saved)};
    },
    api: async (path, method, payload) => {
      requests.push({path, method, payload});
      return path.endsWith('/timetable') ? {data: schedule} : {};
    },
    fetch: async () => ({ok: true, json: async () => [{id: 31, title: 'Роутер Cudy WR3000', price: 3500}]}),
    lastResetAt:null,applyingSession: false,
  };
  vm.createContext(ctx);
  const load = (from, to) => vm.runInContext(source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from))), ctx);
  load('  function savePatch(', '  function saveEntry(');
  load('  function applySession(', '  function showLiveTranscript(');
  load('  function flattenInstallationSlots(', '  function renderEquipmentOptions(');
  load('  async function send(', "  q('form').onsubmit");
  ctx.renderInstallationSlots = () => {};
  ctx.renderEquipmentConfirmation = () => {};
  ctx.applySession({orderProgress: saved.orderProgress});
  async function turn(text, route, index, voice=true){
    await ctx.send(text,voice);
    const event=transmitted.at(-1);
    assert.equal(event.type,'text.message');
    assert.equal(event.text,text);
    const request=ctx.pendingFormRequest;
    ctx.busy=false;
    if(route)await ctx.runWorkflowAction(request,{route,index,request_id:event.request_id});
    return event;
  }
  return {ctx, requests, replies, spoken, inputs, transmitted, turn};
}

test('voice and text take the same order actions; confirmed values survive a reload', async () => {
  const saved = {};
  const {ctx, requests, replies, spoken, inputs, turn} = session(saved);
  const tariffEvent=await turn('Остановимся на том, что вы рекомендовали', 'select_tariff', 0);
  assert.equal(tariffEvent.options.tariff[0].id,'800');
  await ctx.saveProgress({equipmentOptions: [mesh, cudy]});
  await turn('Из этих двух мне тот, что выгоднее', 'select_equipment', 1);
  assert.match(replies.at(-1), /WR3000 за 3500 ₽\?/);
  assert.equal(requests.filter(r => r.payload?.devices_price_list).length, 0);
  await turn('Оформляйте с этим роутером', 'confirm_equipment');
  await turn('Когда мастер свободен?', 'installation');
  const slotEvent=await turn('Мне удобно вечером тридцатого', 'select_slot', 0);
  assert.equal(slotEvent.options.slot[0].time,'17:00');
  assert.deepEqual(JSON.parse(JSON.stringify(requests.filter(r => r.method === 'PATCH').map(r => r.payload))), [
    {internet_tarif_id: 800},
    {devices_price_list: [{id: 31, count: 1}]},
    {work_date: '2026-11-30', work_time: '17:00'},
  ]);
  assert.ok(inputs.includes('Мне удобно вечером тридцатого'));
  assert.equal(spoken.at(-1), replies.at(-1));
  const afterReload = session(saved);
  afterReload.ctx.voiceMode = false;
  await afterReload.turn('Напомните, на чём мы остановились', 'summary', undefined, false);
  assert.match(afterReload.replies.at(-1), /T-800.*WR3000.*30 ноября, 17:00/);
  assert.equal(afterReload.requests.length, 0);
  assert.equal(afterReload.ctx.workflowSnapshot().phone_verified, true);
  assert.equal(afterReload.ctx.workflowSnapshot().installation_time, '17:00');
});

test('price mismatch and cancelled router confirmation cannot add equipment', async () => {
  const {ctx, requests, replies, turn} = session({selectedTariffId: '800', orderProgress: {equipmentOptions: [cudy]}});
  ctx.fetch = async () => ({ok: true, json: async () => [{id: 31, title: 'Cudy WR3000', price: 3600}]});
  await turn('Мне этот Cudy', 'select_equipment', 0);
  await turn('Оставим пока без покупок', 'decline_equipment');
  await turn('Вернёмся к Cudy', 'select_equipment', 0);
  await turn('Согласен с ценой, оформляйте', 'confirm_equipment');
  assert.equal(requests.length, 0);
  assert.match(replies.at(-1), /пока не добавлен/);
  assert.equal(ctx.orderProgress.pendingEquipment, null);
});

test('ambiguous replies and stale action results do not change an order', async () => {
  const {ctx, requests, turn} = session({selectedTariffId:'800', orderProgress:{equipmentOptions:[mesh,cudy]}});
  await turn('Я пока просто сравниваю варианты');
  await turn('Ну этот, наверное?', 'select_equipment', 9);
  const event = await turn('Сколько стоит второй?');
  await ctx.runWorkflowAction(ctx.pendingFormRequest,{route:'select_tariff',index:1,request_id:'stale'});
  assert.equal(event.options.tariff[1].id,'400');
  assert.equal(requests.length,0);
  assert.equal(ctx.orderProgress.pendingEquipment,undefined);
});

test('order summary includes confirmed address, apartment and phone', async () => {
  const {replies,turn}=session({selectedTariffId:'800',orderProgress:{
    savedTariff:{id:'800',title:'T-800 (90 дней)'},
    orderDetails:{address:'Примерная улица 12',flat:'14',phone:'+7 (999) 123-45-67'}
  }});
  await turn('Покажи заявку','summary');
  assert.match(replies.at(-1),/Примерная улица 12, квартира 14/);
  assert.match(replies.at(-1),/\+7 \(999\) 123-45-67/);
});

test('a semantic choice cannot replace an equipment offer changed while the model was answering', async () => {
  const {ctx, requests, turn} = session({selectedTariffId:'800',orderProgress:{equipmentOptions:[cudy],pendingEquipment:cudy}});
  const event=await turn('Согласен, добавляйте');
  await ctx.saveProgress({pendingEquipment:mesh});
  await ctx.runWorkflowAction(ctx.pendingFormRequest,{route:'confirm_equipment',request_id:event.request_id});
  assert.equal(requests.length,0);
  assert.equal(ctx.orderProgress.pendingEquipment.model,mesh.model);
});

test('installation button appears after equipment is saved or skipped', async () => {
  const nodes=[];
  function element(tag){return {tag,children:[],appendChild(child){this.children.push(child)},addEventListener(){}}}
  const context={
    document:{createElement:element}, messages:{appendChild(node){nodes.push(node)}},
    root:{querySelector(){return null},querySelectorAll(){return []}},
    selectedInstallation:null,installationSlots:[],saveEntry(){},crypto:{randomUUID:()=> 'id'},
    showInstallationSlots(){},busy:false,progressBusy:false,installationBusy:false,voiceMode:false,
    orderProgress:{},saveProgress:async()=>{},renderEquipmentConfirmation(){},workflowReply:async()=>{},
    confirmEquipment:async()=>{},proposeEquipment:async()=>{}
  };
  vm.createContext(context);
  const start=source.indexOf('  function renderEquipmentOptions(');
  const end=source.indexOf('  function pauseVoiceForRouterSelection(',start);
  vm.runInContext(source.slice(start,end),context);
  context.renderEquipmentOptions([cudy],false);
  assert.equal(nodes.some(node=>node.textContent==='Выбрать время подключения'),false);
  const skip=nodes.find(node=>node.textContent==='Продолжить без роутера SkyNet');
  assert.ok(skip);
  await skip.onclick();
  assert.equal(nodes.filter(node=>node.textContent==='Выбрать время подключения').length,1);
});

