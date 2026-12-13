/* =====================================================
   الأثير | جلب جدول البرامج من موقع إذاعة القرآن الكريم
   المصدر: api.misrquran.gov.eg (RadioProgrammeSchedule/GetByDay)
   لو الجلب فشل، الصفحة بتستخدم CONFIG.schedule من config.js
   ===================================================== */

(function () {
  "use strict";

  const API_URL = "https://api.misrquran.gov.eg/api/RadioProgrammeSchedule/GetByDay";
  const REFRESH_MS = 10 * 60 * 1000; // تحديث كل 10 دقايق

  // أسماء الحقول المحتملة في الرد (الـ API ممكن يرجّع أي واحد منهم)
  const TIME_KEYS   = ["time", "startTime", "StartTime", "fromTime", "FromTime", "from", "Time"];
  const TITLE_KEYS  = ["title", "programName", "ProgramName", "programmeName", "ProgrammeName", "name", "Name"];
  const READER_KEYS = ["reciter", "readerName", "ReaderName", "reader", "Reciter"];

  function pick(obj, keys) {
    for (const k of keys) {
      const v = obj[k];
      if (v !== null && v !== undefined && v !== "" && typeof v !== "object") return String(v);
    }
    return "";
  }

  // يحوّل أي صيغة وقت لـ "HH:MM"
  function toHHMM(value) {
    const s = String(value || "");
    // ISO مثل 2026-12-13T05:00:00 أو وقت عادي مثل 05:00:00
    const iso = s.match(/T(\d{1,2}):(\d{2})/);
    if (iso) return String(iso[1]).padStart(2, "0") + ":" + iso[2];
    const plain = s.match(/(\d{1,2}):(\d{2})/);
    if (plain) return String(plain[1]).padStart(2, "0") + ":" + plain[2];
    return "";
  }

  function extractList(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      return data.data || data.Data || data.result || data.Result || data.items || [];
    }
    return [];
  }

  async function loadSchedule() {
    try {
      const res = await fetch(API_URL, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);

      const data = await res.json();
      const items = extractList(data)
        .map((it) => ({
          time: toHHMM(pick(it, TIME_KEYS)),
          title: pick(it, TITLE_KEYS),
          reciter: pick(it, READER_KEYS)
        }))
        .filter((x) => x.time && x.title);

      if (items.length) {
        // app.js بيقرأ CONFIG.schedule كل 30 ثانية، فالتحديث بيظهر تلقائي
        CONFIG.schedule = items;
      } else {
        console.warn("الأثير: الرد من الـ API مفيهوش برامج بالشكل المتوقع", data);
      }
    } catch (err) {
      console.warn("الأثير: تعذر تحميل الجدول من الموقع، هيتم استخدام الجدول المحلي", err);
    }
  }

  loadSchedule();
  setInterval(loadSchedule, REFRESH_MS);
})();
