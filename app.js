/* Version: 1.5.0 */
(() => {
  "use strict";

  const APP_VERSION = "1.5.0";
  const STORAGE_KEY = "vivaldi_sidebar_widgets_v1";
  const WEATHER_CACHE_KEY = "vivaldi_sidebar_weather_cache_v1";
  const LITCAL_CACHE_PREFIX = "vivaldi_sidebar_litcal_v1_";

  const DEFAULT_SETTINGS = {
    theme: "dark",
    accent: "#f0f0f0",
    compact: false,
    hour24: false,
    showSeconds: true,
    timezone: "local",
    weekStart: 0,
    syncDateMode: "both",
    weatherLocation: null,
    tempUnit: "fahrenheit",
    windUnit: "mph",
    litCalendar: "general",
    visible: {
      clock: true,
      calendar: true,
      weather: true,
      liturgical: true,
    },
  };

  let settings = loadSettings();
  let viewDate = new Date();
  let selectedDate = new Date();
  let lastWeatherData = null;

  const el = (id) => document.getElementById(id);

  // ---------- Storage ----------
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const parsed = JSON.parse(raw);
      const merged = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        visible: { ...DEFAULT_SETTINGS.visible, ...(parsed.visible || {}) },
      };
      if (!parsed.syncDateMode && parsed.syncDateWithWidgets === false) {
        merged.syncDateMode = "none";
      }
      return merged;
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }

  // ---------- Theme & Layout ----------
  function applyAppearance() {
    const root = document.documentElement;
    let resolvedTheme = settings.theme;
    if (resolvedTheme === "system") {
      resolvedTheme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    root.setAttribute("data-theme", resolvedTheme);
    root.setAttribute("data-compact", String(Boolean(settings.compact)));
    const effectiveAccent =
      resolvedTheme === "light" && settings.accent === "#f0f0f0" ? "#0f3d91" : settings.accent;
    root.style.setProperty("--accent", effectiveAccent);
    root.style.setProperty("--accent-fg", effectiveAccent === "#f0f0f0" ? "#050505" : "#ffffff");

    el("clockWidget").classList.toggle("hidden", !settings.visible.clock);
    el("calendarWidget").classList.toggle("hidden", !settings.visible.calendar);
    el("weatherWidget").classList.toggle("hidden", !settings.visible.weather);
    el("liturgicalWidget").classList.toggle("hidden", !settings.visible.liturgical);
  }

  // ---------- 1. Clock Widget ----------
  function updateClock() {
    const now = new Date();
    const tzOption = settings.timezone !== "local" ? { timeZone: settings.timezone } : {};

    const partsFormatter = new Intl.DateTimeFormat("en-US", {
      ...tzOption,
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: !settings.hour24,
    });

    const parts = partsFormatter.formatToParts(now);
    const map = {};
    for (const p of parts) map[p.type] = p.value;

    const hourNum = Number(
      new Intl.DateTimeFormat("en-US", { ...tzOption, hour: "numeric", hour12: false }).format(now)
    );
    let greeting = "Good evening";
    if (hourNum >= 5 && hourNum < 12) greeting = "Good morning";
    else if (hourNum >= 12 && hourNum < 17) greeting = "Good afternoon";

    el("clockGreeting").textContent = greeting;
    el("clockTime").textContent = `${map.hour}:${map.minute}`;

    const ampmEl = el("clockAmPm");
    if (settings.hour24) {
      ampmEl.textContent = "";
      ampmEl.classList.add("hidden");
    } else {
      ampmEl.textContent = map.dayPeriod || "";
      ampmEl.classList.remove("hidden");
    }

    const secEl = el("clockSeconds");
    if (settings.showSeconds) {
      secEl.textContent = `:${map.second}`;
      secEl.classList.remove("hidden");
    } else {
      secEl.textContent = "";
      secEl.classList.add("hidden");
    }

    const tzLabel =
      settings.timezone === "local"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop().replace(/_/g, " ")
        : settings.timezone.split("/").pop().replace(/_/g, " ");
    el("clockTz").textContent = tzLabel;

    el("clockDate").textContent = new Intl.DateTimeFormat("en-US", {
      ...tzOption,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(now);
  }

  // ---------- 2. Mini Calendar Widget ----------
  function isSameDay(a, b) {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  const shouldSyncWeather = () =>
    settings.syncDateMode === "both" || settings.syncDateMode === "weather";
  const shouldSyncLiturgical = () =>
    settings.syncDateMode === "both" || settings.syncDateMode === "liturgical";

  function renderCalendar() {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const today = new Date();

    el("calendarMonthLabel").textContent = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(new Date(year, month, 1));

    const weekdaysBase = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
    const start = Number(settings.weekStart) || 0;
    const weekdaysEl = el("calendarWeekdays");
    weekdaysEl.innerHTML = "";
    for (let i = 0; i < 7; i++) {
      const span = document.createElement("span");
      span.textContent = weekdaysBase[(start + i) % 7];
      weekdaysEl.appendChild(span);
    }

    const firstOfMonth = new Date(year, month, 1);
    const offset = (firstOfMonth.getDay() - start + 7) % 7;
    const gridStart = new Date(year, month, 1 - offset);

    const gridEl = el("calendarGrid");
    gridEl.innerHTML = "";

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-day";
      btn.textContent = String(cellDate.getDate());
      btn.setAttribute(
        "aria-label",
        cellDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
      );

      if (cellDate.getMonth() !== month) btn.classList.add("other-month");
      if (isSameDay(cellDate, today)) btn.classList.add("is-today");
      if (isSameDay(cellDate, selectedDate)) btn.classList.add("is-selected");

      btn.addEventListener("click", () => {
        selectedDate = new Date(cellDate);
        if (cellDate.getMonth() !== month || cellDate.getFullYear() !== year) {
          viewDate = new Date(cellDate.getFullYear(), cellDate.getMonth(), 1);
        }
        renderCalendar();
        if (shouldSyncLiturgical()) loadLiturgicalDay(selectedDate);
        if (shouldSyncWeather() && lastWeatherData) renderWeatherData(lastWeatherData);
      });

      gridEl.appendChild(btn);
    }
  }

  // ---------- 3. Weather Widget ----------
  const WMO_MAP = {
    0: ["Clear sky", "sun"],
    1: ["Mainly clear", "sun"],
    2: ["Partly cloudy", "partly"],
    3: ["Overcast", "cloud"],
    45: ["Foggy", "fog"],
    48: ["Rime fog", "fog"],
    51: ["Light drizzle", "rain"],
    53: ["Drizzle", "rain"],
    55: ["Dense drizzle", "rain"],
    61: ["Light rain", "rain"],
    63: ["Rain", "rain"],
    65: ["Heavy rain", "rain"],
    71: ["Light snow", "snow"],
    73: ["Snow", "snow"],
    75: ["Heavy snow", "snow"],
    77: ["Snow grains", "snow"],
    80: ["Rain showers", "rain"],
    81: ["Showers", "rain"],
    82: ["Heavy showers", "rain"],
    85: ["Snow showers", "snow"],
    86: ["Heavy snow showers", "snow"],
    95: ["Thunderstorm", "storm"],
    96: ["Storm & hail", "storm"],
    99: ["Heavy storm", "storm"],
  };

  function weatherSvg(kind, size = 32) {
    const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
    switch (kind) {
      case "sun":
        return `<svg ${common}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
      case "partly":
        return `<svg ${common}><path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.95 11.65A4 4 0 0 0 8.5 9.5"/><path d="M17.5 19H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 19z"/></svg>`;
      case "rain":
        return `<svg ${common}><path d="M17.5 16H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 16z"/><path d="M9 19l-1 3M13 19l-1 3M17 19l-1 3"/></svg>`;
      case "snow":
        return `<svg ${common}><path d="M17.5 15H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 15z"/><path d="M9 19h.01M13 20h.01M17 19h.01"/></svg>`;
      case "storm":
        return `<svg ${common}><path d="M17.5 15H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 15z"/><polyline points="13 15 10 20 14 20 11 23"/></svg>`;
      case "fog":
        return `<svg ${common}><path d="M4 10h16M4 14h16M6 18h12"/></svg>`;
      default:
        return `<svg ${common}><path d="M17.5 19H9a4 4 0 0 1-.5-7.97 5 5 0 0 1 9.6 1.57A3.5 3.5 0 0 1 17.5 19z"/></svg>`;
    }
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function renderWeatherData(data) {
    lastWeatherData = data;
    const unitSym = settings.tempUnit === "celsius" ? "°C" : "°F";
    const windLabel = settings.windUnit === "kmh" ? "km/h" : "mph";
    const cur = data.current;
    const daily = data.daily;

    el("weatherEmpty").classList.add("hidden");
    el("weatherBody").classList.remove("hidden");
    el("weatherLocation").textContent = settings.weatherLocation.name;

    const today = new Date();
    const activeDate = shouldSyncWeather() ? selectedDate : today;
    const isToday = isSameDay(activeDate, today);
    const dateNoteEl = el("weatherDateNote");

    if (isToday) {
      dateNoteEl.classList.add("hidden");
      const [desc, kind] = WMO_MAP[cur.weather_code] || ["Cloudy", "cloud"];
      const todayIdx = daily.time.indexOf(toIsoDate(today));
      const idx = todayIdx >= 0 ? todayIdx : 0;

      el("weatherIcon").innerHTML = weatherSvg(kind, 34);
      el("weatherTemp").textContent = `${Math.round(cur.temperature_2m)}${unitSym}`;
      el("weatherDesc").textContent = desc;
      el("weatherHL").textContent = `H ${Math.round(daily.temperature_2m_max[idx])}° · L ${Math.round(daily.temperature_2m_min[idx])}°`;
      el("weatherStat1Label").textContent = "Feels";
      el("weatherFeels").textContent = `${Math.round(cur.apparent_temperature)}°`;
      el("weatherStat2Label").textContent = "Humidity";
      el("weatherHumidity").textContent = `${Math.round(cur.relative_humidity_2m)}%`;
      el("weatherStat3Label").textContent = "Wind";
      el("weatherWind").textContent = `${Math.round(cur.wind_speed_10m)} ${windLabel}`;

      renderForecastStrip(daily, idx + 1);
      return;
    }

    dateNoteEl.classList.remove("hidden");
    el("weatherViewingDate").textContent = `Est. for ${activeDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })}`;

    const targetIso = toIsoDate(activeDate);
    const dayIdx = daily.time.indexOf(targetIso);

    if (dayIdx === -1) {
      el("weatherIcon").innerHTML = weatherSvg("cloud", 34);
      el("weatherTemp").textContent = "--°";
      el("weatherDesc").textContent = "Out of forecast range";
      el("weatherHL").textContent = "Est. available ±2 weeks";
      el("weatherStat1Label").textContent = "Feels High";
      el("weatherFeels").textContent = "--°";
      el("weatherStat2Label").textContent = "Precip";
      el("weatherHumidity").textContent = "--%";
      el("weatherStat3Label").textContent = "Max Wind";
      el("weatherWind").textContent = `-- ${windLabel}`;
      el("weatherForecast").innerHTML = "";
      return;
    }

    const [desc, kind] = WMO_MAP[daily.weather_code[dayIdx]] || ["Cloudy", "cloud"];
    const hi = Math.round(daily.temperature_2m_max[dayIdx]);
    const lo = Math.round(daily.temperature_2m_min[dayIdx]);
    const feelsHi = daily.apparent_temperature_max ? Math.round(daily.apparent_temperature_max[dayIdx]) : hi;
    const precip = daily.precipitation_probability_max && daily.precipitation_probability_max[dayIdx] != null
      ? `${Math.round(daily.precipitation_probability_max[dayIdx])}%`
      : "--%";
    const maxWind = daily.wind_speed_10m_max ? Math.round(daily.wind_speed_10m_max[dayIdx]) : "--";

    el("weatherIcon").innerHTML = weatherSvg(kind, 34);
    el("weatherTemp").textContent = `${hi}° / ${lo}°`;
    el("weatherDesc").textContent = desc;
    el("weatherHL").textContent = `Est. High ${hi}${unitSym} · Low ${lo}${unitSym}`;
    el("weatherStat1Label").textContent = "Feels High";
    el("weatherFeels").textContent = `${feelsHi}°`;
    el("weatherStat2Label").textContent = "Precip";
    el("weatherHumidity").textContent = precip;
    el("weatherStat3Label").textContent = "Max Wind";
    el("weatherWind").textContent = `${maxWind} ${windLabel}`;

    renderForecastStrip(daily, dayIdx + 1);
  }

  function renderForecastStrip(daily, startIdx) {
    const forecastEl = el("weatherForecast");
    forecastEl.innerHTML = "";
    for (let i = startIdx; i < startIdx + 4 && i < daily.time.length; i++) {
      const d = new Date(`${daily.time[i]}T12:00:00`);
      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });
      const [, fKind] = WMO_MAP[daily.weather_code[i]] || ["Cloudy", "cloud"];
      const item = document.createElement("div");
      item.className = "forecast-item";
      item.innerHTML = `
        <span class="forecast-day">${dayName}</span>
        <span>${weatherSvg(fKind, 18)}</span>
        <span class="forecast-temps">${Math.round(daily.temperature_2m_max[i])}° <span class="forecast-low">${Math.round(daily.temperature_2m_min[i])}°</span></span>
      `;
      forecastEl.appendChild(item);
    }
  }

  async function loadWeather(force = false) {
    if (!settings.weatherLocation) {
      el("weatherLocation").textContent = "Choose location";
      el("weatherEmpty").classList.remove("hidden");
      el("weatherBody").classList.add("hidden");
      return;
    }

    const { lat, lon } = settings.weatherLocation;
    const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)},${settings.tempUnit},${settings.windUnit},v2`;

    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || "null");
        if (cached && cached.key === cacheKey && Date.now() - cached.ts < 20 * 60 * 1000) {
          renderWeatherData(cached.data);
          return;
        }
      } catch {
        // Ignore cache error
      }
    }

    el("weatherLocation").textContent = `${settings.weatherLocation.name}...`;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_probability_max,wind_speed_10m_max&temperature_unit=${settings.tempUnit}&wind_speed_unit=${settings.windUnit}&timezone=auto&past_days=14&forecast_days=16`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ key: cacheKey, ts: Date.now(), data }));
      renderWeatherData(data);
    } catch {
      el("weatherLocation").textContent = settings.weatherLocation.name;
      el("weatherDesc").textContent = "Unable to refresh";
    }
  }

  // ---------- 4. Catholic Liturgical Day & Readings ----------
  const LIT_COLORS = {
    green: "#22c55e",
    purple: "#9333ea",
    white: "#f8fafc",
    red: "#ef4444",
    rose: "#f472b6",
    black: "#475569",
  };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatReadingsLinks(date) {
    const yyyy = date.getFullYear();
    const yy = String(yyyy).slice(-2);
    const mm = pad2(date.getMonth() + 1);
    const dd = pad2(date.getDate());
    el("usccbLink").href = `https://bible.usccb.org/bible/readings/${mm}${dd}${yy}.cfm`;
    el("universalisLink").href = `https://universalis.com/${yyyy}${mm}${dd}/mass.htm`;
  }

  function getLiturgicalYearNumber(date) {
    const y = date.getFullYear();
    const christmas = new Date(y, 11, 25);
    const daysToSunBeforeChristmas = christmas.getDay() === 0 ? 7 : christmas.getDay();
    const advent1 = new Date(y, 11, 25 - daysToSunBeforeChristmas - 21);
    return date >= advent1 ? y + 1 : y;
  }

  function getLectionaryCycles(date) {
    const litYearNum = getLiturgicalYearNumber(date);
    const sunday = ["Year C", "Year A", "Year B"][litYearNum % 3];
    const weekday = litYearNum % 2 === 1 ? "Year I" : "Year II";
    return { sunday, weekday, label: `${sunday} · Weekday ${weekday}` };
  }

  function computeFallbackLiturgical(date) {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();

    // Anonymous Gregorian Easter algorithm
    const a = y % 19;
    const b = Math.floor(y / 100);
    const c = y % 100;
    const d1 = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d1 - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m1 = Math.floor((a + 11 * h + 22 * l) / 451);
    const easterMonth = Math.floor((h + l - 7 * m1 + 114) / 31);
    const easterDay = ((h + l - 7 * m1 + 114) % 31) + 1;
    const easter = new Date(y, easterMonth - 1, easterDay);

    const ashWed = new Date(easter);
    ashWed.setDate(easter.getDate() - 46);
    const pentecost = new Date(easter);
    pentecost.setDate(easter.getDate() + 49);

    const christmas = new Date(y, 11, 25);
    const daysToSun = christmas.getDay() === 0 ? 7 : christmas.getDay();
    const advent1 = new Date(y, 11, 25 - daysToSun - 21);

    let season = "Ordinary Time";
    let color = "green";
    if (date >= advent1 && date < christmas) {
      season = "Advent";
      color = "purple";
    } else if ((m === 12 && d >= 25) || (m === 1 && d <= 12)) {
      season = "Christmas";
      color = "white";
    } else if (date >= ashWed && date < easter) {
      season = "Lent";
      color = "purple";
    } else if (date >= easter && date <= pentecost) {
      season = "Easter";
      color = "white";
    }

    const cycles = getLectionaryCycles(date);
    const weekdayName = date.toLocaleDateString("en-US", { weekday: "long" });

    return {
      name: `${weekdayName} in ${season}`,
      season,
      color,
      rank: date.getDay() === 0 ? "Sunday" : "Feria",
      cycle: cycles.label,
      readings: null,
      others: [],
    };
  }

  function renderLiturgical(info, date) {
    const today = new Date();
    const isToday = isSameDay(date, today);
    const dateNoteEl = el("liturgicalDateNote");
    if (isToday) {
      dateNoteEl.classList.add("hidden");
    } else {
      dateNoteEl.classList.remove("hidden");
      el("liturgicalViewingDate").textContent = `Viewing ${date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`;
    }

    const hex = LIT_COLORS[info.color] || LIT_COLORS.green;
    el("liturgicalWidget").style.setProperty("--lit-color", hex);
    el("liturgicalSeason").textContent = info.season || "Ordinary Time";
    el("liturgicalRank").textContent = info.rank || "Feria";
    el("liturgicalTitle").textContent = info.name;

    const metaParts = [];
    if (info.cycle) metaParts.push(info.cycle);
    if (info.psalterWeek) metaParts.push(`Psalter Week ${info.psalterWeek}`);
    if (info.others && info.others.length) metaParts.push(`Also: ${info.others.join(", ")}`);
    el("liturgicalMeta").textContent = metaParts.join(" · ");

    const listEl = el("readingsList");
    listEl.innerHTML = "";
    const r = info.readings;
    const rows = [];
    if (r) {
      const first = r.firstReading || r.first_reading;
      const psalm = r.psalm || r.responsorial_psalm;
      const second = r.secondReading || r.second_reading;
      const alleluia = r.gospelAcclamation || r.gospel_acclamation;
      const gospel = r.gospel;
      if (first) rows.push(["First Reading", first]);
      if (psalm) rows.push(["Psalm", psalm]);
      if (second) rows.push(["Second Reading", second]);
      if (alleluia) rows.push(["Alleluia", alleluia]);
      if (gospel) rows.push(["Gospel", gospel]);
    }

    if (rows.length > 0) {
      for (const [label, ref] of rows) {
        const li = document.createElement("li");
        const labelSpan = document.createElement("span");
        labelSpan.className = "reading-label";
        labelSpan.textContent = label;
        const refSpan = document.createElement("span");
        refSpan.className = "reading-ref";
        refSpan.textContent = ref;
        li.append(labelSpan, refSpan);
        listEl.appendChild(li);
      }
    } else {
      const li = document.createElement("li");
      li.innerHTML = `<span class="reading-label">Lectionary</span><span class="muted-text">Open USCCB or Universalis below</span>`;
      listEl.appendChild(li);
    }

    formatReadingsLinks(date);
    if (info.usccbLink) {
      el("usccbLink").href = info.usccbLink;
    }
  }

  async function fetchDailyReadings(date) {
    const yyyy = date.getFullYear();
    const mm = pad2(date.getMonth() + 1);
    const dd = pad2(date.getDate());
    const dateKey = `${yyyy}-${mm}-${dd}`;
    const cacheKey = `${LITCAL_CACHE_PREFIX}readings_${dateKey}`;

    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && cached.readings) return cached;
    } catch {
      // Ignore cache error
    }

    try {
      const res = await fetch(`https://cpbjr.github.io/catholic-readings-api/readings/${yyyy}/${mm}-${dd}.json`);
      if (!res.ok) return null;
      const data = await res.json();
      try {
        localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch {
        // Ignore quota
      }
      return data;
    } catch {
      return null;
    }
  }

  async function fetchLitCalYear(year, calType) {
    const cacheKey = `${LITCAL_CACHE_PREFIX}${calType}_${year}`;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && Array.isArray(cached.litcal)) return cached.litcal;
    } catch {
      // Ignore cache error
    }

    const base =
      calType === "USA"
        ? "https://litcal.johnromanodorazio.com/api/v5/calendar/nation/USA"
        : "https://litcal.johnromanodorazio.com/api/v5/calendar";
    const res = await fetch(`${base}?locale=en&year=${year}&year_type=CIVIL`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ litcal: data.litcal || [] }));
    } catch {
      // Ignore quota
    }
    return data.litcal || [];
  }

  async function loadLiturgicalDay(date) {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();

    const [eventsResult, readingsData] = await Promise.allSettled([
      fetchLitCalYear(year, settings.litCalendar),
      fetchDailyReadings(date),
    ]);

    const dailyReadings = readingsData.status === "fulfilled" ? readingsData.value : null;

    if (eventsResult.status === "fulfilled") {
      const matches = eventsResult.value
        .filter((ev) => ev.month === month && ev.day === day && !ev.is_vigil_mass)
        .sort((a, b) => (b.grade || 0) - (a.grade || 0));

      if (matches.length > 0) {
        const primary = matches[0];
        const rankMap = {
          7: "Solemnity",
          6: "Solemnity",
          5: "Feast",
          4: "Feast",
          3: "Memorial",
          2: "Opt. Memorial",
          1: "Commemoration",
          0: "Feria",
        };
        const others = matches.slice(1).map((m) => m.name).filter(Boolean);
        const mergedReadings =
          dailyReadings && dailyReadings.readings
            ? dailyReadings.readings
            : primary.readings || null;

        const cycles = getLectionaryCycles(date);
        renderLiturgical(
          {
            name: primary.name,
            season: primary.liturgical_season_lcl || primary.liturgical_season || "Ordinary Time",
            color: (primary.color && primary.color[0]) || "green",
            rank: rankMap[primary.grade] || primary.grade_lcl || "Feria",
            cycle: cycles.label,
            psalterWeek: primary.psalter_week || 0,
            readings: mergedReadings,
            usccbLink: dailyReadings ? dailyReadings.usccbLink : null,
            others,
          },
          date
        );
        return;
      }
    }

    const fallback = computeFallbackLiturgical(date);
    if (dailyReadings && dailyReadings.readings) {
      fallback.readings = dailyReadings.readings;
      fallback.usccbLink = dailyReadings.usccbLink || null;
    }
    renderLiturgical(fallback, date);
  }

  // ---------- Settings Panel ----------
  function syncSettingsUI() {
    el("settingTheme").value = settings.theme;
    el("settingCompact").checked = Boolean(settings.compact);
    el("setting24h").checked = Boolean(settings.hour24);
    el("settingSeconds").checked = Boolean(settings.showSeconds);
    el("settingTimezone").value = settings.timezone;
    el("settingWeekStart").value = String(settings.weekStart);
    el("settingSyncDateMode").value = settings.syncDateMode;
    el("settingTempUnit").value = settings.tempUnit;
    el("settingWindUnit").value = settings.windUnit;
    el("settingLitCalendar").value = settings.litCalendar;
    el("visClock").checked = Boolean(settings.visible.clock);
    el("visCalendar").checked = Boolean(settings.visible.calendar);
    el("visWeather").checked = Boolean(settings.visible.weather);
    el("visLiturgical").checked = Boolean(settings.visible.liturgical);

    el("savedLocationLabel").textContent = settings.weatherLocation
      ? settings.weatherLocation.name
      : "No location set";

    document.querySelectorAll(".swatch").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.accent === settings.accent);
    });
  }

  function openSettings(focusCity = false) {
    syncSettingsUI();
    el("settingsPanel").classList.remove("hidden");
    el("settingsPanel").setAttribute("aria-hidden", "false");
    if (focusCity) {
      setTimeout(() => el("citySearchInput").focus(), 40);
    }
  }

  function closeSettings() {
    el("settingsPanel").classList.add("hidden");
    el("settingsPanel").setAttribute("aria-hidden", "true");
    el("citySearchResults").classList.add("hidden");
  }

  async function searchCities() {
    const query = el("citySearchInput").value.trim();
    const resultsEl = el("citySearchResults");
    if (!query) return;

    resultsEl.classList.remove("hidden");
    resultsEl.innerHTML = `<span class="muted-text" style="padding:4px 8px">Searching...</span>`;

    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`
      );
      const data = await res.json();
      const items = data.results || [];
      if (!items.length) {
        resultsEl.innerHTML = `<span class="muted-text" style="padding:4px 8px">No matching areas found.</span>`;
        return;
      }

      resultsEl.innerHTML = "";
      for (const item of items) {
        const label = [item.name, item.admin1, item.country_code].filter(Boolean).join(", ");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "search-result-item";
        btn.textContent = label;
        btn.addEventListener("click", () => {
          settings.weatherLocation = {
            name: item.admin1 ? `${item.name}, ${item.admin1}` : `${item.name}, ${item.country_code}`,
            lat: item.latitude,
            lon: item.longitude,
          };
          saveSettings();
          el("savedLocationLabel").textContent = settings.weatherLocation.name;
          resultsEl.classList.add("hidden");
          el("citySearchInput").value = "";
          loadWeather(true);
        });
        resultsEl.appendChild(btn);
      }
    } catch {
      resultsEl.innerHTML = `<span class="muted-text" style="padding:4px 8px">Search failed. Check connection.</span>`;
    }
  }

  function hardRefreshPage() {
    localStorage.removeItem(WEATHER_CACHE_KEY);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LITCAL_CACHE_PREFIX)) localStorage.removeItem(k);
    }
    const url = new URL(window.location.href);
    url.searchParams.set("v", `${APP_VERSION}_${Date.now()}`);
    window.location.replace(url.toString());
  }

  function bindEvents() {
    el("hardRefreshBtn").addEventListener("click", hardRefreshPage);
    el("openSettingsBtn").addEventListener("click", () => openSettings(false));
    el("closeSettingsBtn").addEventListener("click", closeSettings);
    el("weatherSetupBtn").addEventListener("click", () => openSettings(true));

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !el("settingsPanel").classList.contains("hidden")) {
        closeSettings();
      }
    });

    el("calPrevBtn").addEventListener("click", () => {
      viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1);
      renderCalendar();
    });
    el("calNextBtn").addEventListener("click", () => {
      viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
      renderCalendar();
    });
    const resetToToday = () => {
      viewDate = new Date();
      selectedDate = new Date();
      renderCalendar();
      loadLiturgicalDay(selectedDate);
      if (lastWeatherData) renderWeatherData(lastWeatherData);
    };
    el("calTodayBtn").addEventListener("click", resetToToday);
    el("liturgicalResetDateBtn").addEventListener("click", resetToToday);
    el("weatherResetDateBtn").addEventListener("click", resetToToday);

    el("weatherRefreshBtn").addEventListener("click", () => loadWeather(true));

    // Settings bindings
    el("settingTheme").addEventListener("change", (e) => {
      settings.theme = e.target.value;
      saveSettings();
      applyAppearance();
    });
    el("settingCompact").addEventListener("change", (e) => {
      settings.compact = e.target.checked;
      saveSettings();
      applyAppearance();
    });
    document.querySelectorAll(".swatch").forEach((btn) => {
      btn.addEventListener("click", () => {
        settings.accent = btn.dataset.accent;
        saveSettings();
        applyAppearance();
        syncSettingsUI();
      });
    });

    el("setting24h").addEventListener("change", (e) => {
      settings.hour24 = e.target.checked;
      saveSettings();
      updateClock();
    });
    el("settingSeconds").addEventListener("change", (e) => {
      settings.showSeconds = e.target.checked;
      saveSettings();
      updateClock();
    });
    el("settingTimezone").addEventListener("change", (e) => {
      settings.timezone = e.target.value;
      saveSettings();
      updateClock();
    });
    el("settingWeekStart").addEventListener("change", (e) => {
      settings.weekStart = Number(e.target.value);
      saveSettings();
      renderCalendar();
    });
    el("settingSyncDateMode").addEventListener("change", (e) => {
      settings.syncDateMode = e.target.value;
      saveSettings();
      loadLiturgicalDay(shouldSyncLiturgical() ? selectedDate : new Date());
      if (lastWeatherData) renderWeatherData(lastWeatherData);
    });

    el("citySearchBtn").addEventListener("click", searchCities);
    el("citySearchInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        searchCities();
      }
    });
    el("useGeoBtn").addEventListener("click", () => {
      if (!navigator.geolocation) return;
      el("savedLocationLabel").textContent = "Locating...";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          settings.weatherLocation = {
            name: "Current Area",
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          };
          saveSettings();
          el("savedLocationLabel").textContent = settings.weatherLocation.name;
          loadWeather(true);
        },
        () => {
          el("savedLocationLabel").textContent = settings.weatherLocation
            ? settings.weatherLocation.name
            : "Location permission denied";
        }
      );
    });

    el("settingTempUnit").addEventListener("change", (e) => {
      settings.tempUnit = e.target.value;
      saveSettings();
      loadWeather(true);
    });
    el("settingWindUnit").addEventListener("change", (e) => {
      settings.windUnit = e.target.value;
      saveSettings();
      loadWeather(true);
    });
    el("settingLitCalendar").addEventListener("change", (e) => {
      settings.litCalendar = e.target.value;
      saveSettings();
      loadLiturgicalDay(selectedDate);
    });

    const visBindings = [
      ["visClock", "clock"],
      ["visCalendar", "calendar"],
      ["visWeather", "weather"],
      ["visLiturgical", "liturgical"],
    ];
    for (const [inputId, key] of visBindings) {
      el(inputId).addEventListener("change", (e) => {
        settings.visible[key] = e.target.checked;
        saveSettings();
        applyAppearance();
      });
    }

    el("clearCacheBtn").addEventListener("click", () => {
      localStorage.removeItem(WEATHER_CACHE_KEY);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(LITCAL_CACHE_PREFIX)) localStorage.removeItem(k);
      }
      loadWeather(true);
      loadLiturgicalDay(selectedDate);
    });

    el("resetSettingsBtn").addEventListener("click", () => {
      settings = structuredClone(DEFAULT_SETTINGS);
      saveSettings();
      applyAppearance();
      syncSettingsUI();
      updateClock();
      renderCalendar();
      loadWeather(true);
      loadLiturgicalDay(selectedDate);
    });

    window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (settings.theme === "system") applyAppearance();
    });
  }

  // ---------- Init ----------
  applyAppearance();
  bindEvents();
  updateClock();
  setInterval(updateClock, 1000);
  renderCalendar();
  loadWeather(false);
  loadLiturgicalDay(selectedDate);
})();
