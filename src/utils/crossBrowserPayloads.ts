import { InjectorConfig, SiteRule } from '../types';

/**
 * Builds the non-destructive floating overlay script that attaches to active
 * HTMLMediaElement players on any mobile or desktop website (including Brave,
 * DuckDuckGo, Safari, and Chrome) using pure DOM APIs (zero innerHTML) so
 * Trusted Types and strict CSP policies never block it.
 */
export function resolveEffectiveBridgeConfig(config: InjectorConfig): {
  effectiveSpeed: number;
  targetLabel: string;
} {
  const selected =
    config.selectedTargetId && config.selectedTargetId !== 'default'
      ? (config.appLaunchSpeeds || []).find((p) => p.id === config.selectedTargetId)
      : undefined;
  const rawSpeed = selected ? selected.launchSpeed : config.defaultSpeed;
  const clamped = Math.max(0.25, Math.min(config.maxSpeed, rawSpeed || 1));
  return {
    effectiveSpeed: clamped,
    targetLabel: selected ? selected.name : 'Universal Default',
  };
}

export function buildOverlayCoreScript(config: InjectorConfig): string {
  const { effectiveSpeed } = resolveEffectiveBridgeConfig(config);
  const posStyle =
    config.hudPosition === 'bottom-left'
      ? 'bottom:calc(16px + env(safe-area-inset-bottom));left:16px;'
      : config.hudPosition === 'top-right'
        ? 'top:calc(16px + env(safe-area-inset-top));right:16px;'
        : 'bottom:calc(16px + env(safe-area-inset-bottom));right:16px;';

  return `(function(){
  if(window.__veloxOverlay){window.__veloxOverlay.toggle();return;}
  var state={
    speed:${effectiveSpeed},
    maxSpeed:${config.maxSpeed},
    pitchLock:${config.preservePitch},
    antiReset:${config.antiResetGuard},
    vocalBoost:${config.vocalCompressor},
    autoPiP:${Boolean(config.autoPictureInPicture)},
    sponsorBlock:${config.sponsorBlockEnabled !== false},
    adBlock:${config.blockVideoAds !== false},
    sponsorVideoId:'',
    sponsorSegs:[],
    adMuted:false,
    visible:true,
    bridgeId:0,
    lastTick:0,
    browserMax:16
  };
  try{
    var probe=document.createElement('video');
    for(var r=20;r>=4;r-=2){try{probe.playbackRate=r;if(Math.abs(probe.playbackRate-r)<0.05){state.browserMax=r;break;}}catch(e){}}
  }catch(e){}

  function collectMedia(root,out){
    if(!root)return out;
    try{
      var els=root.querySelectorAll?root.querySelectorAll('video,audio'):[];
      for(var i=0;i<els.length;i++)out.push(els[i]);
      var all=root.querySelectorAll?root.querySelectorAll('*'):[];
      for(var j=0;j<all.length;j++){
        if(all[j].shadowRoot)collectMedia(all[j].shadowRoot,out);
        if(all[j].tagName==='IFRAME'){
          try{if(all[j].contentDocument)collectMedia(all[j].contentDocument,out);}catch(e){}
        }
      }
    }catch(e){}
    return out;
  }

  function setPitch(el,on){
    try{
      if('preservesPitch'in el)el.preservesPitch=on;
      if('webkitPreservesPitch'in el)el.webkitPreservesPitch=on;
      if('mozPreservesPitch'in el)el.mozPreservesPitch=on;
    }catch(e){}
  }

  function enhanceAudio(el){
    if(!state.vocalBoost||el.__veloxAudio)return;
    try{
      var src=el.currentSrc||el.src||'';
      if(src&&src.indexOf('http')===0&&src.indexOf(location.origin)!==0)return;
      var AC=window.AudioContext||window.webkitAudioContext;
      if(!AC)return;
      var ctx=new AC();
      var node=ctx.createMediaElementSource(el);
      var hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=100;
      var eq=ctx.createBiquadFilter();eq.type='peaking';eq.frequency.value=2350;eq.Q.value=1.1;eq.gain.value=4.0;
      var cmp=ctx.createDynamicsCompressor();cmp.threshold.value=-20;cmp.ratio.value=4.5;
      node.connect(hp);hp.connect(eq);eq.connect(cmp);cmp.connect(ctx.destination);
      el.__veloxAudio=ctx;
    }catch(e){}
  }

  function applyTo(el){
    if(!el)return;
    setPitch(el,state.pitchLock);
    var nativeTarget=Math.min(state.speed,state.browserMax);
    try{
      if(Math.abs(el.playbackRate-nativeTarget)>0.01)el.playbackRate=nativeTarget;
    }catch(e){}
    if(state.antiReset&&!el.__veloxGuarded){
      el.__veloxGuarded=true;
      el.addEventListener('ratechange',function(){
        var expected=Math.min(state.speed,state.browserMax);
        if(state.antiReset&&Math.abs(el.playbackRate-expected)>0.05){
          setTimeout(function(){try{el.playbackRate=expected;setPitch(el,state.pitchLock);}catch(e){}},16);
        }
      });
    }
    if(state.vocalBoost&&!el.paused)enhanceAudio(el);
    if(el.tagName==='VIDEO'&&'autoPictureInPicture'in el){
      try{el.autoPictureInPicture=state.autoPiP;}catch(e){}
    }
  }

  function tickBridge(now){
    if(state.speed>state.browserMax){
      if(!state.lastTick)state.lastTick=now;
      var dt=(now-state.lastTick)/1000;
      state.lastTick=now;
      var extra=state.speed-state.browserMax;
      if(dt>0&&dt<0.25){
        var list=collectMedia(document,[]);
        for(var i=0;i<list.length;i++){
          var m=list[i];
          if(!m.paused&&!m.ended&&isFinite(m.duration)){
            try{m.currentTime=Math.min(m.duration,m.currentTime+extra*dt);}catch(e){}
          }
        }
      }
    }else{
      state.lastTick=0;
    }
    state.bridgeId=requestAnimationFrame(tickBridge);
  }
  state.bridgeId=requestAnimationFrame(tickBridge);

  var host=document.createElement('div');
  host.id='velox-floating-hud';
  host.style.cssText='position:fixed;${posStyle}z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
  var shadow=host.attachShadow({mode:'open'});

  var wrap=document.createElement('div');
  wrap.style.cssText='background:rgba(7,8,13,0.95);backdrop-filter:blur(12px);border:1px solid rgba(0,240,255,0.4);border-radius:10px;padding:10px;color:#E6F1FF;box-shadow:0 0 24px rgba(0,240,255,0.18);width:240px;box-sizing:border-box;';

  var row=document.createElement('div');
  row.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;';

  var title=document.createElement('span');
  title.textContent='VELOX HUD';
  title.style.cssText='font-size:12px;font-weight:700;letter-spacing:0.06em;color:#00F0FF;';

  var readout=document.createElement('span');
  readout.style.cssText='font-family:ui-monospace,monospace;font-size:18px;font-weight:700;color:#00F0FF;';

  function makeBtn(label,bg,border,fg){
    var b=document.createElement('button');
    b.type='button';
    b.textContent=label;
    b.style.cssText='min-height:36px;border:1px solid '+(border||'#293858')+';background:'+(bg||'#151B2B')+';color:'+(fg||'#E6F1FF')+';border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;padding:0 6px;box-sizing:border-box;';
    return b;
  }

  var minBtn=makeBtn('Hide');
  minBtn.style.minHeight='30px';
  minBtn.style.padding='0 8px';
  minBtn.addEventListener('click',function(){
    state.visible=!state.visible;
    host.style.display=state.visible?'block':'none';
  });

  row.appendChild(title);
  row.appendChild(readout);
  row.appendChild(minBtn);
  wrap.appendChild(row);

  var grid=document.createElement('div');
  grid.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px;';
  var presets=[1,2,4,8,12,16,20];
  for(var p=0;p<presets.length;p++){
    (function(val){
      var isMax=val===20;
      var btn=makeBtn(val+'x',isMax?'#FF2A6D':'#151B2B',isMax?'#FF2A6D':'#293858',isMax?'#FFFFFF':'#E6F1FF');
      btn.addEventListener('click',function(){
        state.speed=Math.min(state.maxSpeed,val);
        syncAll();
      });
      grid.appendChild(btn);
    })(presets[p]);
  }
  var stepBtn=makeBtn('+1x');
  stepBtn.addEventListener('click',function(){
    state.speed=Math.min(state.maxSpeed,Math.round((state.speed+1)*100)/100);
    syncAll();
  });
  grid.appendChild(stepBtn);
  wrap.appendChild(grid);

  var foot=document.createElement('div');
  foot.style.cssText='display:flex;gap:6px;';
  var pitchBtn=makeBtn('Pitch Lock: ON');
  pitchBtn.style.flex='1';
  pitchBtn.style.fontSize='11px';
  pitchBtn.addEventListener('click',function(){
    state.pitchLock=!state.pitchLock;
    syncAll();
  });
  var pipBtn=makeBtn('PiP');
  pipBtn.style.flex='1';
  pipBtn.style.fontSize='11px';
  pipBtn.addEventListener('click',function(){
    var v=collectMedia(document,[])[0];
    if(v&&v.requestPictureInPicture){
      if(document.pictureInPictureElement)document.exitPictureInPicture();
      else v.requestPictureInPicture().catch(function(){});
    }
  });
  var autoPipBtn=makeBtn('Auto PiP: ON');
  autoPipBtn.style.flex='1';
  autoPipBtn.style.fontSize='10px';
  autoPipBtn.addEventListener('click',function(){
    state.autoPiP=!state.autoPiP;
    syncAll();
  });
  var sbBtn=makeBtn('Sponsor: ON');
  sbBtn.style.flex='1';
  sbBtn.style.fontSize='10px';
  sbBtn.addEventListener('click',function(){
    state.sponsorBlock=!state.sponsorBlock;
    syncAll();
  });
  var adBtn=makeBtn('AdBlock: ON');
  adBtn.style.flex='1';
  adBtn.style.fontSize='10px';
  adBtn.addEventListener('click',function(){
    state.adBlock=!state.adBlock;
    syncAdStyle();
    syncAll();
  });
  foot.appendChild(pitchBtn);
  foot.appendChild(pipBtn);
  wrap.appendChild(foot);

  var foot2=document.createElement('div');
  foot2.style.cssText='display:flex;gap:4px;margin-top:6px;';
  foot2.appendChild(autoPipBtn);
  foot2.appendChild(sbBtn);
  foot2.appendChild(adBtn);
  wrap.appendChild(foot2);

  shadow.appendChild(wrap);
  document.documentElement.appendChild(host);

  var adStyleEl=document.createElement('style');
  adStyleEl.id='velox-adblock-style';
  function syncAdStyle(){
    if(state.adBlock){
      adStyleEl.textContent='.ytp-ad-overlay-container,.ytp-ad-image-overlay,.ytp-ad-text-overlay,ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-display-ad-renderer,.ad-container,ins.adsbygoogle{display:none!important;}';
      if(!adStyleEl.parentNode&&document.head)document.head.appendChild(adStyleEl);
    }else if(adStyleEl.parentNode){
      adStyleEl.parentNode.removeChild(adStyleEl);
    }
  }
  syncAdStyle();

  function getYtId(){
    try{
      if(location.hostname.indexOf('youtube.com')===-1)return '';
      var u=new URL(location.href);
      var v=u.searchParams.get('v');
      if(v)return v;
      var m=u.pathname.match(new RegExp('/shorts/([a-zA-Z0-9_-]{6,15})'));
      return m?m[1]:'';
    }catch(e){return '';}
  }

  function refreshSponsorSegments(){
    if(!state.sponsorBlock)return;
    var vid=getYtId();
    if(!vid||vid===state.sponsorVideoId)return;
    state.sponsorVideoId=vid;
    state.sponsorSegs=[];
    try{
      fetch('https://sponsor.ajay.app/api/skipSegments?videoID='+encodeURIComponent(vid)+'&categories='+encodeURIComponent('["sponsor","selfpromo","interaction"]'))
        .then(function(r){return r.ok?r.json():[];})
        .then(function(d){if(Array.isArray(d)&&state.sponsorVideoId===vid)state.sponsorSegs=d;})
        .catch(function(){});
    }catch(e){}
  }

  setInterval(function(){
    if(state.adBlock){
      var skipSel='.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,.ytp-ad-skip-button-slot button,[aria-label*="Skip ad"]';
      var skipBtn=document.querySelector(skipSel);
      if(skipBtn&&typeof skipBtn.click==='function'){try{skipBtn.click();}catch(e){}}
      var adShowing=document.querySelector('.html5-video-player.ad-showing,.html5-video-player.ad-interrupting');
      var vids=collectMedia(document,[]);
      if(adShowing&&vids.length>0){
        var av=vids[0];
        if(av&&av.tagName==='VIDEO'){
          state.adMuted=true;
          try{av.muted=true;av.playbackRate=16;if(isFinite(av.duration)&&av.duration>1&&av.currentTime<av.duration-0.5){av.currentTime=av.duration-0.2;}}catch(e){}
        }
      }else if(state.adMuted&&vids.length>0){
        state.adMuted=false;
        try{vids[0].muted=false;}catch(e){}
        syncAll();
      }
    }
    if(state.sponsorBlock){
      refreshSponsorSegments();
      if(state.sponsorSegs.length>0){
        var list=collectMedia(document,[]);
        var mv=list[0];
        if(mv&&!mv.paused&&!document.querySelector('.ad-showing')){
          var t=mv.currentTime;
          for(var k=0;k<state.sponsorSegs.length;k++){
            var seg=state.sponsorSegs[k].segment;
            if(seg&&t>=seg[0]&&t<seg[1]-0.35){
              try{mv.currentTime=seg[1];}catch(e){}
              break;
            }
          }
        }
      }
    }
  },350);

  function triggerActivePiP(){
    var list=collectMedia(document,[]);
    var active=null;
    for(var i=0;i<list.length;i++){
      if(list[i].tagName==='VIDEO'&&!list[i].paused&&!list[i].ended){active=list[i];break;}
    }
    if(!active){
      for(var j=0;j<list.length;j++){if(list[j].tagName==='VIDEO'){active=list[j];break;}}
    }
    if(active&&active.requestPictureInPicture&&!document.pictureInPictureElement){
      active.requestPictureInPicture().catch(function(){});
    }
  }

  function syncMediaSessionPiP(){
    try{
      if(navigator.mediaSession&&typeof navigator.mediaSession.setActionHandler==='function'){
        navigator.mediaSession.setActionHandler('enterpictureinpicture',state.autoPiP?triggerActivePiP:null);
      }
    }catch(e){}
  }

  document.addEventListener('visibilitychange',function(){
    if(state.autoPiP&&document.visibilityState==='hidden'){
      var list=collectMedia(document,[]);
      for(var i=0;i<list.length;i++){
        var m=list[i];
        if(m.tagName==='VIDEO'&&!m.paused&&!m.ended&&m.requestPictureInPicture&&!document.pictureInPictureElement){
          m.requestPictureInPicture().catch(function(){});
          break;
        }
      }
    }
  });

  function syncAll(){
    var list=collectMedia(document,[]);
    for(var i=0;i<list.length;i++)applyTo(list[i]);
    readout.textContent=state.speed.toFixed(2)+'x';
    readout.style.color=state.speed>12?'#FF2A6D':'#00F0FF';
    pitchBtn.textContent=state.pitchLock?'Pitch Lock: ON':'Pitch Lock: OFF';
    autoPipBtn.textContent=state.autoPiP?'Auto-PiP: ON':'Auto-PiP: OFF';
    autoPipBtn.style.borderColor=state.autoPiP?'#00F0FF':'#293858';
    autoPipBtn.style.color=state.autoPiP?'#00F0FF':'#8A9BB8';
    sbBtn.textContent=state.sponsorBlock?'Sponsor: ON':'Sponsor: OFF';
    sbBtn.style.borderColor=state.sponsorBlock?'#00F0FF':'#293858';
    sbBtn.style.color=state.sponsorBlock?'#00F0FF':'#8A9BB8';
    adBtn.textContent=state.adBlock?'AdBlock: ON':'AdBlock: OFF';
    adBtn.style.borderColor=state.adBlock?'#00F0FF':'#293858';
    adBtn.style.color=state.adBlock?'#00F0FF':'#8A9BB8';
    syncMediaSessionPiP();
  }

  var obs=new MutationObserver(function(){syncAll();});
  if(document.body)obs.observe(document.body,{childList:true,subtree:true});

  window.__veloxOverlay={
    toggle:function(){state.visible=!state.visible;host.style.display=state.visible?'block':'none';syncAll();},
    setSpeed:function(s){state.speed=Math.max(0.25,Math.min(20,s));syncAll();}
  };
  syncAll();
})();`;
}

