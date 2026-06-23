const DEFAULT_SETTINGS = shortsScrollDefaultSettings();

const controls = {
  enabled: document.getElementById("enabled"),
  language: document.getElementById("language"),
  pauseOnInteraction: document.getElementById("pauseOnInteraction"),
  showBadge: document.getElementById("showBadge"),
  debugMode: document.getElementById("debugMode"),
  channelBlocklist: document.getElementById("channelBlocklist"),
  keywordSkiplist: document.getElementById("keywordSkiplist")
};

const tabs = Array.from(document.querySelectorAll(".tab-button"));
const panels = Array.from(document.querySelectorAll(".tab-panel"));
const sessionCount = document.getElementById("sessionCount");
const countUnit = document.getElementById("countUnit");
const resetSession = document.getElementById("resetSession");
const resetSettings = document.getElementById("resetSettings");
const clearHistory = document.getElementById("clearHistory");
const exportSettings = document.getElementById("exportSettings");
const importSettings = document.getElementById("importSettings");
const importSettingsFile = document.getElementById("importSettingsFile");
const testFilter = document.getElementById("testFilter");
const filterTestResult = document.getElementById("filterTestResult");
const historyList = document.getElementById("historyList");
const historySearch = document.getElementById("historySearch");
let currentLanguage = "ko";
let historyItems = [];

chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
  const settings = migrateSettings(stored);
  applyTranslations(settings.language);
  applySettings(settings);
});

chrome.storage.local.get({ advancedCount: 0 }, ({ advancedCount }) => {
  sessionCount.textContent = String(advancedCount || 0);
});

loadHistory();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.advancedCount) {
    sessionCount.textContent = String(changes.advancedCount.newValue || 0);
  }
  if (areaName === "local" && changes.shortHistory) {
    renderHistory(changes.shortHistory.newValue || []);
  }
});

tabs.forEach((tab) => tab.addEventListener("click", () => activateTab(tab.dataset.tab)));

for (const [key, control] of Object.entries(controls)) {
  control.addEventListener("change", () => saveControl(key, control));
  if (control.tagName === "TEXTAREA") {
    control.addEventListener("input", () => saveControl(key, control));
  } else if (control.type === "number") {
    control.addEventListener("input", debounce(() => saveControl(key, control), 200));
  }
}

resetSession.addEventListener("click", () => {
  if (!confirm(shortsScrollT(currentLanguage, "confirmResetSession"))) return;
  const resetCounterAt = Date.now();
  chrome.storage.local.set({ advancedCount: 0 });
  chrome.storage.sync.set({ resetCounterAt });
});

clearHistory.addEventListener("click", () => {
  chrome.storage.local.set({ shortHistory: [] });
});

resetSettings.addEventListener("click", () => {
  if (!confirm(shortsScrollT(currentLanguage, "confirmResetSettings"))) return;
  const defaults = shortsScrollDefaultSettings();
  chrome.storage.sync.set(defaults, () => {
    applyTranslations(defaults.language);
    applySettings(defaults);
  });
});

testFilter.addEventListener("click", runFilterTest);
exportSettings.addEventListener("click", exportCurrentSettings);
importSettings.addEventListener("click", () => importSettingsFile.click());
importSettingsFile.addEventListener("change", importSelectedSettings);
historySearch.addEventListener("input", () => renderHistory(historyItems));
historyList.addEventListener("click", handleHistoryClick);

function migrateSettings(settings) {
  const next = { ...settings };
  if (next.timingMigrationVersion !== 2 && Number(next.delayMs) === 1000) {
    next.delayMs = 0;
  }
  if (next.timingMigrationVersion !== 2) {
    next.timingMigrationVersion = 2;
    chrome.storage.sync.set({ delayMs: next.delayMs, timingMigrationVersion: 2 });
  }
  return next;
}

function applySettings(settings) {
  for (const [key, control] of Object.entries(controls)) {
    if (!control) continue;
    if (control.type === "checkbox") {
      control.checked = Boolean(settings[key]);
    } else {
      control.value = settings[key];
    }
  }
}

function saveControl(key, control) {
  let value = control.value;
  if (control.type === "checkbox") value = control.checked;
  if (control.type === "number" || key === "delayMs") value = Number(value);
  if (key === "language") applyTranslations(value);
  chrome.storage.sync.set({ [key]: value });
}

function activateTab(tabName) {
  tabs.forEach((tab) => tab.classList.toggle("is-active", tab.dataset.tab === tabName));
  panels.forEach((panel) => panel.classList.toggle("is-active", panel.dataset.panel === tabName));
  if (tabName === "history") loadHistory();
}

function loadHistory() {
  chrome.storage.local.get({ shortHistory: [] }, ({ shortHistory }) => {
    renderHistory(shortHistory || []);
  });
}

function renderHistory(items) {
  if (!historyList) return;
  historyItems = Array.isArray(items) ? items : [];
  const visibleItems = filterHistoryItems(historyItems, historySearch.value);
  if (!historyItems.length) {
    historyList.innerHTML = `<div class="history-empty">${escapeHtml(shortsScrollT(currentLanguage, "historyEmpty"))}</div>`;
    return;
  }
  if (!visibleItems.length) {
    historyList.innerHTML = `<div class="history-empty">${escapeHtml(shortsScrollT(currentLanguage, "historySearchNoResults"))}</div>`;
    return;
  }
  historyList.innerHTML = visibleItems.map(renderHistoryItem).join("");
}

function filterHistoryItems(items, query) {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return items;
  return items.filter((item) => normalizeSearchText([
    item.title,
    item.channel,
    item.url,
    formatHistoryTime(item.watchedAt)
  ].join(" ")).includes(normalizedQuery));
}

