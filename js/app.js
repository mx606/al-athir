/* =====================================================
   الأثير | المنطق الرئيسي
   الإعدادات في js/config.js
   ===================================================== */

(function () {
  "use strict";

  /* ================================================
     عناصر الصفحة
     ================================================ */
  const $ = (id) => document.getElementById(id);
  const audio      = $("audio");
  const playBtn    = $("playBtn");
  const player     = $("player");
  const statusEl   = $("status");
  const nowEl      = $("nowPlaying");
  const reciterEl  = $("nowReciter");
  const liveBadge  = $("liveBadge");
  const liveText   = $("liveText");
  const volume     = $("volume");
  const volumeBox  = $("volumeBox");
  const muteBtn    = $("muteBtn");
  const clockEl    = $("clock");
  const vizEl      = $("visualizer");
  const onAirEl    = $("onAir");
  const sleepInfo  = $("sleepInfo");
  const sleepSel   = $("sleepSelect");
  const listEl     = $("scheduleList");
  const autoplayEl = $("autoplay");
  const installBtn = $("installBtn");
  const themeBtn   = $("themeBtn");
  const focusBtn   = $("focusBtn");
  const focusExit  = $("focusExit");
  const shareBtn   = $("shareBtn");
  const waBtn      = $("waBtn");
  const metaTheme  = document.querySelector('meta[name="theme-color"]');

  /* ================================================
     التخزين المحلي (مع حماية لو المتصفح منعه)
     ================================================ */
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v === null ? fallback : v;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch (e) {}
    }
  };

  /* ================================================
     الحالة
     ================================================ */
  let isPlaying = false;
  let retryTimer = null;
  let startedAt = null;
  let onAirTimer = null;
  let sleepEnd = null;
  let sleepTimer = null;
  let deferredInstall = null;

  /* ================================================
     أدوات مساعدة
     ================================================ */
  const pad = (n) => String(n).padStart(2, "0");

  function formatDuration(totalSeconds) {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function toMinutes(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }

  /* ================================================
     المؤثر البصري
     ================================================ */
  for (let i = 0; i < 24; i++) {
    const bar = document.createElement("span");
    bar.className = "bar";
    bar.style.width = "4px";
    vizEl.appendChild(bar);
  }

  /* ================================================
     واجهة المستخدم
     ================================================ */
  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", !!isError);
  }

  function setLive(state) {
    // state: "on" | "off" | "warn"
    liveBadge.classList.remove("on", "warn");
    if (state === "on") liveBadge.classList.add("on");
    if (state === "warn") liveBadge.classList.add("warn");
    liveText.textContent =
      state === "on" ? "على الهواء" :
      state === "warn" ? "اتصال ضعيف" : "غير متصل";
  }

  function setLoading(loading) {
    playBtn.classList.toggle("loading", loading);
  }

  function setPlayingUI(playing) {
    isPlaying = playing;
    player.classList.toggle("playing", playing);
    playBtn.setAttribute("aria-label", playing ? "إيقاف البث" : "تشغيل البث");
    setLive(playing ? "on" : "off");
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    }
  }

  function updateVolumeFill() {
    volume.style.setProperty("--val", (volume.value * 100) + "%");
  }

  function pulseButton() {
    playBtn.classList.remove("ripple");
    void playBtn.offsetWidth; // إعادة تشغيل الأنيميشن
    playBtn.classList.add("ripple");
  }

  function fadeNow(text) {
    nowEl.style.opacity = "0";
    setTimeout(() => {
      nowEl.textContent = text;
      nowEl.style.opacity = "1";
    }, 180);
  }

  /* ================================================
     التشغيل والإيقاف
     ================================================ */
  async function play() {
    if (!CONFIG.streamUrl) {
      setStatus("رابط البث غير مضاف", true);
      return;
    }
    try {
      clearTimeout(retryTimer);
      if (audio.src !== CONFIG.streamUrl) audio.src = CONFIG.streamUrl;
      setLoading(true);
      setStatus("جاري الاتصال بالبث...");
      await audio.play();
    } catch (err) {
      setLoading(false);
      setPlayingUI(false);
      if (err && err.name === "NotAllowedError") {
        setStatus("اضغط زر التشغيل لبدء البث");
      } else {
        setStatus("تعذر تشغيل البث، تحقق من الإنترنت", true);
      }
    }
  }

  function stop(message) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    setLoading(false);
    setPlayingUI(false);
    stopOnAirTimer();
    setStatus(message || "");
    fadeNow("تم إيقاف البث");
  }

  playBtn.addEventListener("click", () => {
    pulseButton();
    if (isPlaying) stop();
    else play();
  });

  audio.addEventListener("playing", () => {
    setLoading(false);
    setPlayingUI(true);
    setStatus("");
    fadeNow(CONFIG.stationName);
    startOnAirTimer();
    updateMediaSession();
    renderSchedule();
  });

  audio.addEventListener("waiting", () => {
    setLoading(true);
    setLive("warn");
    setStatus("جاري التحميل...");
  });

  audio.addEventListener("stalled", () => {
    setLive("warn");
    setStatus("ضعف في الاتصال...", true);
  });

  audio.addEventListener("error", () => {
    if (!isPlaying) return;
    setLoading(false);
    setPlayingUI(false);
    setStatus("انقطع البث، جاري إعادة المحاولة...", true);
    retryTimer = setTimeout(play, 4000);
  });

  /* ================================================
     مدة البث
     ================================================ */
  function startOnAirTimer() {
    startedAt = Date.now();
    clearInterval(onAirTimer);
    onAirTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      onAirEl.textContent = "مدة البث " + formatDuration(secs);
    }, 1000);
  }

  function stopOnAirTimer() {
    clearInterval(onAirTimer);
    startedAt = null;
    onAirEl.textContent = "مدة البث 00:00:00";
  }

  /* ================================================
     مؤقت النوم
     ================================================ */
  sleepSel.addEventListener("change", () => {
    const minutes = parseInt(sleepSel.value, 10);
    clearInterval(sleepTimer);
    if (!minutes) {
      sleepEnd = null;
      sleepInfo.textContent = "";
      return;
    }
    sleepEnd = Date.now() + minutes * 60 * 1000;
    sleepTimer = setInterval(updateSleep, 1000);
    updateSleep();
  });

  function updateSleep() {
    if (!sleepEnd) return;
    const remaining = Math.max(0, Math.floor((sleepEnd - Date.now()) / 1000));
    if (remaining === 0) {
      clearInterval(sleepTimer);
      sleepEnd = null;
      sleepSel.value = "0";
      sleepInfo.textContent = "";
      stop("تم إيقاف البث بعد انتهاء مؤقت النوم");
      return;
    }
    sleepInfo.textContent = "ينام بعد " + formatDuration(remaining);
  }

  /* ================================================
     الصوت والكتم
     ================================================ */
  function setMuted(muted) {
    audio.muted = muted;
    volumeBox.classList.toggle("muted", muted);
    muteBtn.setAttribute("aria-label", muted ? "إلغاء الكتم" : "كتم الصوت");
  }

  volume.addEventListener("input", () => {
    audio.volume = parseFloat(volume.value);
    store.set("volume", volume.value);
    updateVolumeFill();
    if (audio.muted && parseFloat(volume.value) > 0) setMuted(false);
  });

  muteBtn.addEventListener("click", () => setMuted(!audio.muted));

  /* ================================================
     الساعة (توقيت القاهرة)
     ================================================ */
  const clockFormatter = new Intl.DateTimeFormat("ar-EG", {
    timeZone: CONFIG.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });

  const minuteFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: CONFIG.timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });

  function cairoMinutesNow() {
    const parts = minuteFormatter.formatToParts(new Date());
    const h = parseInt(parts.find((p) => p.type === "hour").value, 10);
    const m = parseInt(parts.find((p) => p.type === "minute").value, 10);
    return h * 60 + m;
  }

  function tickClock() {
    clockEl.textContent = clockFormatter.format(new Date());
  }

  /* ================================================
     جدول البرامج
     ================================================ */
  function renderSchedule() {
    listEl.innerHTML = "";
    const items = [...CONFIG.schedule].sort((a, b) => toMinutes(a.time) - toMinutes(b.time));

    if (items.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "لم يُضف جدول البرامج بعد";
      listEl.appendChild(li);
      setNowFromSchedule(null);
      return;
    }

    const now = cairoMinutesNow();
    let currentIdx = -1;
    for (let i = 0; i < items.length; i++) {
      if (toMinutes(items[i].time) <= now) currentIdx = i;
    }
    // قبل أول برنامج في اليوم، يبقى آخر برنامج من اليوم اللي فات
    if (currentIdx === -1) currentIdx = items.length - 1;
    const nextIdx = (currentIdx + 1) % items.length;

    items.forEach((item, i) => {
      const li = document.createElement("li");
      if (i === currentIdx) li.classList.add("current");
      if (i === nextIdx) li.classList.add("next");

      const time = document.createElement("span");
      time.className = "time";
      time.textContent = item.time;

      const prog = document.createElement("span");
      prog.className = "prog";
      prog.textContent = item.title;
      if (item.reciter) {
        const small = document.createElement("small");
        small.textContent = item.reciter;
        prog.appendChild(small);
      }

      li.appendChild(time);
      li.appendChild(prog);
      listEl.appendChild(li);
    });

    setNowFromSchedule(items[currentIdx]);
  }

  function setNowFromSchedule(program) {
    if (program) {
      reciterEl.textContent = program.reciter ? "القارئ: " + program.reciter : "";
      if (isPlaying) fadeNow(program.title);
    } else {
      reciterEl.textContent = CONFIG.nowReciter ? "القارئ: " + CONFIG.nowReciter : "";
    }
    updateMediaSession();
  }

  /* ================================================
     Media Session (شاشة القفل والسماعات)
     ================================================ */
  function updateMediaSession() {
    if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: nowEl.textContent || CONFIG.stationName,
      artist: reciterEl.textContent.replace("القارئ: ", "") || "الأثير",
      album: "إذاعة القرآن الكريم من القاهرة"
    });
  }

  if ("mediaSession" in navigator) {
    navigator.mediaSession.setActionHandler("play", play);
    navigator.mediaSession.setActionHandler("pause", () => stop());
  }

  /* ================================================
     الوضع الليلي والنهاري
     ================================================ */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    metaTheme.setAttribute("content", theme === "light" ? "#eef7f3" : "#0b1f1a");
    themeBtn.setAttribute("aria-pressed", theme === "light" ? "true" : "false");
  }

  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    applyTheme(next);
    store.set("theme", next);
    document.documentElement.classList.remove("theme-changing");
    void document.documentElement.offsetWidth;
    document.documentElement.classList.add("theme-changing");
    window.setTimeout(() => {
      document.documentElement.classList.remove("theme-changing");
    }, 500);
  });

  /* ================================================
     وضع التركيز
     ================================================ */
  function toggleFocus(force) {
    const on = typeof force === "boolean" ? force : !document.body.classList.contains("focus-mode");
    document.body.classList.toggle("focus-mode", on);
    focusBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  focusBtn.addEventListener("click", () => toggleFocus());
  focusExit.addEventListener("click", () => toggleFocus(false));

  /* ================================================
     المشاركة
     ================================================ */
  shareBtn.addEventListener("click", async () => {
    const data = { title: CONFIG.stationName, text: CONFIG.shareText, url: CONFIG.shareUrl };
    if (navigator.share) {
      try { await navigator.share(data); } catch (e) {}
      return;
    }
    try {
      await navigator.clipboard.writeText(CONFIG.shareText + " " + CONFIG.shareUrl);
      setStatus("تم نسخ رابط المشاركة");
    } catch (e) {
      setStatus("تعذر النسخ، انسخ الرابط يدوياً: " + CONFIG.shareUrl);
    }
  });

  waBtn.addEventListener("click", () => {
    const text = encodeURIComponent(CONFIG.shareText + " " + CONFIG.shareUrl);
    window.open("https://wa.me/?text=" + text, "_blank", "noopener");
  });

  /* ================================================
     التشغيل التلقائي
     ================================================ */
  autoplayEl.checked = store.get("autoplay", "0") === "1";
  autoplayEl.addEventListener("change", () => {
    store.set("autoplay", autoplayEl.checked ? "1" : "0");
  });

  /* ================================================
     تثبيت التطبيق (PWA)
     ================================================ */
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
    installBtn.style.display = "inline-block";
  });

  installBtn.addEventListener("click", async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    installBtn.style.display = "none";
  });

  window.addEventListener("appinstalled", () => {
    installBtn.style.display = "none";
  });

  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  /* ================================================
     حالة الاتصال بالإنترنت
     ================================================ */
  window.addEventListener("offline", () => {
    setLive("warn");
    setStatus("لا يوجد اتصال بالإنترنت", true);
  });

  window.addEventListener("online", () => {
    setStatus("عاد الاتصال بالإنترنت");
    if (isPlaying) play();
  });

  /* ================================================
     اختصارات لوحة المفاتيح
     ================================================ */
  document.addEventListener("keydown", (e) => {
    if (e.target !== document.body) return;
    if (e.code === "Space") { e.preventDefault(); playBtn.click(); }
    if (e.key === "m" || e.key === "M") setMuted(!audio.muted);
    if (e.key === "f" || e.key === "F") toggleFocus();
    if (e.key === "Escape") toggleFocus(false);
  });

  /* ================================================
     التهيئة
     ================================================ */
  audio.volume = parseFloat(store.get("volume", "0.8"));
  volume.value = audio.volume;
  updateVolumeFill();

  applyTheme(store.get("theme", "dark"));

  tickClock();
  setInterval(tickClock, 1000);
  renderSchedule();
  setInterval(renderSchedule, 30000);

  if (autoplayEl.checked) play();
})();
