(() => {
  'use strict';
  const bridge = window.zhouzhiPet;
  if (!bridge) return;
  const $ = id => document.getElementById(id);
  const pet = $('pet'), character = $('character'), panel = $('panel'), input = $('message'), receipt = $('receipt');
  const poses = [...document.querySelectorAll('.pose')];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let tips=[],tipsEnabled=true,engaged=false,activeTip=null,lastKnowledge=Date.now()-480000;const seenTips=new Set();
  let greetingsEnabled=false,greetingsSeen=[],activeGreeting=false,activeChatter=false,proactiveBubbles=true,lastPat=0,stroke=null;
  let mode = 'chat', state = 'idle', modeDirty = false, busy = false, sending = false;
  let composing = false, compositionEnd = 0, down = null, moved = false, ignore = true, lastPointer = 0;
  let retry = { key: '', id: '' }, action = '', facing = 'auto', resting = false, turn = 0;
  let gestureTimer, turnTimer, lookTimer, chatterTimer, clickTimer, bubbleTimer, hovered = false, lastHover = 0;
  let lastActivity = Date.now(),lastChatter=-1;
  const hit = value => {
    if (ignore === !value) return;
    ignore = !value;
    bridge.ignoreMouse(ignore);
  };
  const hint = text => { receipt.textContent = text; receipt.classList.remove('error'); };
  const pose = name => {
    character.dataset.view = name;
    poses.forEach(img => img.classList.toggle('visible', img.id === name));
  };
  const say = (text, duration = 2200) => {
    clearTimeout(bubbleTimer);activeTip=null;activeGreeting=false;activeChatter=false;$('bubble').tabIndex=-1;$('bubble').classList.remove('knowledge');
    $('bubble').textContent = text;
    $('bubble').hidden = false;
    bubbleTimer = setTimeout(() => { $('bubble').hidden = true; }, duration);
  };
  const render = () => {
    window.zhouzhi3D?.setState(state,resting);
    window.zhouzhi3D?.engage(!panel.hidden);
    character.classList.toggle('resting', resting);
    character.classList.toggle('thinking', busy);
    character.classList.toggle('complete', state === 'complete');
    character.dataset.action = action;
    if (state === 'complete') pose('complete');
    else if (busy) pose('thinking');
    else if (!action) pose(resting ? 'back' : facing === 'auto' ? 'idle' : facing);

  };
  const stopGesture = () => {
    clearTimeout(gestureTimer); clearTimeout(turnTimer); clearTimeout(lookTimer);
    action = ''; character.classList.remove('dragging'); render();
  };
  const activity = () => { lastActivity = Date.now();if(activeChatter){clearTimeout(bubbleTimer);$('bubble').hidden=true;activeChatter=false;} };
  const gesture = (kind, ambient = false) => {
    if (busy || state === 'complete' || down) {
      if (!ambient) say(busy ? '我在思考，忙完再陪你玩。' : '任务完成啦，点我查看。');
      return;
    }
    if (resting && ambient) return;
    stopGesture(); action = kind; render(); if (!ambient) activity();
    window.zhouzhi3D?.gesture(kind);
    if (kind === 'turn') {
      if(window.zhouzhi3D){gestureTimer=setTimeout(()=>{action='';render();},3500);if(!ambient)say('转个身，认识一下完整的我。');return;}
      const views = ['right', 'front', 'left', 'front'];
      turn = 0;
      const next = () => {
        if (action !== kind) return;
        pose(views[turn++]);
        if (turn < views.length) turnTimer = setTimeout(next, reduced.matches ? 1000 : 900);
        else gestureTimer = setTimeout(() => { action = ''; render(); }, 450);
      };
      next(); if (!ambient) say('我看看周围。');
    } else {
      pose(kind === 'pat' || kind === 'wave' ? 'complete' : kind === 'look' ? (Math.random() < .5 ? 'left' : 'right') : kind === 'peek' ? 'back' : 'front');
      if (!ambient) say(kind === 'pat' ? '收到摸摸，继续一起加油！' : kind === 'wave' ? '我在，随时找我。' : '给你鞠个躬。');
      gestureTimer = setTimeout(() => { action = ''; render(); }, kind === 'pat' ? 1800 : 1600);
    }
  };
  const showMode = value => {
    mode = value;
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('selected', b.dataset.mode === mode));
    input.placeholder = mode === 'chat' ? '说说你的想法…' : '描述任务或想生成的图片…';
  };
  const toggle = () => {
    activity(); stopGesture(); panel.hidden = !panel.hidden; render();
    if (!panel.hidden) { hit(true); input.focus(); }
  };
  const send = async () => {
    const text = input.value.trim();
    if (sending || !text) return;
    sending = true; $('send').disabled = true; hint('正在发送…');
    const key = mode + '\0' + text;
    if (retry.key !== key) retry = { key, id: 'desk-' + (crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)) };
    try {
      const r = await bridge.send({ text, mode, id: retry.id });
      if (r.ok) {
        if (input.value.trim() === text) input.value = '';
        retry = { key: '', id: '' }; modeDirty = false; hint(busy ? '已排队，稍后继续处理。' : '已发送。');
      } else { receipt.textContent = r.error || '暂未发送成功，请打开舟知查看。'; receipt.classList.add('error'); }
    } catch { receipt.textContent = '暂未发送成功，请打开舟知查看。'; receipt.classList.add('error'); }
    finally { sending = false; $('send').disabled = false; input.focus(); }
  };
  const nextTip=()=>{let candidates=tips.filter(t=>!seenTips.has(t.id));if(!candidates.length&&tips.length){seenTips.clear();bridge.action('tip-cycle-reset');candidates=tips;}return candidates.length?candidates[Math.floor(Math.random()*candidates.length)]:null;};
  const showKnowledge=(tip,expanded=false,sourceOpen=false)=>{
    if(!tip)return;lastKnowledge=Date.now();seenTips.add(tip.id);bridge.action('tipseen:'+tip.id);
    say('',14000);activeTip=tip;$('bubble').classList.add('knowledge');
    const make=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;return e;};
    const close=make('button','tip-close','×');close.setAttribute('aria-label','关闭知识提示');close.onclick=()=>{$('bubble').hidden=true;activeTip=null;activity();};
    const fallback=tip.kind==='curated'?'说到'+tip.subject+'，\n'+tip.details:tip.title.replace(/保存注意事项.*|使用说明书.*|操作说明.*/,'')+'：'+tip.text;
    const content=make('div','tip-scroll');content.tabIndex=0;content.setAttribute('aria-label',expanded?'完整知识说明，可滚动阅读':'知识提示');content.append(make('p','tip-body',expanded?(tip.expanded||fallback):(tip.spoken||fallback)));
    const source=make('div','tip-source','《'+tip.title+'》 · '+tip.label);source.hidden=!sourceOpen;
    const footer=make('div','tip-footer'),more=make('button','',expanded?'收起':'再讲讲'),next=make('button','','换一条'),reference=make('button','tip-reference','出处');
    more.setAttribute('aria-expanded',String(expanded));more.onclick=()=>{activity();showKnowledge(tip,!expanded,sourceOpen);};
    next.onclick=()=>{activity();showKnowledge(nextTip());};reference.setAttribute('aria-expanded',String(sourceOpen));reference.onclick=()=>{activity();showKnowledge(tip,expanded,!sourceOpen);};more.hidden=!!tip.spoken&&tip.spoken===tip.expanded;footer.append(more,next,reference);$('bubble').append(close,content,source,footer);
  };
  $('bubble').onmouseenter=()=>{if(activeTip)clearTimeout(bubbleTimer);};
  $('bubble').onmouseleave=()=>{if(activeTip)bubbleTimer=setTimeout(()=>{$('bubble').hidden=true;activeTip=null;},5000);};
  $('open').onclick = () => bridge.action('open');
  $('collapse').onclick = () => { panel.hidden = true; activity();render(); };
  $('send').onclick = send;
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { modeDirty = true; showMode(b.dataset.mode); });
  input.addEventListener('input',activity);
  input.addEventListener('compositionstart', () => composing = true);
  input.addEventListener('compositionend', () => { composing = false; compositionEnd = Date.now(); });
  input.addEventListener('keydown', event => {
    activity();
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !composing && Date.now() - compositionEnd > 80 && event.keyCode !== 229) { event.preventDefault(); void send(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { panel.hidden = true;render(); }
  });
  pet.addEventListener('pointerdown', e => {
    if (e.button !== 0&&e.button!==2) return;
    clearTimeout(clickTimer); clearTimeout(lookTimer); activity();
    const rotating=e.button===2;down = { x: e.screenX, y: e.screenY,lastX:e.screenX,lastY:e.screenY,rotating }; moved = false; pet.setPointerCapture(e.pointerId);if(rotating){stopGesture();if(window.zhouzhi3D)window.zhouzhi3D.dragging=true;}else bridge.drag('start');hit(true);
  });
  pet.addEventListener('pointermove', e => {
    if (!down) {
      const b=pet.getBoundingClientRect();
      if(hovered&&e.clientY<b.top+b.height*.48){
        if(stroke&&Math.hypot(e.clientX-stroke.x,e.clientY-stroke.y)>10&&Date.now()-lastPat>6000){lastPat=Date.now();gesture('pat');}
        stroke={x:e.clientX,y:e.clientY};
      }else stroke=null;
      return;
    }
    const dx = e.screenX - down.x;
    if (Math.hypot(dx, e.screenY - down.y) > 5) moved = true;
    if(down.rotating){if(moved){window.zhouzhi3D?.rotate(e.screenX-down.lastX,e.screenY-down.lastY);}down.lastX=e.screenX;down.lastY=e.screenY;return;}
    if (moved) {
      if (action !== 'drag') { stopGesture(); action = 'drag'; render(); }
      character.classList.add('dragging');
      if (!busy && state !== 'complete') pose(dx < 0 ? 'left' : 'right');
      if (Date.now() - lastPointer > 16) { lastPointer = Date.now(); bridge.drag('move'); }
    }
  });
  const endDrag = cancelled => {
    if (!down) return;
    if(down.rotating){if(window.zhouzhi3D)window.zhouzhi3D.dragging=false;down=null;activity();return;}
    bridge.drag('end'); down = null; character.classList.remove('dragging'); activity();
    if (moved || cancelled) {
      if (action === 'drag') { action = ''; render(); }
      if (moved && !cancelled) say('在这里陪你。', 1400);
    }
  };
  pet.addEventListener('pointerup', () => endDrag(false));
  pet.addEventListener('pointercancel', () => endDrag(true));
  pet.addEventListener('lostpointercapture', () => { if (down) endDrag(true); });
  pet.addEventListener('click', e => {
    if (moved) { moved = false; return; }
    if (e.detail > 1) return;
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      if (state === 'complete') { panel.hidden = true; bridge.action('open'); }
      else toggle();
    }, e.detail === 0 ? 0 : 260);
  });
  pet.addEventListener('dblclick', () => { clearTimeout(clickTimer); panel.hidden = true; bridge.action('open'); });
  character.addEventListener('pointerenter', () => {
    hovered = true;activity();window.zhouzhi3D?.hover(true);
    if (Date.now() - lastHover > 9000 && !busy && state !== 'complete' && panel.hidden && $('bubble').hidden) { say(resting ? '我在安静陪你。' : '在呢。'); lastHover = Date.now(); }
  });
  character.addEventListener('pointerleave', () => {
    hovered = false;stroke=null;activity();window.zhouzhi3D?.hover(false);
    if (!down && !action && facing === 'auto') { clearTimeout(lookTimer); lookTimer = setTimeout(render, 800); }
  });
  document.addEventListener('mousemove', e => {
    if (down) return;
    hit(!!e.target.closest('.hit'));
    if (!hovered || busy || state === 'complete' || resting || !panel.hidden) return;
    const b = pet.getBoundingClientRect();
    if (e.clientY < b.top - 70 || e.clientY > b.bottom + 15 || e.clientX < b.left - 100) return;
    clearTimeout(lookTimer);
    const relative = (e.clientX - b.left) / b.width;
    window.zhouzhi3D?.follow((relative-.5)*2,Math.max(-1,Math.min(1,((e.clientY-b.top)/b.height-.5)*2)));
    lookTimer = setTimeout(() => { if (!action && !busy && !down && !resting && facing === 'auto') pose(relative < .38 ? 'left' : relative > .68 ? 'right' : 'front'); }, 90);
  });
  document.addEventListener('mouseleave', () => { if (!down) { hovered = false;stroke=null;window.zhouzhi3D?.hover(false);hit(false); clearTimeout(lookTimer); lookTimer = setTimeout(render, 800); } });
  // The shape itself is the interaction surface; no command panel is opened.
  document.addEventListener('contextmenu',e=>e.preventDefault());
  pet.addEventListener('wheel',e=>{e.preventDefault();activity();window.zhouzhi3D?.rotate(Math.sign(e.deltaX||e.deltaY)*18,0);},{passive:false});
  const turnTo=direction=>{activity();window.zhouzhi3D?.facing(direction);pose(direction);clearTimeout(lookTimer);lookTimer=setTimeout(render,3000);};
  pet.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();if(e.key==='ArrowUp'||e.key==='ArrowDown'){activity();window.zhouzhi3D?.rotate(0,e.key==='ArrowUp'?-18:18);}else turnTo(e.key==='ArrowLeft'?'left':'right');
  });
  const chatter=['我在这儿陪你。','有想整理的事，随时叫我。','想到什么，点我聊聊。','慢慢来，我们一件一件处理。','资料、表格或文稿，需要时交给我。'];
  const scheduleChatter=(first=false)=>{
    chatterTimer=setTimeout(()=>{
      if(proactiveBubbles&&!document.hidden&&!engaged&&!busy&&state==='idle'&&!resting&&!hovered&&panel.hidden&&!input.value.trim()&&!down&&!action&&$('bubble').hidden&&Date.now()-lastActivity>=12000){
        let index=Math.floor(Math.random()*chatter.length);if(index===lastChatter)index=(index+1)%chatter.length;
        lastChatter=index;say(chatter[index],4500);activeChatter=true;
      }
      scheduleChatter();
    },first?16000+Math.random()*6000:50000+Math.random()*30000);
  };
  const greeting=()=>{
    if(!greetingsEnabled)return null;const date=new Date(Date.now()),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-'),hour=date.getHours();
    const slot=hour<6?'night':hour<11?'morning':hour<14?'noon':hour<18?'afternoon':'evening',key=day+':'+slot;
    if(greetingsSeen.includes(key)||greetingsSeen.filter(v=>v.startsWith(day+':')).length>=3)return null;
    const words={morning:'早上好！今天想先处理哪件事？',noon:'中午好，忙完这阵也记得吃饭、歇一歇。',afternoon:'下午好，我在这儿。有资料要整理，随时找我。',evening:'晚上好。需要整理今天的工作，叫我就好。',night:'夜深了。工作要紧，也记得照顾好自己。'};
    return {key,text:words[slot]};
  };
  const knowledgeTimer=setInterval(()=>{if(document.hidden||engaged||input.value.trim()||busy||state!=='idle'||resting||hovered||!panel.hidden||action||down||!$('bubble').hidden||Date.now()-lastActivity<120000||Date.now()-lastKnowledge<600000)return;
    const hello=greeting();if(hello){greetingsSeen.push(hello.key);bridge.action('greet:'+hello.key);lastKnowledge=Date.now();say(hello.text,12000);activeGreeting=true;return;}
    if(tipsEnabled)showKnowledge(nextTip());
  },15000);
  bridge.onState(value => {
    if (!value || !['idle', 'thinking', 'complete'].includes(value.state)) return;
    if(Array.isArray(value.tips))tips=value.tips;if(Array.isArray(value.seenTipIds))for(const id of value.seenTipIds)seenTips.add(id);if(Array.isArray(value.greetingsSeen))greetingsSeen=value.greetingsSeen;greetingsEnabled=value.greetingsEnabled===true;tipsEnabled=value.tipsEnabled!==false;engaged=value.engaged===true;proactiveBubbles=value.proactiveBubbles!==false;resting=value.resting===true;
    if(activeChatter&&(!proactiveBubbles||resting||engaged||value.state!=='idle')){$('bubble').hidden=true;activeChatter=false;}
    if(activeGreeting&&(!greetingsEnabled||engaged||value.state!=='idle')){$('bubble').hidden=true;activeGreeting=false;}
    if(activeTip&&(!tipsEnabled||engaged||value.state!=='idle'||!tips.some(t=>t.id===activeTip.id))){$('bubble').hidden=true;activeTip=null;}
    const changed = state !== value.state;
    if (value.reset) {
      tips=[];seenTips.clear();lastKnowledge=Date.now()-480000;activity();input.value = ''; retry = { key: '', id: '' }; modeDirty = false; panel.hidden = true;
       clearTimeout(clickTimer); clearTimeout(bubbleTimer); $('bubble').hidden = true;
    }
    if (changed || value.reset) stopGesture();
    state = value.state; busy = state === 'thinking';
    // Workspace polling must not restart local gestures or pointer tracking.
    if (changed || value.reset || !action) render();
    $('status').textContent = busy ? '思考中…' : state === 'complete' ? '任务完成 · 点我查看' : '舟知';
    $('welcome').textContent = state === 'complete' ? '任务已完成，点右上角查看。' : busy ? '我在处理，你也可以继续发消息。' : '我在，想聊点什么？';
    if (changed && state === 'complete') say('处理好了，点我查看。', 4800);
    if (input.value === '' && !modeDirty) showMode(value.mode === 'work' ? 'work' : 'chat');
  });
  window.addEventListener('pagehide', () => {
    for (const timer of [gestureTimer, turnTimer, lookTimer, chatterTimer, clickTimer, bubbleTimer,knowledgeTimer]) clearTimeout(timer);
    if (down) bridge.drag('end');
  });
  window.addEventListener('zhouzhi3d-ready',()=>{window.zhouzhi3D?.facing('auto');window.zhouzhi3D?.hover(hovered);render();});
  render(); scheduleChatter(true);
})();