/**
 * Produces a single-line bookmarklet URI ready to copy or bookmark on Brave,
 * DuckDuckGo, Safari, Chrome, and Firefox.
 */
export function buildBookmarkletUri(config: InjectorConfig): string {
  const raw = buildOverlayCoreScript(config)
    .replace(/\n+/g, '')
    .replace(/\s{2,}/g, ' ');
  return `javascript:${encodeURIComponent(raw)}`;
}

/**
 * Produces a full mobile/desktop Userscript (.user.js) compatible with Brave
 * (Tampermonkey/Violentmonkey), iOS Safari (Userscripts/Stay), and Android Kiwi/Firefox.
 */
export function buildUserscriptFile(config: InjectorConfig, rules: SiteRule[]): string {
  const enabledRules = rules.filter((r) => r.enabled);
  const matches =
    enabledRules.length > 0
      ? enabledRules.map((r) => `// @match        *://*.${r.domain}/*`).join('\n')
      : '// @match        *://*/*';

  return `// ==UserScript==
// @name         Velox Ultra-Speed & Pitch Controller
// @namespace    velox.speed.controller
// @version      1.1.0
// @description  Enable smooth up to 20x playback with pitch preservation across Brave, DuckDuckGo, Safari, and Chrome video players.
${matches}
// @grant        none
// @run-at       document-idle
// ==/UserScript==

${buildOverlayCoreScript(config)}
`;
}