function renderHistoryItem(item) {
  const thumbnail = item.thumbnail
    ? `<img class="history-thumb" src="${escapeHtml(item.thumbnail)}" alt="">`
    : `<div class="history-thumb"></div>`;
  return `<button class="history-item" type="button" data-url="${escapeHtml(item.url || "")}" title="${escapeHtml(shortsScrollT(currentLanguage, "historyOpenItem"))}">
    ${thumbnail}
    <div>
      <div class="history-title">${escapeHtml(item.title || "-")}</div>
      <div class="history-channel">${escapeHtml(item.channel || "-")}</div>
      <div class="history-time">${escapeHtml(formatHistoryTime(item.watchedAt))}</div>
    </div>
  </button>`;
}

function handleHistoryClick(event) {
  const item = event.target.closest(".history-item");
  const url = item?.dataset.url;
  if (!url) return;
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (tab?.id) {
      chrome.tabs.update(tab.id, { url });
    } else {
      chrome.tabs.create({ url });
    }
    window.close();
  });
}

function formatHistoryTime(value) {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat(currentLanguage, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function exportCurrentSettings() {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
    const payload = {
      app: "ShortsScroll",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: pickSettings(migrateSettings(stored))
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `shorts-scroll-settings-${formatDateForFile(new Date())}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  });
}

function importSelectedSettings() {
  const file = importSettingsFile.files?.[0];
  importSettingsFile.value = "";
  if (!file) return;

  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      const imported = normalizeImportedSettings(parsed.settings || parsed);
      chrome.storage.sync.set(imported, () => {
        applyTranslations(imported.language);
        applySettings(imported);
        renderFilterTestMessage(shortsScrollT(currentLanguage, "importSettingsDone"));
      });
    } catch {
      renderFilterTestMessage(shortsScrollT(currentLanguage, "importSettingsFailed"));
    }
  });
  reader.addEventListener("error", () => {
    renderFilterTestMessage(shortsScrollT(currentLanguage, "importSettingsFailed"));
  });
  reader.readAsText(file);
}

function normalizeImportedSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid settings");
  const defaults = shortsScrollDefaultSettings();
  return pickSettings({
    ...defaults,
    ...raw,
    enabled: raw.enabled ?? defaults.enabled,
    delayMs: defaults.delayMs,
    repeatCount: defaults.repeatCount,
    pauseOnInteraction: raw.pauseOnInteraction ?? defaults.pauseOnInteraction,
    sessionLimit: defaults.sessionLimit,
    showBadge: raw.showBadge ?? defaults.showBadge,
    debugMode: raw.debugMode ?? defaults.debugMode,
    language: ["ko", "en", "ja"].includes(raw.language) ? raw.language : defaults.language,
    timingMigrationVersion: 2,
    channelBlocklist: String(raw.channelBlocklist ?? defaults.channelBlocklist),
    keywordSkiplist: String(raw.keywordSkiplist ?? defaults.keywordSkiplist),
    resetCounterAt: Number(raw.resetCounterAt ?? defaults.resetCounterAt)
  });
}

function pickSettings(settings) {
  return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((key) => [key, settings[key]]));
}

function formatDateForFile(date) {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

function debounce(callback, waitMs) {
  let timer = null;
  return () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(callback, waitMs);
  };
}

function runFilterTest() {
  renderFilterTestMessage(shortsScrollT(currentLanguage, "testFilterRunning"));
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab?.id) {
      renderFilterTestMessage(shortsScrollT(currentLanguage, "testFilterNoContent"));
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: "SHORTS_SCROLL_TEST_FILTER" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        renderFilterTestMessage(shortsScrollT(currentLanguage, "testFilterNoContent"));
        return;
      }
      renderFilterTestResult(response);
    });
  });
}

function renderFilterTestResult(result) {
  if (!result.ok) {
    renderFilterTestMessage(shortsScrollT(currentLanguage, result.reason === "notShortsPage" ? "testFilterUnavailable" : "testFilterNoContent"));
    return;
  }

  const status = result.matched ? shortsScrollT(currentLanguage, "testFilterMatched") : shortsScrollT(currentLanguage, "testFilterNotMatched");
  const summaryRows = [
    [shortsScrollT(currentLanguage, "testSource"), result.source],
    [shortsScrollT(currentLanguage, "testChannel"), result.channelText || "-"],
    [shortsScrollT(currentLanguage, "testChannelMatch"), result.channelMatch || "-"],
    [shortsScrollT(currentLanguage, "testKeywordMatch"), result.keywordMatch || "-"]
  ];
  const detailRows = [
    [shortsScrollT(currentLanguage, "testContext"), result.keywordContext || result.channelContext || "-"],
    [shortsScrollT(currentLanguage, "testText"), result.allText || "-"]
  ];
  filterTestResult.hidden = false;
  filterTestResult.innerHTML = [
    `<div class="test-status ${result.matched ? "is-match" : "is-clear"}">${escapeHtml(status)}</div>`,
    renderDefinitionList(summaryRows),
    `<div class="test-detail">${renderDefinitionList(detailRows)}</div>`
  ].join("");
}

function renderFilterTestMessage(message) {
  filterTestResult.hidden = false;
  filterTestResult.textContent = message;
}

function renderDefinitionList(rows) {
  return `<dl>${rows
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join("")}</dl>`;
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function normalizeSearchText(value) {
  return String(value || "").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function applyTranslations(language) {
  currentLanguage = language;
  document.documentElement.lang = language;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = shortsScrollT(language, node.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.title = shortsScrollT(language, node.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.placeholder = shortsScrollT(language, node.dataset.i18nPlaceholder);
  });
  countUnit.textContent = shortsScrollT(language, "countUnit");
  renderHistory(historyItems);
}
