// Presentation adapter. All requests, session storage and business handlers live in content.js.
(() => {
  const host=document.getElementById('skynet-mascot-demo-host'),root=host?.shadowRoot;
  if(!root)return;
  const q=s=>root.querySelector(s),widget=q('.widget'),composer=q('.input');
  const assets=['design-tokens.css','material-icons.css','extension.css'].map(file=>new Promise((resolve,reject)=>{const link=document.createElement('link');link.rel='stylesheet';link.href=chrome.runtime.getURL(file);link.onload=resolve;link.onerror=reject;root.appendChild(link)}));
  const font=new FontFace('SkyNet Material Icons',`url("${chrome.runtime.getURL('material-icons.woff2')}")`);document.fonts.add(font);assets.push(font.load());
  const icon=name=>{const span=document.createElement('span');span.className='material-icons';span.textContent=name;span.setAttribute('aria-hidden','true');return span};
  const orb=document.createElement('button');orb.type='button';orb.className='voice-orb-top';orb.setAttribute('aria-label','Начать голосовой ввод');orb.onclick=()=>{if(!q('.mic').hidden)q('.mic').click()};composer.before(orb);
  const chips=document.createElement('div');chips.className='chips starter-actions';for(const label of ['Для работы','Для фильмов','Для игр']){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=()=>{if(q('.input input').disabled)return;q('.input input').value=label;composer.requestSubmit();chips.hidden=true};chips.appendChild(button)}q('.messages').before(chips);
  q('.foot')?.remove();
  const sync=()=>{
    root.querySelectorAll('button img').forEach(img=>{const src=img.getAttribute('src')||'';const name=/square/.test(src)?'stop':/arrow-up/.test(src)?'send':/settings/.test(src)?'settings':/mic/.test(src)?'mic':/x\.svg/.test(src)?'close':null;if(name)img.replaceWith(icon(name))});
    const source=q('.character img')?.getAttribute('src')||'';const state=source.match(/\/(idle|greeting|listening|speaking|thinking|presenting|question|error)_/)?.[1]||'idle';
    if(widget.dataset.agentState!==state)widget.dataset.agentState=state;
    widget.classList.toggle('is-thinking',state==='thinking');
    widget.classList.toggle('voice-mode',q('.mic').hidden);
    root.querySelectorAll('section:has(>.test-order)').forEach(card=>card.classList.add('form-message'));
  };
  new MutationObserver(sync).observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['src','hidden']});sync();
  const overrides=document.createElement('style');overrides.textContent='.widget.voice-mode .input{display:flex}.widget.voice-mode .input input{opacity:.6}.voice-orb-top{border:0}.widget .panel .input{order:4}.messages>section[hidden]{display:none}.widget .form-message{animation:sk-message-in 240ms ease-out}.widget .tariff-card{border:0;border-radius:18px;background:#f4f8f4}.widget .head{border:0}.widget .panel{border:0}';root.appendChild(overrides);
  Promise.all(assets).then(()=>requestAnimationFrame(()=>host.style.visibility='visible')).catch(error=>{console.error('SkyNet UI asset loading failed',error);host.style.visibility='visible'});
})();