/**
 * Produces an Apple Shortcuts "Run JavaScript on Webpage" payload (requires completion() call).
 */
export function buildIOSShortcutScript(config: InjectorConfig): string {
  return `${buildOverlayCoreScript(config)}
if (typeof completion === 'function') {
  completion(true);
}`;
}

/**
 * Mounts an interactive in-app preview of the Floating HUD directly via typed DOM
 * APIs (no dynamic eval or Function constructor) so security policies stay strict.
 */
export function mountVeloxPreviewHud(config: InjectorConfig): void {
  const existing = document.getElementById('velox-floating-hud');
  if (existing) {
    existing.style.display = existing.style.display === 'none' ? 'block' : 'none';
    return;
  }

  const { effectiveSpeed } = resolveEffectiveBridgeConfig(config);
  let activeSpeed = effectiveSpeed;

  const host = document.createElement('div');
  host.id = 'velox-floating-hud';
  host.style.cssText =
    'position:fixed;bottom:calc(16px + env(safe-area-inset-bottom));right:16px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,sans-serif;';
  const shadow = host.attachShadow({ mode: 'open' });

  const wrap = document.createElement('div');
  wrap.style.cssText =
    'background:rgba(7,8,13,0.95);backdrop-filter:blur(12px);border:1px solid rgba(0,240,255,0.4);border-radius:10px;padding:10px;color:#E6F1FF;box-shadow:0 0 24px rgba(0,240,255,0.18);width:240px;box-sizing:border-box;';

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;';

  const title = document.createElement('span');
  title.textContent = 'VELOX HUD';
  title.style.cssText = 'font-size:12px;font-weight:700;letter-spacing:0.06em;color:#00F0FF;';

  const readout = document.createElement('span');
  readout.style.cssText = 'font-family:ui-monospace,monospace;font-size:18px;font-weight:700;color:#00F0FF;';

  const makeBtn = (label: string, bg = '#151B2B', border = '#293858', fg = '#E6F1FF') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = `min-height:36px;border:1px solid ${border};background:${bg};color:${fg};border-radius:6px;font-size:12px;font-weight:600;cursor:pointer;padding:0 6px;box-sizing:border-box;`;
    return b;
  };

  const applySpeedToPageMedia = () => {
    const list = Array.from(document.querySelectorAll('video,audio')) as HTMLMediaElement[];
    for (const el of list) {
      try {
        el.playbackRate = Math.min(16, Math.max(0.25, activeSpeed));
        if ('preservesPitch' in el) {
          el.preservesPitch = config.preservePitch;
        }
      } catch {
        // Ignore media elements rejecting custom rates
      }
    }
    readout.textContent = `${activeSpeed.toFixed(2)}x`;
    readout.style.color = activeSpeed > 12 ? '#FF2A6D' : '#00F0FF';
  };

  const closeBtn = makeBtn('Close');
  closeBtn.style.minHeight = '30px';
  closeBtn.style.padding = '0 8px';
  closeBtn.addEventListener('click', () => {
    host.remove();
  });

  row.append(title, readout, closeBtn);
  wrap.appendChild(row);

  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;';
  for (const val of [1, 2, 4, 8, 12, 16, 20]) {
    const isMax = val === 20;
    const btn = makeBtn(
      `${val}x`,
      isMax ? '#FF2A6D' : '#151B2B',
      isMax ? '#FF2A6D' : '#293858',
      isMax ? '#FFFFFF' : '#E6F1FF'
    );
    btn.addEventListener('click', () => {
      activeSpeed = Math.min(config.maxSpeed, val);
      applySpeedToPageMedia();
    });
    grid.appendChild(btn);
  }
  const stepBtn = makeBtn('+1x');
  stepBtn.addEventListener('click', () => {
    activeSpeed = Math.min(config.maxSpeed, Math.round((activeSpeed + 1) * 100) / 100);
    applySpeedToPageMedia();
  });
  grid.appendChild(stepBtn);
  wrap.appendChild(grid);

  shadow.appendChild(wrap);
  document.documentElement.appendChild(host);
  applySpeedToPageMedia();
}

