(() => {
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const normalize = text => text.toLowerCase().replace(/ё/g, 'е').trim();

  function orderSummary(state) {
    const facts = [];
    if (state.orderStatus === 'created') facts.push('Заявка создана.');
    if (state.address) facts.push('Адрес подключения — ' + state.address + (state.flat ? ', квартира ' + state.flat : '') + '.');
    if (state.phone) facts.push('Телефон — ' + state.phone + '.');
    if (state.savedTariff?.title) facts.push('Тариф в заявке — «' + state.savedTariff.title + '».');
    if (state.savedEquipment?.model) facts.push('Роутер в заявке — ' + state.savedEquipment.model + (Number.isFinite(state.savedEquipment.price_rub) ? ' за ' + state.savedEquipment.price_rub + ' ₽' : '') + '.');
    if (state.selectedInstallation) facts.push('Время подключения сохранено — ' + slotLabel(state.selectedInstallation) + '.');
    return facts.join(' ');
  }

  function tariffPeriod(tariff) {
    const value=tariff.period_days??tariff.period;
    const numeric=String(value??'').match(/^(\d+)(d|m|y)?$/i);
    if(numeric){
      const count=Number(numeric[1]);
      const unit=(numeric[2]||'d').toLowerCase();
      return count>0 ? {count,unit} : null;
    }
    const match=String(tariff.title||tariff.name||'').match(/\b(\d+)\s*дн/i);
    return match?{count:Number(match[1]),unit:'d'}:null;
  }

  function tariffPrice(tariff) {
    const amount=tariff.price_period_rub??tariff.price_month??tariff.price;
    if(amount==null||amount===''||!Number.isFinite(Number(amount)))return '';
    const period=tariffPeriod(tariff);
    const units={d:'дн.',m:'мес.',y:'г.'};
    return Number(amount).toLocaleString('ru-RU')+' ₽'+(period?' за '+period.count+' '+units[period.unit]:' — период оплаты уточняется');
  }

  function slotLabel(slot) {
    const [, month, day] = slot.date.split('-').map(Number);
    return day + ' ' + months[month - 1] + ', ' + slot.time;
  }

  function orderDevice(item, catalog) {
    const compact = value => normalize(value).replace(/[^a-zа-я0-9]/g, '');
    const model = compact(item.model);
    const matches = catalog.filter(device => typeof device?.title === 'string' && compact(device.title).includes(model)
      && Number.isSafeInteger(Number(device.id)) && Number(device.id) > 0 && Number(device.price) === item.price_rub);
    if (matches.length !== 1) return null;
    return {id: Number(matches[0].id), count: Math.max(1, Number(matches[0].min_count) || 1)};
  }

  globalThis.SkyNetOrderWorkflow = {orderSummary, slotLabel, orderDevice, tariffPrice};
})();

