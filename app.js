/* Version: 2.1.0 */
(() => {
  "use strict";

  const APP_VERSION = "2.1.0";
  const STORAGE_KEY = "vivaldi_sidebar_widgets_v2";
  const LEGACY_STORAGE_KEY = "vivaldi_sidebar_widgets_v1";
  const WEATHER_CACHE_KEY = "vivaldi_sidebar_weather_cache_v1";
  const LITCAL_CACHE_PREFIX = "vivaldi_sidebar_litcal_v1_";

  const TZ_OPTIONS = [
    ["local", "System Local"],
    ["America/New_York", "New York (ET)"],
    ["America/Chicago", "Chicago (CT)"],
    ["America/Denver", "Denver (MT)"],
    ["America/Los_Angeles", "Los Angeles (PT)"],
    ["Europe/London", "London (GMT/BST)"],
    ["Europe/Rome", "Rome / Vatican (CET)"],
    ["Asia/Tokyo", "Tokyo (JST)"],
    ["UTC", "UTC"],
  ];

  const WMO_MAP = {
    0: ["Clear sky", "sun"], 1: ["Mainly clear", "sun"], 2: ["Partly cloudy", "partly"], 3: ["Overcast", "cloud"],
    45: ["Foggy", "fog"], 48: ["Rime fog", "fog"], 51: ["Light drizzle", "rain"], 53: ["Drizzle", "rain"],
    55: ["Dense drizzle", "rain"], 61: ["Light rain", "rain"], 63: ["Rain", "rain"], 65: ["Heavy rain", "rain"],
    71: ["Light snow", "snow"], 73: ["Snow", "snow"], 75: ["Heavy snow", "snow"], 77: ["Snow grains", "snow"],
    80: ["Rain showers", "rain"], 81: ["Showers", "rain"], 82: ["Heavy showers", "rain"],
    85: ["Snow showers", "snow"], 86: ["Heavy snow showers", "snow"],
    95: ["Thunderstorm", "storm"], 96: ["Storm & hail", "storm"], 99: ["Heavy storm", "storm"],
  };

  const LIT_COLORS = {
    green: "#22c55e", purple: "#9333ea", white: "#f8fafc", red: "#ef4444", rose: "#f472b6", black: "#475569",
  };

  const QUOTES = [
    ["Pray, hope, and don't worry. Worry is useless.", "St. Padre Pio"],
    ["Be who God meant you to be and you will set the world on fire.", "St. Catherine of Siena"],
    ["To fall in love with God is the greatest romance; to seek him the greatest adventure.", "St. Augustine"],
    ["Not all of us can do great things. But we can do small things with great love.", "St. Teresa of Calcutta"],
    ["The Lord is my shepherd; there is nothing I shall want.", "Psalm 23:1"],
    ["Do not be afraid, for I am with you; do not be anxious, for I am your God.", "Isaiah 41:10"],
    ["Nothing is small in the service of God.", "St. Francis de Sales"],
    ["Let nothing disturb you, nothing frighten you; all things are passing: God never changes.", "St. Teresa of Avila"],
    ["Preach the Gospel at all times. When necessary, use words.", "attr. St. Francis of Assisi"],
    ["For where two or three are gathered together in my name, there am I in the midst of them.", "Matthew 18:20"],
  ];

  const WIDGET_DEFS = {
    clock: { name: "Clock", defaultConfig: () => ({ hour24: false, showSeconds: true, timezone: "local" }) },
    calendar: { name: "Mini Calendar", defaultConfig: () => ({ weekStart: 0, syncDateMode: "both" }) },
    weather: { name: "Weather", defaultConfig: () => ({ location: null, tempUnit: "fahrenheit", windUnit: "mph" }) },
    liturgical: { name: "Catholic Lectionary", defaultConfig: () => ({ calendar: "general" }) },
    notes: { name: "Quick Notes", defaultConfig: () => ({ title: "Quick Notes", text: "" }) },
    todo: { name: "Todo List", defaultConfig: () => ({ title: "Todo", items: [] }) },
    timer: { name: "Focus Timer", defaultConfig: () => ({ focusMins: 25, breakMins: 5 }) },
    stopwatch: { name: "Stopwatch", defaultConfig: () => ({}) },
    countdown: { name: "Countdown", defaultConfig: () => ({ title: "Christmas", targetDate: `${new Date().getFullYear()}-12-25` }) },
    quote: { name: "Daily Quote", defaultConfig: () => ({ index: null }) },
    habits: { name: "Habit Tracker", defaultConfig: () => ({ items: [{ text: "Morning Prayer", streak: 0, lastDate: "" }] }) },
    links: { name: "Quick Links", defaultConfig: () => ({ items: [{ label: "flench.me", url: "https://flench.me" }, { label: "USCCB", url: "https://bible.usccb.org" }] }) },
    calc: { name: "Calculator", defaultConfig: () => ({}) },
    converter: { name: "Unit Converter", defaultConfig: () => ({ unit1: "F", unit2: "C", value: "72" }) },
    worldclock: { name: "World Clock", defaultConfig: () => ({ zones: ["America/New_York", "Europe/London", "Europe/Rome"] }) },
  };

  function makeId() {
    return "w_" + Math.random().toString(36).slice(2, 9);
  }

  function createDefaultSettings() {
    return {
      theme: "dark",
      accent: "#f0f0f0",
      compact: false,
      widgets: [
        { id: makeId(), type: "clock", config: WIDGET_DEFS.clock.defaultConfig() },
        { id: makeId(), type: "calendar", config: WIDGET_DEFS.calendar.defaultConfig() },
        { id: makeId(), type: "weather", config: WIDGET_DEFS.weather.defaultConfig() },
        { id: makeId(), type: "liturgical", config: WIDGET_DEFS.liturgical.defaultConfig() },
      ],
    };
  }

  let settings = loadSettings();
  let editMode = false;
  let viewDate = new Date();
  let selectedDate = new Date();
  let dragIndex = null;
  const runtimeState = new Map(); // per-instance transient state (timer, stopwatch, weatherData, calc)

  const el = (id) => document.getElementById(id);
  const pad2 = (n) => String(n).padStart(2, "0");
  const toIsoDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const isSameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.widgets)) {
          return { ...createDefaultSettings(), ...parsed };
        }
      }
      // Migrate v1 settings if present
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const leg = JSON.parse(legacyRaw);
        const def = createDefaultSettings();
        def.theme = leg.theme || "dark";
        def.accent = leg.accent || "#f0f0f0";
        def.compact = Boolean(leg.compact);
        const widgets = [];
        const vis = leg.visible || { clock: true, calendar: true, weather: true, liturgical: true };
        if (vis.clock !== false) widgets.push({ id: makeId(), type: "clock", config: { hour24: Boolean(leg.hour24), showSeconds: leg.showSeconds !== false, timezone: leg.timezone || "local" } });
        if (vis.calendar !== false) widgets.push({ id: makeId(), type: "calendar", config: { weekStart: Number(leg.weekStart) || 0, syncDateMode: leg.syncDateMode || "both" } });
        if (vis.weather !== false) widgets.push({ id: makeId(), type: "weather", config: { location: leg.weatherLocation || null, tempUnit: leg.tempUnit || "fahrenheit", windUnit: leg.windUnit || "mph" } });
        if (vis.liturgical !== false) widgets.push({ id: makeId(), type: "liturgical", config: { calendar: leg.litCalendar || "general" } });
        def.widgets = widgets;
        return def;
      }
    } catch {
      // Ignore parse errors
    }
    return createDefaultSettings();
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }

  function applyAppearance() {
    const root = document.documentElement;
    let resolved = settings.theme;
    if (resolved === "system") {
      resolved = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    root.setAttribute("data-theme", resolved);
    root.setAttribute("data-compact", String(Boolean(settings.compact)));
    const effectiveAccent = resolved === "light" && settings.accent === "#f0f0f0" ? "#0f3d91" : settings.accent;
    root.style.setProperty("--accent", effectiveAccent);
    root.style.setProperty("--accent-fg", effectiveAccent === "#f0f0f0" ? "#050505" : "#ffffff");
  }

  // ---------- Calendar Sync Helpers ----------
  function getSyncFlags() {
    const cal = settings.widgets.find((w) => w.type === "calendar");
    const mode = cal ? cal.config.syncDateMode || "both" : "none";
    return {
      weather: mode === "both" || mode === "weather",
      liturgical: mode === "both" || mode === "liturgical",
    };
  }

  function resetToToday() {
    viewDate = new Date();
    selectedDate = new Date();
    renderAllWidgets();
  }

  // ---------- SVG Helpers ----------
  function weatherSvg(kind, size = 32) {
    const c = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
    if (kind === "sun") return `<svg ${c}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
    if (kind === "partly") return `<svg ${c}><path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.95 11.65A4 4 0 0 0 8.5 9.5"/><path d="M17.5 19H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 19z"/></svg>`;
    if (kind === "rain") return `<svg ${c}><path d="M17.5 16H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 16z"/><path d="M9 19l-1 3M13 19l-1 3M17 19l-1 3"/></svg>`;
    if (kind === "snow") return `<svg ${c}><path d="M17.5 15H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 15z"/><path d="M9 19h.01M13 20h.01M17 19h.01"/></svg>`;
    if (kind === "storm") return `<svg ${c}><path d="M17.5 15H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 15z"/><polyline points="13 15 10 20 14 20 11 23"/></svg>`;
    if (kind === "fog") return `<svg ${c}><path d="M4 10h16M4 14h16M6 18h12"/></svg>`;
    return `<svg ${c}><path d="M17.5 19H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 19z"/></svg>`;
  }

  // ---------- Liturgical Helpers ----------
  function getLiturgicalYearNumber(date) {
    const y = date.getFullYear();
    const christmas = new Date(y, 11, 25);
    const daysToSun = christmas.getDay() === 0 ? 7 : christmas.getDay();
    const advent1 = new Date(y, 11, 25 - daysToSun - 21);
    return date >= advent1 ? y + 1 : y;
  }

  function getLectionaryCycles(date) {
    const n = getLiturgicalYearNumber(date);
    const sunday = ["Year C", "Year A", "Year B"][n % 3];
    const weekday = n % 2 === 1 ? "Year I" : "Year II";
    return `${sunday} · Weekday ${weekday}`;
  }

  function computeFallbackLiturgical(date) {
    const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const d1 = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d1 - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m1 = Math.floor((a + 11 * h + 22 * l) / 451);
    const easter = new Date(y, Math.floor((h + l - 7 * m1 + 114) / 31) - 1, ((h + l - 7 * m1 + 114) % 31) + 1);
    const ashWed = new Date(easter); ashWed.setDate(easter.getDate() - 46);
    const pentecost = new Date(easter); pentecost.setDate(easter.getDate() + 49);
    const christmas = new Date(y, 11, 25);
    const daysToSun = christmas.getDay() === 0 ? 7 : christmas.getDay();
    const advent1 = new Date(y, 11, 25 - daysToSun - 21);

    let season = "Ordinary Time", color = "green";
    if (date >= advent1 && date < christmas) { season = "Advent"; color = "purple"; }
    else if ((m === 12 && d >= 25) || (m === 1 && d <= 12)) { season = "Christmas"; color = "white"; }
    else if (date >= ashWed && date < easter) { season = "Lent"; color = "purple"; }
    else if (date >= easter && date <= pentecost) { season = "Easter"; color = "white"; }

    const weekdayName = date.toLocaleDateString("en-US", { weekday: "long" });
    return {
      name: `${weekdayName} in ${season}`,
      season,
      color,
      rank: date.getDay() === 0 ? "Sunday" : "Feria",
      cycle: getLectionaryCycles(date),
      readings: null,
      others: [],
    };
  }

  async function fetchDailyReadings(date) {
    const yyyy = date.getFullYear(), mm = pad2(date.getMonth() + 1), dd = pad2(date.getDate());
    const cacheKey = `${LITCAL_CACHE_PREFIX}readings_${yyyy}-${mm}-${dd}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && cached.readings) return cached;
    } catch {}
    try {
      const res = await fetch(`https://cpbjr.github.io/catholic-readings-api/readings/${yyyy}/${mm}-${dd}.json`);
      if (!res.ok) return null;
      const data = await res.json();
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      return data;
    } catch { return null; }
  }

  async function fetchLitCalYear(year, calType) {
    const cacheKey = `${LITCAL_CACHE_PREFIX}${calType}_${year}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && Array.isArray(cached.litcal)) return cached.litcal;
    } catch {}
    const base = calType === "USA"
      ? "https://litcal.johnromanodorazio.com/api/v5/calendar/nation/USA"
      : "https://litcal.johnromanodorazio.com/api/v5/calendar";
    const res = await fetch(`${base}?locale=en&year=${year}&year_type=CIVIL`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    try { localStorage.setItem(cacheKey, JSON.stringify({ litcal: data.litcal || [] })); } catch {}
    return data.litcal || [];
  }

  // ---------- Widget Renderers ----------
  function renderWidgetBody(widget, card) {
    const cfg = widget.config;
    const type = widget.type;

    if (type === "clock") {
      card.classList.add("clock-card");
      card.innerHTML = `
        <div class="clock-top"><span class="greeting"></span><span class="tz-pill"></span></div>
        <div class="clock-time-row"><span class="clock-time">--:--</span><div class="clock-sub"><span class="clock-ampm"></span><span class="clock-seconds"></span></div></div>
        <div class="clock-date"></div>
      `;
      updateClockCard(card, cfg);
      return;
    }

    if (type === "calendar") {
      card.classList.add("calendar-card");
      const year = viewDate.getFullYear(), month = viewDate.getMonth(), today = new Date();
      const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(year, month, 1));
      card.innerHTML = `
        <div class="widget-header">
          <h2 class="widget-title">${monthLabel}</h2>
          <div class="calendar-controls">
            <button type="button" class="mini-btn" data-act="prev" title="Previous month">&lsaquo;</button>
            <button type="button" class="mini-btn today-btn" data-act="today" title="Jump to today">Today</button>
            <button type="button" class="mini-btn" data-act="next" title="Next month">&rsaquo;</button>
          </div>
        </div>
        <div class="calendar-weekdays"></div>
        <div class="calendar-grid"></div>
      `;
      card.querySelector('[data-act="prev"]').onclick = () => { viewDate = new Date(year, month - 1, 1); renderAllWidgets(); };
      card.querySelector('[data-act="next"]').onclick = () => { viewDate = new Date(year, month + 1, 1); renderAllWidgets(); };
      card.querySelector('[data-act="today"]').onclick = resetToToday;

      const weekdaysBase = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
      const start = Number(cfg.weekStart) || 0;
      const wdEl = card.querySelector(".calendar-weekdays");
      for (let i = 0; i < 7; i++) {
        const s = document.createElement("span");
        s.textContent = weekdaysBase[(start + i) % 7];
        wdEl.appendChild(s);
      }

      const first = new Date(year, month, 1);
      const offset = (first.getDay() - start + 7) % 7;
      const gridStart = new Date(year, month, 1 - offset);
      const gridEl = card.querySelector(".calendar-grid");
      for (let i = 0; i < 42; i++) {
        const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cal-day";
        btn.textContent = String(cellDate.getDate());
        if (cellDate.getMonth() !== month) btn.classList.add("other-month");
        if (isSameDay(cellDate, today)) btn.classList.add("is-today");
        if (isSameDay(cellDate, selectedDate)) btn.classList.add("is-selected");
        btn.onclick = () => {
          selectedDate = new Date(cellDate);
          if (cellDate.getMonth() !== month || cellDate.getFullYear() !== year) {
            viewDate = new Date(cellDate.getFullYear(), cellDate.getMonth(), 1);
          }
          renderAllWidgets();
        };
        gridEl.appendChild(btn);
      }
      return;
    }

    if (type === "weather") {
      card.classList.add("weather-card");
      card.innerHTML = `
        <div class="widget-header">
          <div class="weather-loc-wrap">
            <svg class="inline-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <span class="widget-title weather-location">${cfg.location ? cfg.location.name : "Choose location"}</span>
          </div>
          <button type="button" class="mini-btn" data-act="refresh" title="Refresh weather">&#8635;</button>
        </div>
        <div class="weather-slot"></div>
      `;
      card.querySelector('[data-act="refresh"]').onclick = () => loadWeatherForCard(widget, card, true);
      loadWeatherForCard(widget, card, false);
      return;
    }

    if (type === "liturgical") {
      card.classList.add("liturgical-card");
      card.innerHTML = `
        <div class="liturgical-accent-bar"></div>
        <div class="widget-header">
          <div class="liturgical-badge-row"><span class="liturgical-dot"></span><span class="liturgical-season">Liturgical Day</span></div>
          <span class="liturgical-rank">--</span>
        </div>
        <div class="liturgical-date-note hidden"><span class="lit-view-date"></span><button type="button" class="link-btn" data-act="today">Today</button></div>
        <h3 class="liturgical-title">Loading...</h3>
        <div class="liturgical-meta"></div>
        <div class="readings-section">
          <div class="readings-header">Daily Mass Readings</div>
          <ul class="readings-list"></ul>
          <div class="readings-links">
            <a href="https://bible.usccb.org/daily-bible-reading" target="_blank" rel="noopener noreferrer" class="ext-pill usccb-link">USCCB Readings &#8599;</a>
            <a href="https://universalis.com/mass.htm" target="_blank" rel="noopener noreferrer" class="ext-pill univ-link">Universalis &#8599;</a>
          </div>
        </div>
      `;
      card.querySelector('[data-act="today"]').onclick = resetToToday;
      loadLiturgicalForCard(widget, card);
      return;
    }

    if (type === "notes") {
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">${escapeHtml(cfg.title || "Quick Notes")}</h2><button type="button" class="mini-btn" data-act="clear">Clear</button></div>
        <textarea class="w-textarea" placeholder="Type a note...">${escapeHtml(cfg.text || "")}</textarea>
        <div class="notes-footer"><span class="char-count">${(cfg.text || "").length} chars</span><span>Saved</span></div>
      `;
      const ta = card.querySelector("textarea");
      const cc = card.querySelector(".char-count");
      ta.oninput = () => {
        cfg.text = ta.value;
        cc.textContent = `${ta.value.length} chars`;
        saveSettings();
      };
      card.querySelector('[data-act="clear"]').onclick = () => {
        cfg.text = "";
        ta.value = "";
        cc.textContent = "0 chars";
        saveSettings();
      };
      return;
    }

    if (type === "todo") {
      if (!Array.isArray(cfg.items)) cfg.items = [];
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">${escapeHtml(cfg.title || "Todo")}</h2><button type="button" class="mini-btn" data-act="cleardone">Clear Done</button></div>
        <div class="w-row"><input type="text" class="w-input" placeholder="Add task..." /><button type="button" class="mini-btn" data-act="add">+</button></div>
        <ul class="todo-list"></ul>
      `;
      const input = card.querySelector("input");
      const list = card.querySelector(".todo-list");
      const renderTodos = () => {
        list.innerHTML = "";
        cfg.items.forEach((item, idx) => {
          const li = document.createElement("li");
          li.className = `todo-item${item.done ? " done" : ""}`;
          const lbl = document.createElement("label");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = Boolean(item.done);
          cb.onchange = () => { item.done = cb.checked; saveSettings(); renderTodos(); };
          const sp = document.createElement("span");
          sp.textContent = item.text;
          lbl.append(cb, sp);
          const del = document.createElement("button");
          del.type = "button";
          del.className = "mini-btn";
          del.textContent = "×";
          del.onclick = () => { cfg.items.splice(idx, 1); saveSettings(); renderTodos(); };
          li.append(lbl, del);
          list.appendChild(li);
        });
      };
      const addTodo = () => {
        const v = input.value.trim();
        if (!v) return;
        cfg.items.push({ text: v, done: false });
        input.value = "";
        saveSettings();
        renderTodos();
      };
      card.querySelector('[data-act="add"]').onclick = addTodo;
      input.onkeydown = (e) => { if (e.key === "Enter") addTodo(); };
      card.querySelector('[data-act="cleardone"]').onclick = () => {
        cfg.items = cfg.items.filter((i) => !i.done);
        saveSettings();
        renderTodos();
      };
      renderTodos();
      return;
    }

    if (type === "timer") {
      let st = runtimeState.get(widget.id);
      if (!st) {
        st = { mode: "focus", remaining: (cfg.focusMins || 25) * 60, running: false, interval: null };
        runtimeState.set(widget.id, st);
      }
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Focus Timer</h2><span class="tz-pill timer-mode">${st.mode === "focus" ? "Focus" : "Break"}</span></div>
        <div class="big-mono timer-readout"></div>
        <div class="timer-controls">
          <button type="button" class="pill-btn" data-act="toggle">${st.running ? "Pause" : "Start"}</button>
          <button type="button" class="mini-btn" data-act="reset">Reset</button>
          <button type="button" class="mini-btn" data-act="switch">Switch</button>
        </div>
      `;
      const readout = card.querySelector(".timer-readout");
      const modeEl = card.querySelector(".timer-mode");
      const toggleBtn = card.querySelector('[data-act="toggle"]');
      const paint = () => {
        const mins = Math.floor(st.remaining / 60), secs = st.remaining % 60;
        readout.textContent = `${pad2(mins)}:${pad2(secs)}`;
        modeEl.textContent = st.mode === "focus" ? "Focus" : "Break";
        toggleBtn.textContent = st.running ? "Pause" : "Start";
      };
      toggleBtn.onclick = () => {
        if (st.running) {
          clearInterval(st.interval); st.running = false;
        } else {
          st.running = true;
          st.interval = setInterval(() => {
            if (st.remaining > 0) { st.remaining--; }
            else {
              clearInterval(st.interval); st.running = false;
              st.mode = st.mode === "focus" ? "break" : "focus";
              st.remaining = (st.mode === "focus" ? (cfg.focusMins || 25) : (cfg.breakMins || 5)) * 60;
            }
            if (document.body.contains(readout)) paint();
          }, 1000);
        }
        paint();
      };
      card.querySelector('[data-act="reset"]').onclick = () => {
        clearInterval(st.interval); st.running = false;
        st.remaining = (st.mode === "focus" ? (cfg.focusMins || 25) : (cfg.breakMins || 5)) * 60;
        paint();
      };
      card.querySelector('[data-act="switch"]').onclick = () => {
        clearInterval(st.interval); st.running = false;
        st.mode = st.mode === "focus" ? "break" : "focus";
        st.remaining = (st.mode === "focus" ? (cfg.focusMins || 25) : (cfg.breakMins || 5)) * 60;
        paint();
      };
      paint();
      return;
    }

    if (type === "stopwatch") {
      let st = runtimeState.get(widget.id);
      if (!st) {
        st = { elapsedMs: 0, lastTick: 0, running: false, interval: null, laps: [] };
        runtimeState.set(widget.id, st);
      }
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Stopwatch</h2></div>
        <div class="big-mono sw-readout">00:00.0</div>
        <div class="timer-controls">
          <button type="button" class="pill-btn" data-act="toggle">${st.running ? "Pause" : "Start"}</button>
          <button type="button" class="mini-btn" data-act="lap">Lap</button>
          <button type="button" class="mini-btn" data-act="reset">Reset</button>
        </div>
        <ul class="lap-list hidden"></ul>
      `;
      const readout = card.querySelector(".sw-readout");
      const lapList = card.querySelector(".lap-list");
      const toggleBtn = card.querySelector('[data-act="toggle"]');
      const fmt = (ms) => {
        const tenths = Math.floor(ms / 100) % 10;
        const totalSec = Math.floor(ms / 1000);
        return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}.${tenths}`;
      };
      const paint = () => {
        const now = st.running ? st.elapsedMs + (Date.now() - st.lastTick) : st.elapsedMs;
        readout.textContent = fmt(now);
        toggleBtn.textContent = st.running ? "Pause" : "Start";
        lapList.classList.toggle("hidden", st.laps.length === 0);
        lapList.innerHTML = st.laps.map((l, idx) => `<li><span>Lap ${idx + 1}</span><span>${l}</span></li>`).join("");
      };
      toggleBtn.onclick = () => {
        if (st.running) {
          st.elapsedMs += Date.now() - st.lastTick;
          clearInterval(st.interval); st.running = false;
        } else {
          st.lastTick = Date.now(); st.running = true;
          st.interval = setInterval(() => { if (document.body.contains(readout)) paint(); }, 100);
        }
        paint();
      };
      card.querySelector('[data-act="lap"]').onclick = () => {
        const now = st.running ? st.elapsedMs + (Date.now() - st.lastTick) : st.elapsedMs;
        st.laps.unshift(fmt(now));
        paint();
      };
      card.querySelector('[data-act="reset"]').onclick = () => {
        clearInterval(st.interval); st.running = false; st.elapsedMs = 0; st.laps = [];
        paint();
      };
      paint();
      return;
    }

    if (type === "countdown") {
      const target = new Date(`${cfg.targetDate || "2026-12-25"}T00:00:00`);
      const now = new Date();
      const diffMs = target - now;
      const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const label = days > 0 ? `${days} day${days === 1 ? "" : "s"}` : days === 0 ? "Today!" : `${Math.abs(days)}d ago`;
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">${escapeHtml(cfg.title || "Countdown")}</h2><span class="tz-pill">${escapeHtml(cfg.targetDate || "")}</span></div>
        <div class="big-mono">${label}</div>
      `;
      return;
    }

    if (type === "quote") {
      const dayIdx = Math.floor(Date.now() / 86400000) % QUOTES.length;
      const idx = cfg.index !== null && cfg.index >= 0 ? cfg.index % QUOTES.length : dayIdx;
      const [text, author] = QUOTES[idx];
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Daily Quote</h2><button type="button" class="mini-btn" data-act="next">Next</button></div>
        <p class="quote-text">“${escapeHtml(text)}”</p>
        <div class="quote-author">— ${escapeHtml(author)}</div>
      `;
      card.querySelector('[data-act="next"]').onclick = () => {
        cfg.index = (idx + 1) % QUOTES.length;
        saveSettings();
        renderAllWidgets();
      };
      return;
    }

    if (type === "habits") {
      if (!Array.isArray(cfg.items)) cfg.items = [];
      const todayIso = toIsoDate(new Date());
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Habits</h2><span class="muted-text">${todayIso}</span></div>
        <div class="w-row"><input type="text" class="w-input" placeholder="New habit..." /><button type="button" class="mini-btn" data-act="add">+</button></div>
        <ul class="todo-list"></ul>
      `;
      const input = card.querySelector("input");
      const list = card.querySelector(".todo-list");
      const paint = () => {
        list.innerHTML = "";
        cfg.items.forEach((h, idx) => {
          const doneToday = h.lastDate === todayIso;
          const li = document.createElement("li");
          li.className = `todo-item${doneToday ? " done" : ""}`;
          const lbl = document.createElement("label");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = doneToday;
          cb.onchange = () => {
            if (cb.checked) {
              h.lastDate = todayIso;
              h.streak = (h.streak || 0) + 1;
            } else {
              h.lastDate = "";
              h.streak = Math.max(0, (h.streak || 1) - 1);
            }
            saveSettings();
            paint();
          };
          const sp = document.createElement("span");
          sp.textContent = h.text;
          lbl.append(cb, sp);
          const right = document.createElement("div");
          right.className = "w-row";
          const stSpan = document.createElement("span");
          stSpan.className = "habit-streak";
          stSpan.textContent = `${h.streak || 0}d`;
          const del = document.createElement("button");
          del.type = "button";
          del.className = "mini-btn";
          del.textContent = "×";
          del.onclick = () => { cfg.items.splice(idx, 1); saveSettings(); paint(); };
          right.append(stSpan, del);
          li.append(lbl, right);
          list.appendChild(li);
        });
      };
      const addHabit = () => {
        const v = input.value.trim();
        if (!v) return;
        cfg.items.push({ text: v, streak: 0, lastDate: "" });
        input.value = "";
        saveSettings();
        paint();
      };
      card.querySelector('[data-act="add"]').onclick = addHabit;
      input.onkeydown = (e) => { if (e.key === "Enter") addHabit(); };
      paint();
      return;
    }

    if (type === "links") {
      if (!Array.isArray(cfg.items)) cfg.items = [];
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Quick Links</h2></div>
        <div class="w-row">
          <input type="text" class="w-input" data-f="label" placeholder="Label" />
          <input type="text" class="w-input" data-f="url" placeholder="https://..." />
          <button type="button" class="mini-btn" data-act="add">+</button>
        </div>
        <div class="links-grid"></div>
      `;
      const labelIn = card.querySelector('[data-f="label"]');
      const urlIn = card.querySelector('[data-f="url"]');
      const grid = card.querySelector(".links-grid");
      const paint = () => {
        grid.innerHTML = "";
        cfg.items.forEach((lnk, idx) => {
          const chip = document.createElement("div");
          chip.className = "quick-link-chip";
          const a = document.createElement("a");
          a.href = lnk.url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = lnk.label || lnk.url;
          const del = document.createElement("button");
          del.type = "button";
          del.className = "mini-btn";
          del.textContent = "×";
          del.onclick = () => { cfg.items.splice(idx, 1); saveSettings(); paint(); };
          chip.append(a, del);
          grid.appendChild(chip);
        });
      };
      card.querySelector('[data-act="add"]').onclick = () => {
        const l = labelIn.value.trim(), u = urlIn.value.trim();
        if (!u) return;
        const href = /^https?:\/\//i.test(u) ? u : `https://${u}`;
        cfg.items.push({ label: l || u, url: href });
        labelIn.value = ""; urlIn.value = "";
        saveSettings();
        paint();
      };
      paint();
      return;
    }

    if (type === "calc") {
      let expr = runtimeState.get(widget.id) || "0";
      card.innerHTML = `
        <div class="widget-header"><h2 class="widget-title">Calculator</h2></div>
        <div class="calc-display">${escapeHtml(expr)}</div>
        <div class="calc-grid"></div>
      `;
      const disp = card.querySelector(".calc-display");
      const grid = card.querySelector(".calc-grid");
      const keys = ["C", "(", ")", "/", "7", "8", "9", "*", "4", "5", "6", "-", "1", "2", "3", "+", "0", ".", "⌫", "="];
      keys.forEach((k) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "calc-btn" + (["/", "*", "-", "+", "(", ")", "C", "⌫"].includes(k) ? " op" : "") + (k === "=" ? " eq" : "");
        b.textContent = k;
        b.onclick = () => {
          if (k === "C") expr = "0";
          else if (k === "⌫") expr = expr.length > 1 ? expr.slice(0, -1) : "0";
          else if (k === "=") {
            try {
              const safe = expr.replace(/[^0-9+\-*/().]/g, "");
              const res = Function(`"use strict"; return (${safe || 0})`)();
              expr = Number.isFinite(res) ? String(Number(res.toFixed(8))) : "Err";
            } catch { expr = "Err"; }
          } else {
            expr = expr === "0" || expr === "Err" ? k : expr + k;
          }
          runtimeState.set(widget.id, expr);
          disp.textContent = expr;
        };
        grid.appendChild(b);
      });
      return;
    }

    if (type === "converter") {
      const CONV_GROUPS = {
        temp: {
          label: "Temperature",
          units: {
            F: { label: "°F (Fahrenheit)", sym: "°F", toBase: (v) => (v - 32) * 5 / 9, fromBase: (v) => v * 9 / 5 + 32 },
            C: { label: "°C (Celsius)", sym: "°C", toBase: (v) => v, fromBase: (v) => v },
            K: { label: "K (Kelvin)", sym: "K", toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
          },
        },
        length: {
          label: "Length",
          units: {
            mm: { label: "mm (Millimeter)", sym: "mm", toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
            cm: { label: "cm (Centimeter)", sym: "cm", toBase: (v) => v / 100, fromBase: (v) => v * 100 },
            m: { label: "m (Meter)", sym: "m", toBase: (v) => v, fromBase: (v) => v },
            km: { label: "km (Kilometer)", sym: "km", toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
            in: { label: "in (Inch)", sym: "in", toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254 },
            ft: { label: "ft (Foot)", sym: "ft", toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
            yd: { label: "yd (Yard)", sym: "yd", toBase: (v) => v * 0.9144, fromBase: (v) => v / 0.9144 },
            mi: { label: "mi (Mile)", sym: "mi", toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
          },
        },
        weight: {
          label: "Weight",
          units: {
            g: { label: "g (Gram)", sym: "g", toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
            kg: { label: "kg (Kilogram)", sym: "kg", toBase: (v) => v, fromBase: (v) => v },
            oz: { label: "oz (Ounce)", sym: "oz", toBase: (v) => v * 0.028349523, fromBase: (v) => v / 0.028349523 },
            lb: { label: "lb (Pound)", sym: "lb", toBase: (v) => v * 0.45359237, fromBase: (v) => v / 0.45359237 },
          },
        },
        volume: {
          label: "Volume",
          units: {
            ml: { label: "mL (Milliliter)", sym: "mL", toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
            l: { label: "L (Liter)", sym: "L", toBase: (v) => v, fromBase: (v) => v },
            floz: { label: "fl oz (Fluid Oz)", sym: "fl oz", toBase: (v) => v * 0.0295735, fromBase: (v) => v / 0.0295735 },
            cup: { label: "cup (US Cup)", sym: "cup", toBase: (v) => v * 0.236588, fromBase: (v) => v / 0.236588 },
            gal: { label: "gal (US Gallon)", sym: "gal", toBase: (v) => v * 3.78541, fromBase: (v) => v / 3.78541 },
          },
        },
        data: {
          label: "Data",
          units: {
            B: { label: "B (Byte)", sym: "B", toBase: (v) => v, fromBase: (v) => v },
            KB: { label: "KB (Kilobyte)", sym: "KB", toBase: (v) => v * 1024, fromBase: (v) => v / 1024 },
            MB: { label: "MB (Megabyte)", sym: "MB", toBase: (v) => v * 1048576, fromBase: (v) => v / 1048576 },
            GB: { label: "GB (Gigabyte)", sym: "GB", toBase: (v) => v * 1073741824, fromBase: (v) => v / 1073741824 },
            TB: { label: "TB (Terabyte)", sym: "TB", toBase: (v) => v * 1099511627776, fromBase: (v) => v / 1099511627776 },
          },
        },
      };

      const findGroup = (uKey) => Object.entries(CONV_GROUPS).find(([, g]) => Object.prototype.hasOwnProperty.call(g.units, uKey));

      // Migrate legacy config if needed
      if (!cfg.unit1) {
        const legacyMap = { temp: ["F", "C"], len: ["mi", "km"], wt: ["lb", "kg"], inch: ["in", "cm"] };
        const [u1, u2] = legacyMap[cfg.mode] || ["F", "C"];
        cfg.unit1 = u1;
        cfg.unit2 = u2;
      }
      if (!findGroup(cfg.unit1)) cfg.unit1 = "F";
      const [gKeyInit, gObjInit] = findGroup(cfg.unit1);
      if (!cfg.unit2 || !gObjInit.units[cfg.unit2]) {
        cfg.unit2 = Object.keys(gObjInit.units).find((k) => k !== cfg.unit1) || cfg.unit1;
      }

      card.innerHTML = `
        <div class="widget-header">
          <h2 class="widget-title">Unit Converter</h2>
          <span class="tz-pill conv-cat">${gObjInit.label}</span>
        </div>
        <div class="conv-stack">
          <div class="conv-row">
            <input type="number" class="w-input" value="${escapeHtml(cfg.value ?? "72")}" />
            <select class="w-select" data-role="u1" aria-label="Unit 1"></select>
          </div>
          <div class="conv-row swap-row">
            <button type="button" class="mini-btn" data-act="swap" title="Swap units">&#8644;</button>
            <select class="w-select" data-role="u2" aria-label="Unit 2"></select>
          </div>
        </div>
        <div class="conv-result">--</div>
      `;

      const inp = card.querySelector("input");
      const u1Sel = card.querySelector('[data-role="u1"]');
      const u2Sel = card.querySelector('[data-role="u2"]');
      const catEl = card.querySelector(".conv-cat");
      const resEl = card.querySelector(".conv-result");

      Object.values(CONV_GROUPS).forEach((grp) => {
        const og = document.createElement("optgroup");
        og.label = grp.label;
        Object.entries(grp.units).forEach(([k, u]) => {
          const opt = document.createElement("option");
          opt.value = k;
          opt.textContent = u.label;
          og.appendChild(opt);
        });
        u1Sel.appendChild(og);
      });
      u1Sel.value = cfg.unit1;

      const populateUnit2 = () => {
        const [, grp] = findGroup(cfg.unit1);
        catEl.textContent = grp.label;
        u2Sel.innerHTML = "";
        Object.entries(grp.units).forEach(([k, u]) => {
          const opt = document.createElement("option");
          opt.value = k;
          opt.textContent = u.label;
          u2Sel.appendChild(opt);
        });
        if (!grp.units[cfg.unit2]) {
          cfg.unit2 = Object.keys(grp.units).find((k) => k !== cfg.unit1) || cfg.unit1;
        }
        u2Sel.value = cfg.unit2;
      };

      const calcConv = () => {
        const val = parseFloat(inp.value);
        if (Number.isNaN(val)) { resEl.textContent = "--"; return; }
        const [, grp] = findGroup(cfg.unit1);
        const u1 = grp.units[cfg.unit1];
        const u2 = grp.units[cfg.unit2];
        const out = u2.fromBase(u1.toBase(val));
        const formatted = Math.abs(out) >= 1000 || Math.abs(out) === 0 ? Number(out.toFixed(2)) : Number(out.toFixed(4));
        resEl.textContent = `${formatted} ${u2.sym}`;
      };

      u1Sel.onchange = () => {
        cfg.unit1 = u1Sel.value;
        populateUnit2();
        saveSettings();
        calcConv();
      };
      u2Sel.onchange = () => {
        cfg.unit2 = u2Sel.value;
        saveSettings();
        calcConv();
      };
      inp.oninput = () => {
        cfg.value = inp.value;
        saveSettings();
        calcConv();
      };
      card.querySelector('[data-act="swap"]').onclick = () => {
        [cfg.unit1, cfg.unit2] = [cfg.unit2, cfg.unit1];
        u1Sel.value = cfg.unit1;
        u2Sel.value = cfg.unit2;
        saveSettings();
        calcConv();
      };

      populateUnit2();
      calcConv();
      return;
    }

    if (type === "worldclock") {
      card.classList.add("worldclock-card");
      card.innerHTML = `<div class="widget-header"><h2 class="widget-title">World Clock</h2></div><div class="world-list"></div>`;
      updateWorldClockCard(card, cfg);
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------- Live Updates for Clock & World Clock ----------
  function updateClockCard(card, cfg) {
    const now = new Date();
    const tzOpt = cfg.timezone && cfg.timezone !== "local" ? { timeZone: cfg.timezone } : {};
    const parts = new Intl.DateTimeFormat("en-US", {
      ...tzOpt, hour: "numeric", minute: "2-digit", second: "2-digit", hour12: !cfg.hour24,
    }).formatToParts(now);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const hourNum = Number(new Intl.DateTimeFormat("en-US", { ...tzOpt, hour: "numeric", hour12: false }).format(now));
    const greeting = hourNum >= 5 && hourNum < 12 ? "Good morning" : hourNum < 17 ? "Good afternoon" : "Good evening";
    const tzLabel = (!cfg.timezone || cfg.timezone === "local"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone : cfg.timezone).split("/").pop().replace(/_/g, " ");

    card.querySelector(".greeting").textContent = greeting;
    card.querySelector(".tz-pill").textContent = tzLabel;
    card.querySelector(".clock-time").textContent = `${map.hour}:${map.minute}`;
    const ampm = card.querySelector(".clock-ampm");
    ampm.textContent = cfg.hour24 ? "" : (map.dayPeriod || "");
    ampm.classList.toggle("hidden", Boolean(cfg.hour24));
    const sec = card.querySelector(".clock-seconds");
    sec.textContent = cfg.showSeconds ? `:${map.second}` : "";
    sec.classList.toggle("hidden", !cfg.showSeconds);
    card.querySelector(".clock-date").textContent = new Intl.DateTimeFormat("en-US", {
      ...tzOpt, weekday: "long", month: "long", day: "numeric", year: "numeric",
    }).format(now);
  }

  function updateWorldClockCard(card, cfg) {
    const now = new Date();
    const list = card.querySelector(".world-list");
    if (!list) return;
    list.innerHTML = "";
    (cfg.zones || []).forEach((tz) => {
      const city = tz.split("/").pop().replace(/_/g, " ");
      const timeStr = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(now);
      const row = document.createElement("div");
      row.className = "world-row";
      row.innerHTML = `<span class="world-city">${escapeHtml(city)}</span><span class="world-time">${timeStr}</span>`;
      list.appendChild(row);
    });
  }

  function tickClocks() {
    document.querySelectorAll(".widget-card").forEach((card) => {
      const id = card.dataset.widgetId;
      const w = settings.widgets.find((x) => x.id === id);
      if (!w) return;
      if (w.type === "clock") updateClockCard(card, w.config);
      if (w.type === "worldclock") updateWorldClockCard(card, w.config);
    });
  }

  // ---------- Weather Card Loader ----------
  async function loadWeatherForCard(widget, card, force) {
    const cfg = widget.config;
    const slot = card.querySelector(".weather-slot");
    const locEl = card.querySelector(".weather-location");
    if (!cfg.location) {
      locEl.textContent = "Choose location";
      slot.innerHTML = `<div class="weather-empty"><p>Set your area in Settings.</p><button type="button" class="pill-btn" data-act="setup">Choose Area</button></div>`;
      slot.querySelector('[data-act="setup"]').onclick = () => openSettings();
      return;
    }

    const { lat, lon } = cfg.location;
    const tempUnit = cfg.tempUnit || "fahrenheit";
    const windUnit = cfg.windUnit || "mph";
    const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)},${tempUnit},${windUnit},v2`;
    const localCacheKey = `${WEATHER_CACHE_KEY}_${cacheKey}`;

    let data = runtimeState.get(`${widget.id}_weather`);
    if (!force && !data) {
      try {
        const cached = JSON.parse(localStorage.getItem(localCacheKey) || "null");
        if (cached && Date.now() - cached.ts < 20 * 60 * 1000) data = cached.data;
      } catch {}
    }

    if (force || !data) {
      locEl.textContent = `${cfg.location.name}...`;
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_probability_max,wind_speed_10m_max&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}&timezone=auto&past_days=14&forecast_days=16`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
        try { localStorage.setItem(localCacheKey, JSON.stringify({ ts: Date.now(), data })); } catch {}
      } catch {
        locEl.textContent = cfg.location.name;
        slot.innerHTML = `<div class="weather-empty"><p>Unable to load weather.</p></div>`;
        return;
      }
    }

    runtimeState.set(`${widget.id}_weather`, data);
    locEl.textContent = cfg.location.name;

    const unitSym = tempUnit === "celsius" ? "°C" : "°F";
    const windLabel = windUnit === "kmh" ? "km/h" : "mph";
    const today = new Date();
    const activeDate = getSyncFlags().weather ? selectedDate : today;
    const isToday = isSameDay(activeDate, today);
    const daily = data.daily;
    const cur = data.current;

    if (isToday) {
      const idx = Math.max(0, daily.time.indexOf(toIsoDate(today)));
      const [desc, kind] = WMO_MAP[cur.weather_code] || ["Cloudy", "cloud"];
      slot.innerHTML = `
        <div class="weather-main">
          <div class="weather-icon-temp"><div class="weather-icon">${weatherSvg(kind, 34)}</div><div class="weather-temp">${Math.round(cur.temperature_2m)}${unitSym}</div></div>
          <div class="weather-meta"><div class="weather-desc">${desc}</div><div class="weather-hl">H ${Math.round(daily.temperature_2m_max[idx])}° · L ${Math.round(daily.temperature_2m_min[idx])}°</div></div>
        </div>
        <div class="weather-stats">
          <div class="stat-chip"><span class="stat-label">Feels</span><span class="stat-val">${Math.round(cur.apparent_temperature)}°</span></div>
          <div class="stat-chip"><span class="stat-label">Humidity</span><span class="stat-val">${Math.round(cur.relative_humidity_2m)}%</span></div>
          <div class="stat-chip"><span class="stat-label">Wind</span><span class="stat-val">${Math.round(cur.wind_speed_10m)} ${windLabel}</span></div>
        </div>
        <div class="weather-forecast"></div>
      `;
      renderForecastStrip(slot.querySelector(".weather-forecast"), daily, idx + 1);
      return;
    }

    const dayIdx = daily.time.indexOf(toIsoDate(activeDate));
    const dateLabel = activeDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    if (dayIdx === -1) {
      slot.innerHTML = `
        <div class="liturgical-date-note"><span>Est. for ${dateLabel}</span><button type="button" class="link-btn" data-act="today">Today</button></div>
        <div class="weather-empty"><p>Forecast available ±2 weeks from today.</p></div>
      `;
      slot.querySelector('[data-act="today"]').onclick = resetToToday;
      return;
    }

    const [desc, kind] = WMO_MAP[daily.weather_code[dayIdx]] || ["Cloudy", "cloud"];
    const hi = Math.round(daily.temperature_2m_max[dayIdx]);
    const lo = Math.round(daily.temperature_2m_min[dayIdx]);
    const feelsHi = daily.apparent_temperature_max ? Math.round(daily.apparent_temperature_max[dayIdx]) : hi;
    const precip = daily.precipitation_probability_max?.[dayIdx] != null ? `${Math.round(daily.precipitation_probability_max[dayIdx])}%` : "--%";
    const maxWind = daily.wind_speed_10m_max ? Math.round(daily.wind_speed_10m_max[dayIdx]) : "--";

    slot.innerHTML = `
      <div class="liturgical-date-note"><span>Est. for ${dateLabel}</span><button type="button" class="link-btn" data-act="today">Today</button></div>
      <div class="weather-main">
        <div class="weather-icon-temp"><div class="weather-icon">${weatherSvg(kind, 34)}</div><div class="weather-temp">${hi}° / ${lo}°</div></div>
        <div class="weather-meta"><div class="weather-desc">${desc}</div><div class="weather-hl">Est. High ${hi}${unitSym} · Low ${lo}${unitSym}</div></div>
      </div>
      <div class="weather-stats">
        <div class="stat-chip"><span class="stat-label">Feels High</span><span class="stat-val">${feelsHi}°</span></div>
        <div class="stat-chip"><span class="stat-label">Precip</span><span class="stat-val">${precip}</span></div>
        <div class="stat-chip"><span class="stat-label">Max Wind</span><span class="stat-val">${maxWind} ${windLabel}</span></div>
      </div>
      <div class="weather-forecast"></div>
    `;
    slot.querySelector('[data-act="today"]').onclick = resetToToday;
    renderForecastStrip(slot.querySelector(".weather-forecast"), daily, dayIdx + 1);
  }

  function renderForecastStrip(container, daily, startIdx) {
    container.innerHTML = "";
    for (let i = startIdx; i < startIdx + 4 && i < daily.time.length; i++) {
      const d = new Date(`${daily.time[i]}T12:00:00`);
      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
      const [, fKind] = WMO_MAP[daily.weather_code[i]] || ["Cloudy", "cloud"];
      const item = document.createElement("div");
      item.className = "forecast-item";
      item.innerHTML = `<span class="forecast-day">${dayName}</span><span>${weatherSvg(fKind, 18)}</span><span class="forecast-temps">${Math.round(daily.temperature_2m_max[i])}° <span class="forecast-low">${Math.round(daily.temperature_2m_min[i])}°</span></span>`;
      container.appendChild(item);
    }
  }

  // ---------- Liturgical Card Loader ----------
  async function loadLiturgicalForCard(widget, card) {
    const date = getSyncFlags().liturgical ? selectedDate : new Date();
    const today = new Date();
    const isToday = isSameDay(date, today);

    const noteEl = card.querySelector(".liturgical-date-note");
    noteEl.classList.toggle("hidden", isToday);
    if (!isToday) {
      card.querySelector(".lit-view-date").textContent = `Viewing ${date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
    }

    const yyyy = date.getFullYear(), mm = pad2(date.getMonth() + 1), dd = pad2(date.getDate()), yy = String(yyyy).slice(-2);
    card.querySelector(".usccb-link").href = `https://bible.usccb.org/bible/readings/${mm}${dd}${yy}.cfm`;
    card.querySelector(".univ-link").href = `https://universalis.com/${yyyy}${mm}${dd}/mass.htm`;

    const [eventsRes, readingsRes] = await Promise.allSettled([
      fetchLitCalYear(yyyy, widget.config.calendar || "general"),
      fetchDailyReadings(date),
    ]);

    const dailyReadings = readingsRes.status === "fulfilled" ? readingsRes.value : null;
    let info = computeFallbackLiturgical(date);
    if (eventsRes.status === "fulfilled") {
      const matches = eventsRes.value
        .filter((ev) => ev.month === date.getMonth() + 1 && ev.day === date.getDate() && !ev.is_vigil_mass)
        .sort((a, b) => (b.grade || 0) - (a.grade || 0));
      if (matches.length > 0) {
        const primary = matches[0];
        const rankMap = { 7: "Solemnity", 6: "Solemnity", 5: "Feast", 4: "Feast", 3: "Memorial", 2: "Opt. Memorial", 1: "Commemoration", 0: "Feria" };
        info = {
          name: primary.name,
          season: primary.liturgical_season_lcl || primary.liturgical_season || "Ordinary Time",
          color: (primary.color && primary.color[0]) || "green",
          rank: rankMap[primary.grade] || primary.grade_lcl || "Feria",
          cycle: getLectionaryCycles(date),
          psalterWeek: primary.psalter_week || 0,
          readings: primary.readings || null,
          others: matches.slice(1).map((m) => m.name).filter(Boolean),
        };
      }
    }
    if (dailyReadings?.readings) info.readings = dailyReadings.readings;
    if (dailyReadings?.usccbLink) card.querySelector(".usccb-link").href = dailyReadings.usccbLink;

    if (!document.body.contains(card)) return;
    card.style.setProperty("--lit-color", LIT_COLORS[info.color] || LIT_COLORS.green);
    card.querySelector(".liturgical-season").textContent = info.season;
    card.querySelector(".liturgical-rank").textContent = info.rank;
    card.querySelector(".liturgical-title").textContent = info.name;

    const metaParts = [info.cycle];
    if (info.psalterWeek) metaParts.push(`Psalter Week ${info.psalterWeek}`);
    if (info.others.length) metaParts.push(`Also: ${info.others.join(", ")}`);
    card.querySelector(".liturgical-meta").textContent = metaParts.filter(Boolean).join(" · ");

    const listEl = card.querySelector(".readings-list");
    listEl.innerHTML = "";
    const r = info.readings;
    const rows = [];
    if (r) {
      const first = r.firstReading || r.first_reading;
      const psalm = r.psalm || r.responsorial_psalm;
      const second = r.secondReading || r.second_reading;
      const alleluia = r.gospelAcclamation || r.gospel_acclamation;
      if (first) rows.push(["First Reading", first]);
      if (psalm) rows.push(["Psalm", psalm]);
      if (second) rows.push(["Second Reading", second]);
      if (alleluia) rows.push(["Alleluia", alleluia]);
      if (r.gospel) rows.push(["Gospel", r.gospel]);
    }
    if (rows.length) {
      rows.forEach(([lbl, ref]) => {
        const li = document.createElement("li");
        li.innerHTML = `<span class="reading-label">${lbl}</span><span class="reading-ref">${escapeHtml(ref)}</span>`;
        listEl.appendChild(li);
      });
    } else {
      listEl.innerHTML = `<li><span class="reading-label">Lectionary</span><span class="muted-text">Open USCCB below</span></li>`;
    }
  }

  // ---------- Main Stack & Editor ----------
  function renderAllWidgets() {
    const container = el("widgetsContainer");
    container.innerHTML = "";

    if (settings.widgets.length === 0) {
      container.innerHTML = `<div class="widget-card"><p class="muted-text" style="margin:0;text-align:center;">No widgets installed. Click <strong>Edit</strong> to add widgets.</p></div>`;
    }

    settings.widgets.forEach((widget, idx) => {
      const def = WIDGET_DEFS[widget.type];
      if (!def) return;
      const card = document.createElement("section");
      card.className = `widget-card${editMode ? " is-editing" : ""}`;
      card.dataset.widgetId = widget.id;

      if (editMode) {
        card.draggable = true;
        const bar = document.createElement("div");
        bar.className = "widget-edit-bar";
        bar.innerHTML = `
          <div class="edit-bar-left"><span class="drag-grip">&#8942;&#8942;</span><span class="edit-bar-title">${def.name}</span></div>
          <div class="edit-bar-actions">
            <button type="button" class="mini-btn edit-bar-btn" data-act="up" title="Move up">&uarr;</button>
            <button type="button" class="mini-btn edit-bar-btn" data-act="down" title="Move down">&darr;</button>
            <button type="button" class="mini-btn edit-bar-btn remove" data-act="remove" title="Remove">&times;</button>
          </div>
        `;
        bar.querySelector('[data-act="up"]').onclick = () => {
          if (idx > 0) {
            [settings.widgets[idx - 1], settings.widgets[idx]] = [settings.widgets[idx], settings.widgets[idx - 1]];
            saveSettings(); renderAllWidgets();
          }
        };
        bar.querySelector('[data-act="down"]').onclick = () => {
          if (idx < settings.widgets.length - 1) {
            [settings.widgets[idx], settings.widgets[idx + 1]] = [settings.widgets[idx + 1], settings.widgets[idx]];
            saveSettings(); renderAllWidgets();
          }
        };
        bar.querySelector('[data-act="remove"]').onclick = () => {
          const st = runtimeState.get(widget.id);
          if (st?.interval) clearInterval(st.interval);
          runtimeState.delete(widget.id);
          settings.widgets.splice(idx, 1);
          saveSettings(); renderAllWidgets();
        };

        card.addEventListener("dragstart", () => { dragIndex = idx; card.classList.add("dragging"); });
        card.addEventListener("dragend", () => { dragIndex = null; card.classList.remove("dragging"); });
        card.addEventListener("dragover", (e) => { e.preventDefault(); card.classList.add("drag-over"); });
        card.addEventListener("dragleave", () => card.classList.remove("drag-over"));
        card.addEventListener("drop", (e) => {
          e.preventDefault();
          card.classList.remove("drag-over");
          if (dragIndex !== null && dragIndex !== idx) {
            const [moved] = settings.widgets.splice(dragIndex, 1);
            settings.widgets.splice(idx, 0, moved);
            saveSettings(); renderAllWidgets();
          }
        });
        card.appendChild(bar);
      }

      const body = document.createElement("div");
      renderWidgetBody(widget, body);
      card.appendChild(body);
      container.appendChild(card);
    });

    el("addWidgetBar").classList.toggle("hidden", !editMode);
    el("editModeBtn").classList.toggle("active", editMode);
    el("editModeBtn").textContent = editMode ? "Done" : "Edit";
    el("editModeBtn").setAttribute("aria-pressed", String(editMode));
  }

  function renderAddWidgetGrid() {
    const grid = el("addWidgetGrid");
    grid.innerHTML = "";
    Object.entries(WIDGET_DEFS).forEach(([type, def]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "add-widget-btn";
      btn.innerHTML = `<span class="add-plus">+</span><span>${def.name}</span>`;
      btn.onclick = () => {
        settings.widgets.push({ id: makeId(), type, config: def.defaultConfig() });
        saveSettings();
        renderAllWidgets();
      };
      grid.appendChild(btn);
    });
  }

  // ---------- Dynamic Settings (Only Installed Widgets!) ----------
  function renderDynamicSettings() {
    const host = el("dynamicWidgetSettings");
    host.innerHTML = "";

    const counts = {};
    settings.widgets.forEach((w) => { counts[w.type] = (counts[w.type] || 0) + 1; });
    const seen = {};

    const configurableTypes = new Set(["clock", "calendar", "weather", "liturgical", "notes", "todo", "timer", "countdown", "worldclock"]);
    let hasAny = false;

    settings.widgets.forEach((w) => {
      if (!configurableTypes.has(w.type)) return;
      hasAny = true;
      seen[w.type] = (seen[w.type] || 0) + 1;
      const suffix = counts[w.type] > 1 ? ` #${seen[w.type]}` : "";
      const title = `${WIDGET_DEFS[w.type].name}${suffix}`;
      const group = document.createElement("div");
      group.className = "settings-group";
      group.innerHTML = `<h3 class="group-title">${title}</h3>`;
      const cfg = w.config;

      if (w.type === "clock") {
        group.append(
          makeToggle("24-hour format", cfg.hour24, (v) => { cfg.hour24 = v; saveSettings(); tickClocks(); }),
          makeToggle("Show seconds", cfg.showSeconds, (v) => { cfg.showSeconds = v; saveSettings(); tickClocks(); }),
          makeSelect("Timezone", TZ_OPTIONS, cfg.timezone, (v) => { cfg.timezone = v; saveSettings(); tickClocks(); })
        );
      } else if (w.type === "calendar") {
        group.append(
          makeSelect("Week starts on", [["0", "Sunday"], ["1", "Monday"]], String(cfg.weekStart || 0), (v) => { cfg.weekStart = Number(v); saveSettings(); renderAllWidgets(); }),
          makeSelect("Date click updates", [["both", "Weather & Lectionary"], ["liturgical", "Lectionary only"], ["weather", "Weather only"], ["none", "None"]], cfg.syncDateMode || "both", (v) => { cfg.syncDateMode = v; saveSettings(); renderAllWidgets(); })
        );
      } else if (w.type === "weather") {
        const col = document.createElement("div");
        col.className = "setting-col";
        col.innerHTML = `
          <label>Area / City</label>
          <div class="search-row"><input type="text" placeholder="Search city (e.g. Denver, Rome)" autocomplete="off" /><button type="button" class="pill-btn">Search</button></div>
          <div class="search-results hidden"></div>
          <div class="current-loc-row"><span class="muted-text loc-label">${cfg.location ? escapeHtml(cfg.location.name) : "No location set"}</span><button type="button" class="link-btn">Use GPS</button></div>
        `;
        const inp = col.querySelector("input");
        const resBox = col.querySelector(".search-results");
        const locLbl = col.querySelector(".loc-label");
        const doSearch = async () => {
          const q = inp.value.trim();
          if (!q) return;
          resBox.classList.remove("hidden");
          resBox.innerHTML = `<span class="muted-text" style="padding:4px 8px">Searching...</span>`;
          try {
            const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`);
            const data = await res.json();
            const items = data.results || [];
            if (!items.length) { resBox.innerHTML = `<span class="muted-text" style="padding:4px 8px">No results.</span>`; return; }
            resBox.innerHTML = "";
            items.forEach((it) => {
              const b = document.createElement("button");
              b.type = "button";
              b.className = "search-result-item";
              b.textContent = [it.name, it.admin1, it.country_code].filter(Boolean).join(", ");
              b.onclick = () => {
                cfg.location = { name: it.admin1 ? `${it.name}, ${it.admin1}` : `${it.name}, ${it.country_code}`, lat: it.latitude, lon: it.longitude };
                saveSettings();
                locLbl.textContent = cfg.location.name;
                resBox.classList.add("hidden");
                inp.value = "";
                renderAllWidgets();
              };
              resBox.appendChild(b);
            });
          } catch { resBox.innerHTML = `<span class="muted-text" style="padding:4px 8px">Search failed.</span>`; }
        };
        col.querySelector(".pill-btn").onclick = doSearch;
        inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); doSearch(); } };
        col.querySelector(".link-btn").onclick = () => {
          if (!navigator.geolocation) return;
          locLbl.textContent = "Locating...";
          navigator.geolocation.getCurrentPosition((pos) => {
            cfg.location = { name: "Current Area", lat: pos.coords.latitude, lon: pos.coords.longitude };
            saveSettings();
            locLbl.textContent = cfg.location.name;
            renderAllWidgets();
          }, () => { locLbl.textContent = "Permission denied"; });
        };
        group.append(
          col,
          makeSelect("Temperature", [["fahrenheit", "Fahrenheit (°F)"], ["celsius", "Celsius (°C)"]], cfg.tempUnit || "fahrenheit", (v) => { cfg.tempUnit = v; saveSettings(); renderAllWidgets(); }),
          makeSelect("Wind speed", [["mph", "mph"], ["kmh", "km/h"]], cfg.windUnit || "mph", (v) => { cfg.windUnit = v; saveSettings(); renderAllWidgets(); })
        );
      } else if (w.type === "liturgical") {
        group.append(makeSelect("Calendar", [["general", "General Roman"], ["USA", "United States (USCCB)"]], cfg.calendar || "general", (v) => { cfg.calendar = v; saveSettings(); renderAllWidgets(); }));
      } else if (w.type === "notes" || w.type === "todo") {
        group.append(makeTextInput("Title", cfg.title || "", (v) => { cfg.title = v; saveSettings(); renderAllWidgets(); }));
      } else if (w.type === "timer") {
        group.append(
          makeNumberInput("Focus (min)", cfg.focusMins || 25, 1, 120, (v) => { cfg.focusMins = v; runtimeState.delete(w.id); saveSettings(); renderAllWidgets(); }),
          makeNumberInput("Break (min)", cfg.breakMins || 5, 1, 60, (v) => { cfg.breakMins = v; runtimeState.delete(w.id); saveSettings(); renderAllWidgets(); })
        );
      } else if (w.type === "countdown") {
        group.append(
          makeTextInput("Event title", cfg.title || "", (v) => { cfg.title = v; saveSettings(); renderAllWidgets(); }),
          makeDateInput("Target date", cfg.targetDate || "", (v) => { cfg.targetDate = v; saveSettings(); renderAllWidgets(); })
        );
      } else if (w.type === "worldclock") {
        (cfg.zones || []).forEach((z, zi) => {
          group.append(makeSelect(`City ${zi + 1}`, TZ_OPTIONS.filter(([k]) => k !== "local"), z, (v) => { cfg.zones[zi] = v; saveSettings(); renderAllWidgets(); }));
        });
      }

      host.appendChild(group);
    });

    if (!hasAny) {
      host.innerHTML = `<div class="settings-group"><p class="muted-text small-note">No configurable widgets installed.</p></div>`;
    }
  }

  function makeToggle(label, checked, onChange) {
    const lbl = document.createElement("label");
    lbl.className = "setting-toggle";
    lbl.innerHTML = `<span>${label}</span><input type="checkbox" />`;
    const cb = lbl.querySelector("input");
    cb.checked = Boolean(checked);
    cb.onchange = () => onChange(cb.checked);
    return lbl;
  }

  function makeSelect(label, options, value, onChange) {
    const row = document.createElement("div");
    row.className = "setting-row";
    const lbl = document.createElement("label");
    lbl.textContent = label;
    const sel = document.createElement("select");
    options.forEach(([val, text]) => {
      const opt = document.createElement("option");
      opt.value = val; opt.textContent = text;
      sel.appendChild(opt);
    });
    sel.value = value;
    sel.onchange = () => onChange(sel.value);
    row.append(lbl, sel);
    return row;
  }

  function makeTextInput(label, value, onChange) {
    const row = document.createElement("div");
    row.className = "setting-row";
    row.innerHTML = `<label>${label}</label><input type="text" class="w-input" style="max-width:160px" />`;
    const inp = row.querySelector("input");
    inp.value = value;
    inp.onchange = () => onChange(inp.value);
    return row;
  }

  function makeNumberInput(label, value, min, max, onChange) {
    const row = document.createElement("div");
    row.className = "setting-row";
    row.innerHTML = `<label>${label}</label><input type="number" class="w-input" min="${min}" max="${max}" style="width:74px" />`;
    const inp = row.querySelector("input");
    inp.value = String(value);
    inp.onchange = () => onChange(Math.max(min, Math.min(max, Number(inp.value) || min)));
    return row;
  }

  function makeDateInput(label, value, onChange) {
    const row = document.createElement("div");
    row.className = "setting-row";
    row.innerHTML = `<label>${label}</label><input type="date" class="w-input" />`;
    const inp = row.querySelector("input");
    inp.value = value;
    inp.onchange = () => onChange(inp.value);
    return row;
  }

  // ---------- Settings Overlay ----------
  function openSettings() {
    el("settingTheme").value = settings.theme;
    el("settingCompact").checked = Boolean(settings.compact);
    document.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("active", b.dataset.accent === settings.accent));
    renderDynamicSettings();
    el("settingsPanel").classList.remove("hidden");
    el("settingsPanel").setAttribute("aria-hidden", "false");
  }

  function closeSettings() {
    el("settingsPanel").classList.add("hidden");
    el("settingsPanel").setAttribute("aria-hidden", "true");
  }

  function hardRefreshPage() {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(WEATHER_CACHE_KEY) || k.startsWith(LITCAL_CACHE_PREFIX))) localStorage.removeItem(k);
    }
    const url = new URL(window.location.href);
    url.searchParams.set("v", `${APP_VERSION}_${Date.now()}`);
    window.location.replace(url.toString());
  }

  function bindGlobalEvents() {
    el("editModeBtn").onclick = () => { editMode = !editMode; renderAllWidgets(); };
    el("hardRefreshBtn").onclick = hardRefreshPage;
    el("openSettingsBtn").onclick = openSettings;
    el("closeSettingsBtn").onclick = closeSettings;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !el("settingsPanel").classList.contains("hidden")) closeSettings();
    });

    el("settingTheme").onchange = (e) => { settings.theme = e.target.value; saveSettings(); applyAppearance(); };
    el("settingCompact").onchange = (e) => { settings.compact = e.target.checked; saveSettings(); applyAppearance(); };
    document.querySelectorAll(".swatch").forEach((btn) => {
      btn.onclick = () => {
        settings.accent = btn.dataset.accent;
        saveSettings();
        applyAppearance();
        document.querySelectorAll(".swatch").forEach((b) => b.classList.toggle("active", b.dataset.accent === settings.accent));
      };
    });

    el("clearCacheBtn").onclick = () => {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(WEATHER_CACHE_KEY) || k.startsWith(LITCAL_CACHE_PREFIX))) localStorage.removeItem(k);
      }
      runtimeState.clear();
      renderAllWidgets();
    };

    el("resetSettingsBtn").onclick = () => {
      runtimeState.forEach((st) => { if (st?.interval) clearInterval(st.interval); });
      runtimeState.clear();
      settings = createDefaultSettings();
      saveSettings();
      applyAppearance();
      renderAllWidgets();
      openSettings();
    };

    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (settings.theme === "system") applyAppearance();
    });
  }

  // ---------- Init ----------
  applyAppearance();
  renderAddWidgetGrid();
  bindGlobalEvents();
  renderAllWidgets();
  setInterval(tickClocks, 1000);
})();
