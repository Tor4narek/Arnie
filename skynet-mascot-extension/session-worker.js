const SESSION_KEY = 'skynet_shared_session_v1';
const PATCH_FIELDS = new Set(['address', 'flat', 'phone', 'houseId', 'houseLabel', 'formOpen', 'orderStatus', 'tariffStatus', 'tariffs', 'selectedTariffId', 'recommendedTariffId', 'orderProgress', 'orderReference']);
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || !['session.get', 'session.append', 'session.patch', 'session.claim_order', 'session.reset'].includes(message.type)) return false;
  queue = queue.catch(() => {}).then(async () => {
    let state = (await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY] || {timeline: [], history: []};
    if (message.type === 'session.reset') {
      state = {timeline: [], history: [], address: '', flat: '', phone: '', houseId: '', houseLabel: '', formOpen: false, orderStatus: 'not_created', tariffStatus: 'not_requested', tariffs: [], selectedTariffId: '', recommendedTariffId: '', orderProgress: {}, orderReference: '', resetAt: Date.now()};
      await chrome.storage.local.set({[SESSION_KEY]: state});
      respond({state, reset:true});
      return;
    }
    if (message.type === 'session.claim_order') {
      if (state.orderStatus && state.orderStatus !== 'not_created') { respond({state, claimed:false}); return; }
      state.orderStatus = 'pending';
    }
    if (message.type === 'session.append' && message.entry && typeof message.entry.id === 'string') {
      if (!state.timeline.some(entry => entry.id === message.entry.id)) {
        state.timeline.push(message.entry);
        state.timeline = state.timeline.slice(-200);
      }
      if (state.timeline[state.timeline.length-1]?.id === message.entry.id && message.history && typeof message.history.content === 'string' && ['user','assistant'].includes(message.history.role) && !state.history.some(item => item.id === message.entry.id)) {
        state.history.push({...message.history,id:message.entry.id});
        state.history = state.history.slice(-40);
      }
    }
    if (message.type === 'session.patch' && message.patch) {
      for (const [key, value] of Object.entries(message.patch)) {
        if (!PATCH_FIELDS.has(key)) continue;
        if (key === 'orderProgress') {
          const allowed = ['savedTariff', 'savedEquipment', 'pendingEquipment', 'equipmentOptions', 'installation', 'slots', 'orderDetails'];
          const progress = Object.fromEntries(allowed.filter(field => Object.hasOwn(value || {}, field)).map(field => [field, value[field]]));
          state.orderProgress = {...state.orderProgress, ...progress};
        } else state[key] = value;
      }
    }
    if (message.type !== 'session.get') await chrome.storage.local.set({[SESSION_KEY]: state});
    respond({state, ...(message.type === 'session.claim_order' ? {claimed:true} : {})});
  }).catch(error => { console.error('Session storage error', error); respond({error:'Не удалось сохранить сессию'}); });
  return true;
});


