// Content script: draws Miso the cat on tracked sites and plays the warn/pounce animations.
//
// It never decides anything on its own. The worker sends:
//   { type: 'status', leftMs, warnBeforeMs, phase, ... }  -> schedule warn + pounce from now
//   { type: 'pause' }                                     -> stop the clock, hide the cat
// When the pounce animation ends, status.pounceStyle decides what happens:
//   'close'          -> send { type: 'pounced' } and the worker closes the tab
//   'cover' / 'sign' -> block the page until a status arrives that isn't 'pounce' (refill or snooze)
(() => {
  if (window.__focusCatLoaded) return; // guard against double injection
  window.__focusCatLoaded = true;

  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage) return;

  const CAT_SVG = `
    <svg viewBox="0 0 120 100" aria-hidden="true">
      <path class="tail" d="M98 70 C 120 64, 120 34, 106 24" />
      <ellipse class="fur" cx="86" cy="84" rx="15" ry="9" />
      <ellipse class="fur" cx="70" cy="70" rx="32" ry="20" />
      <ellipse class="belly" cx="62" cy="78" rx="16" ry="9" />
      <polygon class="fur" points="20,44 22,22 37,37" />
      <polygon class="fur" points="37,37 50,21 54,44" />
      <polygon class="ear" points="24,38 25,28 32,35" />
      <polygon class="ear" points="41,35 48,27 49,38" />
      <circle class="fur" cx="37" cy="54" r="19" />
      <g class="eyes">
        <ellipse class="eye" cx="29" cy="53" rx="4" ry="5.5" />
        <ellipse class="eye" cx="44" cy="53" rx="4" ry="5.5" />
        <ellipse class="pupil" cx="29" cy="53.5" rx="1.6" ry="4.2" />
        <ellipse class="pupil" cx="44" cy="53.5" rx="1.6" ry="4.2" />
      </g>
      <polygon class="nose" points="34.5,61 39.5,61 37,64" />
      <path class="whisker" d="M30 64 L12 61 M30 66 L13 68 M44 64 L60 61 M44 66 L59 68" />
      <ellipse class="paw" cx="32" cy="90" rx="8" ry="5" />
      <ellipse class="paw" cx="49" cy="91" rx="8" ry="5" />
    </svg>`;

  const SLASH_SVG = `
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <path class="slash" d="M40 30 L120 170" />
      <path class="slash" d="M80 20 L160 160" />
      <path class="slash" d="M120 15 L190 140" />
    </svg>`;

  const host = document.createElement('focus-cat');
  // !important so a page stylesheet (or a quick edit in DevTools) can't hide it.
  const HOST_CSS = ['all: initial', 'position: fixed', 'inset: 0', 'pointer-events: none', 'z-index: 2147483647',
    'display: block', 'visibility: visible', 'opacity: 1'].map((d) => `${d} !important`).join('; ');
  host.style.cssText = HOST_CSS;
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial;
        --fur: #34343e; --belly: #4a4a56; --ear: #e8a0b0; --eye: #c9ec5c; --paw: #f2efe9; --whisker: #cfcfd6; }
      :host([data-cat="orange"]) { --fur: #e08a3c; --belly: #f2b878; --ear: #f4a7a0; --eye: #7fc46a; --paw: #fff4e6; --whisker: #fff4e6; }
      :host([data-cat="grey"]) { --fur: #8d93a0; --belly: #b3b8c2; --eye: #f2c14e; --whisker: #eef0f4; }
      :host([data-cat="white"]) { --fur: #f4f1ec; --belly: #ffffff; --ear: #f0b3c0; --eye: #7cc3f0; --paw: #ffffff; --whisker: #9b948c; }
      :host([data-cat="sphynx"]) { --fur: #e9c2ad; --belly: #f3d6c6; --ear: #d98f8f; --eye: #6fb7e8; --paw: #f3d6c6; --whisker: transparent; }
      * { box-sizing: border-box; }
      .perch {
        position: fixed; right: 28px; bottom: -6px; width: 132px; height: 110px;
        transform: translateY(130%); transition: transform 450ms cubic-bezier(.2,.9,.3,1.3);
      }
      .perch.shown { transform: translateY(0); }
      .cat { width: 100%; height: 100%; transform-origin: 50% 100%; pointer-events: auto; cursor: pointer; }
      .cat svg { width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 4px 6px rgba(0,0,0,.35)); }
      .fur { fill: var(--fur); }
      .belly { fill: var(--belly); }
      .ear { fill: var(--ear); }
      .eye { fill: var(--eye); }
      .pupil { fill: #111; }
      .nose { fill: var(--ear); }
      .paw { fill: var(--paw); }
      .whisker { stroke: var(--whisker); stroke-width: 1.2; stroke-linecap: round; fill: none; }
      .tail { stroke: var(--fur); stroke-width: 9; stroke-linecap: round; fill: none;
              transform-origin: 98px 70px; animation: swish 2.4s ease-in-out infinite; }
      .eyes { transform-origin: 37px 53px; animation: blink 5s infinite; }
      @keyframes swish { 0%,100% { transform: rotate(0deg); } 50% { transform: rotate(14deg); } }
      @keyframes blink { 0%,94%,100% { transform: scaleY(1); } 97% { transform: scaleY(.1); } }

      .bubble {
        position: absolute; right: 96px; bottom: 92px; white-space: nowrap;
        font: 600 14px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
        color: #1d1d22; background: #fffdf7; border-radius: 14px; padding: 8px 12px;
        box-shadow: 0 6px 18px rgba(0,0,0,.25); opacity: 0; transform: translateY(6px);
        transition: opacity 200ms, transform 200ms;
      }
      .bubble::after {
        content: ""; position: absolute; right: 10px; bottom: -7px; border: 8px solid transparent;
        border-top-color: #fffdf7; border-bottom: 0;
      }
      .bubble.shown { opacity: 1; transform: translateY(0); }

      .slashes { position: fixed; left: 50%; top: 50%; width: 260px; height: 260px;
                 transform: translate(-50%, -50%); opacity: 0; }
      .slashes svg { width: 100%; height: 100%; }
      .slash { stroke: #ff4d6d; stroke-width: 12; stroke-linecap: round; fill: none;
               stroke-dasharray: 170; stroke-dashoffset: 170; }

      .curtain {
        position: fixed; inset: 0; display: grid; place-items: center; text-align: center;
        background: rgba(18,18,24,.92); color: #fffdf7; opacity: 0; pointer-events: none;
        font: 700 34px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif;
        transition: opacity 300ms;
      }
      .curtain small { display: block; margin-top: 10px; font-weight: 500; font-size: 16px; opacity: .75; }
      .curtain.shown { opacity: 1; pointer-events: auto; }
      .curtain > div { display: none; }
      .curtain[data-style="close"] .close-msg,
      .curtain[data-style="cover"] .cover-msg,
      .curtain[data-style="sign"] .sign-msg { display: block; }
      .curtain[data-style="cover"] { background: #f7ecd9; color: #2a2230; place-items: start center; }
      .cover-msg .cat-big { position: fixed; inset: 12vh 4vw 0; }
      .cover-msg .say { position: relative; padding-top: 4vh; }
      .cover-msg svg, .sign-msg svg { width: 100%; height: 100%; overflow: visible; }
      .sign-msg .board {
        display: inline-block; padding: 22px 34px; border-radius: 10px; background: #f3d9a4; color: #3b2412;
        border: 6px solid #8a5a2b; box-shadow: 0 10px 30px rgba(0,0,0,.45); transform: rotate(-3deg);
        font: 900 clamp(28px, 6vw, 64px)/1.05 system-ui, -apple-system, "Segoe UI", sans-serif;
        letter-spacing: .02em; text-transform: uppercase; max-width: 9.5em;
      }
      .sign-msg .posts { display: flex; justify-content: center; gap: 70px; height: 46px; }
      .sign-msg .posts i { width: 10px; background: #8a5a2b; border-radius: 0 0 4px 4px; }
      .sign-msg .cat-sign { width: 220px; height: 183px; margin: -10px auto 0; }
      .eater { position: fixed; left: 0; top: 0; width: 120px; height: 100px; display: none; pointer-events: none; }
      .eater.on { display: block; }
      .eater svg { width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 4px 6px rgba(0,0,0,.35)); }
      .eater b { position: absolute; left: -10px; top: -26px; font: 800 18px system-ui, sans-serif;
                 color: #2a2230; background: #fffdf7; border-radius: 10px; padding: 2px 8px; }
      .curtain.ate { cursor: none; }
      @media (prefers-reduced-motion: reduce) {
        .perch, .curtain { transition: none; }
        .tail, .eyes { animation: none; }
      }
    </style>
    <div class="perch">
      <div class="bubble"></div>
      <div class="cat" title="Focus Cat">${CAT_SVG}</div>
    </div>
    <div class="slashes">${SLASH_SVG}</div>
    <div class="curtain" role="alert">
      <div class="close-msg">Break's over.<small>Back to work. Miso has spoken.</small></div>
      <div class="cover-msg"><div class="cat-big">${CAT_SVG}</div>
        <div class="say">Miso is lying on this page.<small>Close the tab. She gets up once you've been away a while.</small></div></div>
      <div class="sign-msg"><div class="board"></div>
        <div class="posts"><i></i><i></i></div><div class="cat-sign">${CAT_SVG}</div>
        <small>This page is closed until your break budget refills.</small></div>
    </div>
    <div class="eater">${CAT_SVG}<b>gulp.</b></div>`;
  const parent = document.body ?? document.documentElement;
  parent.appendChild(host);

  // Deleting the overlay or editing its style in DevTools just puts it back. Only the host
  // and its parent are watched, so the page's own DOM churn costs nothing here.
  // shortcut: disabling the extension or removing the parent element still gets around it; it's a nudge, not a lock.
  const hostCss = host.style.cssText; // as the browser normalised it
  const guard = () => {
    if (!host.isConnected) parent.appendChild(host);
    if (host.style.cssText !== hostCss) host.style.cssText = HOST_CSS;
  };
  new MutationObserver(guard).observe(parent, { childList: true });
  new MutationObserver(guard).observe(host, { attributes: true });

  const $ = (sel) => root.querySelector(sel);
  const perch = $('.perch');
  const cat = $('.cat');
  const bubble = $('.bubble');
  const curtain = $('.curtain');
  const slashes = $('.slashes');
  const eater = $('.eater');

  let warnTimer = null;
  let pounceTimer = null;
  let bubbleTimer = null;
  let deadline = 0;  // Date.now() at which the budget runs out
  let pouncing = false;
  let pounceRun = 0; // bumped on reset so a stalled animation can't resume later
  let style = 'close'; // pounceStyle from the latest status
  let blocked = false; // a 'cover' or 'sign' screen is up

  function clearTimers() {
    clearTimeout(warnTimer);
    clearTimeout(pounceTimer);
    clearInterval(bubbleTimer);
    warnTimer = pounceTimer = bubbleTimer = null;
  }

  function say(text) {
    bubble.textContent = text;
    bubble.classList.add('shown');
  }

  function timeLeftText() {
    const ms = deadline - Date.now();
    if (ms <= 60 * 1000) return 'Under a minute left…';
    const min = Math.ceil(ms / 60000);
    return `${min} minutes left. I'm watching.`;
  }

  function showWarn() {
    perch.classList.add('shown');
    say(timeLeftText());
    clearInterval(bubbleTimer);
    bubbleTimer = setInterval(() => say(timeLeftText()), 15 * 1000);
  }

  function hideCat() {
    perch.classList.remove('shown');
    bubble.classList.remove('shown');
  }

  function reset() {
    pouncing = false;
    pounceRun++;
    cancelAnims(cat, slashes, ...root.querySelectorAll('.slash'));
    curtain.classList.remove('shown');
    unblock();
    hideCat();
  }

  const cancelAnims = (...els) => els.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Swallow keys and scrolling so the page underneath can't be used.
  const SIGNS = [
    'Time to lock in', 'Back to work', 'Feed is closed', 'Not today', 'Go do the thing',
    'Scroll later', 'Break is over', 'Future you says thanks',
  ];
  const BLOCKED_EVENTS = ['keydown', 'keypress', 'wheel', 'touchmove'];
  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  function block() {
    blocked = true;
    $('.board').textContent = SIGNS[Math.floor(Math.random() * SIGNS.length)];
    cancelAnims(cat, slashes); // the screen has its own cat
    hideCat();
    for (const m of document.querySelectorAll('video, audio')) m.pause();
    curtain.addEventListener('mousemove', onTease);
    for (const t of BLOCKED_EVENTS) {
      addEventListener(t, swallow, { capture: true, passive: false });
    }
  }
  // Move the pointer on a blocked page and the cat's eyes follow it for a few seconds
  // (any longer would be its own distraction), then it leaps over and eats it:
  // the cursor stays hidden over this tab until the block lifts.
  const STARE_MS = 3000;
  let eaten = false;
  let stareTimer = null;
  let pointer = { x: 0, y: 0 };

  function lookAt(x, y) {
    const svg = curtain.querySelector(`.${style}-msg svg`);
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const k = Math.min(r.width / 120, r.height / 100); // viewBox 120x100, centred ("meet")
    const left = r.left + (r.width - 120 * k) / 2;
    const top = r.top + (r.height - 100 * k) / 2;
    for (const p of svg.querySelectorAll('.pupil')) {
      const a = Math.atan2(y - (top + 53.5 * k), x - (left + Number(p.getAttribute('cx')) * k));
      p.style.transform = `translate(${Math.cos(a) * 2}px, ${Math.sin(a) * 1.4}px)`;
    }
  }
  function onTease(e) {
    if (eaten) return;
    pointer = { x: e.clientX, y: e.clientY };
    lookAt(pointer.x, pointer.y);
    stareTimer ??= setTimeout(() => eatPointer(pointer.x, pointer.y), STARE_MS);
  }
  async function eatPointer(x, y) {
    if (!blocked || eaten) return;
    eaten = true;
    const run = pounceRun;
    eater.classList.add('on');
    if (!reducedMotion()) {
      const from = `translate(${innerWidth / 2 - 60}px, ${innerHeight}px) scale(.6)`;
      const mid = `translate(${(innerWidth / 2 + x) / 2 - 60}px, ${Math.min(y, innerHeight / 2) - 160}px) scale(1)`;
      const to = `translate(${x - 37}px, ${y - 62}px) scale(1.15)`; // mouth lands on the pointer
      await eater.animate(
        [{ transform: from }, { transform: mid, offset: 0.5 }, { transform: to }],
        { duration: 450, easing: 'cubic-bezier(.3,0,.4,1)', fill: 'forwards' },
      ).finished.catch(() => {});
    }
    if (run !== pounceRun || !blocked) return;
    curtain.classList.add('ate');
    crunch();
    await wait(1200);
    if (run !== pounceRun) return;
    hideEater();
  }
  // Three quick bites of filtered noise, made on the spot with Web Audio: no sound files,
  // no permissions. Silently skipped if the browser's autoplay rules say no.
  function crunch() {
    try {
      const ac = new AudioContext();
      const len = Math.floor(ac.sampleRate * 0.09);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
      for (let k = 0; k < 3; k++) {
        const bite = ac.createBufferSource();
        bite.buffer = buf;
        bite.playbackRate.value = 0.75 + k * 0.12;
        const tone = ac.createBiquadFilter();
        tone.type = 'bandpass';
        tone.frequency.value = 700 + k * 250;
        const vol = ac.createGain();
        vol.gain.value = 0.5;
        bite.connect(tone).connect(vol).connect(ac.destination);
        bite.start(ac.currentTime + k * 0.2);
      }
      setTimeout(() => ac.close(), 1200);
    } catch {
      // No audio available; the cat eats quietly.
    }
  }

  function hideEater() {
    cancelAnims(eater);
    eater.classList.remove('on');
  }

  function unblock() {
    if (!blocked) return;
    blocked = false;
    curtain.removeEventListener('mousemove', onTease);
    clearTimeout(stareTimer);
    stareTimer = null;
    for (const p of curtain.querySelectorAll('.pupil')) p.style.transform = '';
    curtain.classList.remove('ate');
    hideEater();
    eaten = false;
    for (const t of BLOCKED_EVENTS) {
      removeEventListener(t, swallow, { capture: true });
    }
  }

  function onStatus(st) {
    if (st.pounceStyle) style = st.pounceStyle;
    if (st.catLook) host.dataset.cat = st.catLook;
    if (blocked && st.phase !== 'pounce') reset(); // budget refilled or snoozed: get off the page
    if (pouncing) return;
    clearTimers();
    deadline = Date.now() + st.leftMs;
    if (st.phase === 'pounce') {
      // Came back with an empty budget: a beat to see the cat, then pounce.
      perch.classList.add('shown');
      say("Nope. Budget's empty.");
      pounceTimer = setTimeout(pounce, 1400);
      return;
    }
    if (st.phase === 'warn') showWarn();
    else {
      hideCat();
      warnTimer = setTimeout(showWarn, st.leftMs - st.warnBeforeMs);
    }
    pounceTimer = setTimeout(pounce, st.leftMs);
  }

  function onPause() {
    if (pouncing) return; // let the animation finish; the worker decides whether to close
    clearTimers();
    hideCat();
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function pounce() {
    if (pouncing) return;
    pouncing = true;
    clearTimers();
    bubble.classList.remove('shown');
    perch.classList.add('shown');

    // Animations don't advance while the tab is hidden (no frames are drawn), so never
    // wait on them forever. Timers still fire in background tabs, just throttled.
    const run = pounceRun;
    await Promise.race([playPounce(run).catch(() => {}), wait(8000)]);
    if (run !== pounceRun) return; // a snooze reset us mid-animation
    curtain.dataset.style = style;
    curtain.classList.add('shown');
    if (style !== 'close') {
      block(); // stays up; the worker's next non-pounce status lifts it
      return;
    }
    await wait(1400);

    let reply = null;
    try {
      reply = await runtime.sendMessage({ type: 'pounced' });
    } catch {
      // Extension was reloaded or removed; nothing will close us, so clean up.
    }
    // If the worker refused (e.g. a snooze landed mid-pounce), go back to normal and
    // ask for a fresh status, since the one sent during the animation was ignored.
    if (!reply?.closed) {
      reset();
      hello();
    }
  }

  // Each await is a point where reset() may have happened; `live()` stops a stale run there.
  // reset() also cancels running animations, which rejects their .finished and ends the run.
  async function playPounce(run) {
    const live = () => run === pounceRun;
    if (!reducedMotion()) {
      await wait(450); // let the perch finish sliding in
      if (!live()) return;
      const opts = { fill: 'forwards' };
      // Crouch.
      await cat.animate(
        [{ transform: 'scale(1, 1)' }, { transform: 'scale(1.06, .8)' }],
        { ...opts, duration: 300, easing: 'ease-out' },
      ).finished;
      // Butt wiggle.
      await cat.animate(
        [
          { transform: 'scale(1.06, .8) rotate(0deg)' },
          { transform: 'scale(1.06, .8) rotate(5deg)' },
          { transform: 'scale(1.06, .8) rotate(-5deg)' },
          { transform: 'scale(1.06, .8) rotate(5deg)' },
          { transform: 'scale(1.06, .8) rotate(0deg)' },
        ],
        { ...opts, duration: 650 },
      ).finished;
      if (!live()) return;
      // Leap to the middle of the screen in an arc.
      const r = cat.getBoundingClientRect();
      const dx = innerWidth / 2 - (r.left + r.width / 2);
      const dy = innerHeight / 2 - (r.top + r.height / 2);
      await cat.animate(
        [
          { transform: 'translate(0, 0) scale(1.06, .8) rotate(0deg)' },
          { transform: `translate(${dx * 0.5}px, ${dy - 140}px) scale(1.9) rotate(-14deg)`, offset: 0.55 },
          { transform: `translate(${dx}px, ${dy}px) scale(2.6) rotate(0deg)` },
        ],
        { ...opts, duration: 620, easing: 'cubic-bezier(.3,0,.4,1)' },
      ).finished;
      // Swipe.
      slashes.animate([{ opacity: 0 }, { opacity: 1 }], { ...opts, duration: 80 });
      const strokes = [...root.querySelectorAll('.slash')].map((path, i) =>
        path.animate([{ strokeDashoffset: 170 }, { strokeDashoffset: 0 }], {
          ...opts, duration: 160, delay: i * 90, easing: 'ease-in',
        }).finished,
      );
      await Promise.all(strokes);
      await wait(250);
    }
  }

  cat.addEventListener('click', () => bubble.classList.remove('shown'));

  function handle(msg) {
    if (msg?.type === 'status') onStatus(msg);
    else if (msg?.type === 'pause') onPause();
  }

  function hello() {
    try {
      runtime.sendMessage({ type: 'hello' }).then(handle, () => {});
    } catch {
      // Extension context invalidated (it was reloaded while this page was open).
    }
  }

  runtime.onMessage.addListener(handle);
  hello();
})();
