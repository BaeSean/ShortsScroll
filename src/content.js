const DEFAULT_SETTINGS = shortsScrollDefaultSettings();

const MAX_HISTORY_ITEMS = 100;

let settings = { ...DEFAULT_SETTINGS };
let currentVideo = null;
let currentVideoKey = "";
let observedEndedCount = 0;
let pendingTimer = null;
let advancedCount = 0;
let lastAdvanceAt = 0;
let badge = null;
let routeObserver = null;
let completionHandledForCycle = false;
let progressMonitorFrame = 0;
let lastVideoTime = 0;
let advanceRetryCount = 0;
let lastMeaningfulInteractionAt = 0;
let lastMeaningfulInteractionTarget = null;
let extensionContextInvalidated = false;
let lastFilterSkipKey = "";
let shortMetadataCache = new Map();
let lastAttachedShortId = "";
let filterCheckTimers = [];
let settingsPollTimer = 0;
let lastSettingsSignature = "";
let manualNavigationSuppressUntil = 0;
let settingsPanel = null;
let settingsPanelTab = "history";
let panelHistoryItems = [];
let panelHistorySearch = "";
let panelSettingsSaveTimers = {};

installGlobalErrorGuard();
registerStorageChangeListener();
registerMessageListener();
loadSessionCount();
loadSettings();
startSettingsPolling();
observeRouteChanges();

document.addEventListener("keydown", handleKeydown, true);
document.addEventListener("pointerdown", markInteraction, true);
document.addEventListener("wheel", markInteraction, true);
window.addEventListener("yt-navigate-finish", attachToActiveShort);
window.addEventListener("popstate", () => window.setTimeout(attachToActiveShort, 250));

function loadSettings() {
  safeStorageGet(DEFAULT_SETTINGS, (items) => {
    settings = normalizeSettings(migrateSettings(items));
    lastSettingsSignature = getSettingsSignature(settings);
    updateBadge();
    attachToActiveShort();
  });
}

function loadSessionCount() {
  try {
    chrome.storage.local.get({ advancedCount: 0 }, ({ advancedCount: count }) => {
      advancedCount = Number(count) || 0;
    });
  } catch {
    advancedCount = 0;
  }
}

function migrateSettings(items) {
  const next = { ...items };
  if (next.timingMigrationVersion !== 2 && Number(next.delayMs) === 1000) next.delayMs = 0;
  if (next.timingMigrationVersion !== 2) {
    next.timingMigrationVersion = 2;
    safeStorageSet({ delayMs: next.delayMs, timingMigrationVersion: 2 });
  }
  return next;
}

function normalizeSettings(raw) {
  return {
    enabled: Boolean(raw.enabled),
    delayMs: 0,
    repeatCount: 1,
    pauseOnInteraction: Boolean(raw.pauseOnInteraction),
    sessionLimit: 0,
    showBadge: Boolean(raw.showBadge),
    debugMode: Boolean(raw.debugMode),
    language: ["ko", "en", "ja"].includes(raw.language) ? raw.language : "ko",
    timingMigrationVersion: 2,
    channelBlocklist: String(raw.channelBlocklist || ""),
    keywordSkiplist: String(raw.keywordSkiplist || ""),
    resetCounterAt: Number(raw.resetCounterAt) || 0
  };
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function isShortsPage() {
  return location.pathname.startsWith("/shorts/");
}

function attachToActiveShort() {
  if (!isShortsPage()) {
    clearPendingAdvance();
    clearFilterCheckTimers();
    detachCurrentVideo();
    updateBadge("badgeOff");
    return;
  }

  const video = findActiveVideo();
  if (!video) {
    updateBadge();
    return;
  }

  const nextVideoKey = getVideoKey(video);
  const nextShortId = getCurrentShortId();
  if (video === currentVideo && nextVideoKey === currentVideoKey && nextShortId === lastAttachedShortId) {
    updateBadge();
    return;
  }

  clearPendingAdvance();
  clearFilterCheckTimers();
  if (video !== currentVideo) {
    detachCurrentVideo();
    currentVideo = video;
    video.addEventListener("ended", handleVideoEnded, true);
    video.addEventListener("timeupdate", handleVideoTimeUpdate, true);
    video.addEventListener("play", handleVideoPlay, true);
    video.addEventListener("seeked", resetCycleDetection, true);
    video.addEventListener("loadedmetadata", resetCycleDetection, true);
    startProgressMonitor();
  }
  currentVideoKey = nextVideoKey;
  lastAttachedShortId = nextShortId;
  observedEndedCount = 0;
  completionHandledForCycle = false;
  lastFilterSkipKey = "";
  debug("attached video", { key: currentVideoKey, shortId: lastAttachedShortId });
  updateBadge();
  recordCurrentShort();
  window.setTimeout(() => {
    if (lastAttachedShortId === nextShortId) recordCurrentShort();
  }, 1000);
  scheduleFilterChecks();
}

function detachCurrentVideo() {
  if (!currentVideo) return;
  currentVideo.removeEventListener("ended", handleVideoEnded, true);
  currentVideo.removeEventListener("timeupdate", handleVideoTimeUpdate, true);
  currentVideo.removeEventListener("play", handleVideoPlay, true);
  currentVideo.removeEventListener("seeked", resetCycleDetection, true);
  currentVideo.removeEventListener("loadedmetadata", resetCycleDetection, true);
  stopProgressMonitor();
  currentVideo = null;
  currentVideoKey = "";
  lastAttachedShortId = "";
  observedEndedCount = 0;
  completionHandledForCycle = false;
  lastVideoTime = 0;
  lastFilterSkipKey = "";
}

function findActiveVideo() {
  const activeRenderer = getActiveShortRenderer();
  const scopedVideo = activeRenderer?.querySelector("video");
  if (scopedVideo) return scopedVideo;

  const viewportCenter = window.innerHeight / 2;
  return Array.from(document.querySelectorAll("video"))
    .map((video) => ({ video, rect: video.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0)
    .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
    .sort((a, b) => {
      const aDistance = Math.abs((a.rect.top + a.rect.bottom) / 2 - viewportCenter);
      const bDistance = Math.abs((b.rect.top + b.rect.bottom) / 2 - viewportCenter);
      return aDistance - bDistance;
    })[0]?.video || null;
}

function getVideoKey(video) {
  const src = video.currentSrc || video.src || "";
  return `${location.pathname}|${src}`;
}

function handleVideoPlay() {
  if (currentVideoKey !== getVideoKey(currentVideo)) {
    currentVideoKey = getVideoKey(currentVideo);
    lastAttachedShortId = getCurrentShortId();
    observedEndedCount = 0;
    completionHandledForCycle = false;
    clearPendingAdvance();
    scheduleFilterChecks();
  }
}

function handleVideoEnded() {
  handleVideoCompletion("ended");
}

function handleVideoTimeUpdate() {
  if (!currentVideo || !Number.isFinite(currentVideo.duration) || currentVideo.duration <= 1) return;
  if (currentVideo.currentTime < Math.min(0.75, currentVideo.duration * 0.2)) {
    completionHandledForCycle = false;
    return;
  }
  if (!completionHandledForCycle && currentVideo.duration - currentVideo.currentTime <= getCompletionLeadSeconds()) {
    handleVideoCompletion("timeupdate");
  }
}

function startProgressMonitor() {
  stopProgressMonitor();
  lastVideoTime = currentVideo?.currentTime || 0;
  progressMonitorFrame = requestAnimationFrame(monitorVideoProgress);
}

function stopProgressMonitor() {
  if (!progressMonitorFrame) return;
  cancelAnimationFrame(progressMonitorFrame);
  progressMonitorFrame = 0;
}

function monitorVideoProgress() {
  progressMonitorFrame = 0;
  if (!currentVideo) return;

  const duration = currentVideo.duration;
  const currentTime = currentVideo.currentTime;
  if (Number.isFinite(duration) && duration > 1) {
    const loopedToStart = lastVideoTime > duration - 0.35 && currentTime < 0.35;
    const nearEnd = currentTime >= Math.min(0.75, duration * 0.2) && duration - currentTime <= getCompletionLeadSeconds();
    if (!completionHandledForCycle && (nearEnd || loopedToStart)) {
      handleVideoCompletion(loopedToStart ? "loop-reset" : "frame");
    }
    lastVideoTime = currentTime;
  }

  progressMonitorFrame = requestAnimationFrame(monitorVideoProgress);
}

function getCompletionLeadSeconds() {
  if (!currentVideo || !Number.isFinite(currentVideo.duration)) return 0.16;
  return Math.min(0.22, Math.max(0.12, currentVideo.duration * 0.012));
}

function resetCycleDetection() {
  completionHandledForCycle = false;
}

function handleVideoCompletion(source) {
  if (isManualNavigationSuppressed()) {
    debug("completion ignored after manual navigation", { source });
    updateBadge();
    return;
  }
  if (completionHandledForCycle) return;
  completionHandledForCycle = true;
  debug("completion detected", { source, path: location.pathname });

  if (!settings.enabled || !isShortsPage()) {
    updateBadge();
    return;
  }
  if (Date.now() - lastAdvanceAt < 1500) return;
  const pauseReason = getPauseReason();
  if (pauseReason) {
    debug("paused", { reason: pauseReason });
    keepRepeatingCurrentVideo();
    return;
  }

  if (isBlockedShort()) {
    freezeCurrentVideoOnlyWhenDelayed();
    scheduleOrRunAdvance("badgeSkip");
    return;
  }

  freezeCurrentVideoOnlyWhenDelayed();
  scheduleOrRunAdvance("badgeNext");
}

function scheduleOrRunAdvance(label) {
  if (settings.delayMs <= 0) {
    updateBadge(label);
    advanceToNextShort();
    return;
  }
  scheduleAdvance(label);
}

function freezeCurrentVideoOnlyWhenDelayed() {
  if (settings.delayMs <= 0) return;
  if (!currentVideo) return;
  try {
    currentVideo.pause();
    if (Number.isFinite(currentVideo.duration) && currentVideo.duration > 0) {
      currentVideo.currentTime = Math.max(0, currentVideo.duration - 0.05);
    }
  } catch (error) {
    debug("freeze current video failed", { message: error?.message });
  }
}

function keepRepeatingCurrentVideo() {
  clearPendingAdvance();
  completionHandledForCycle = false;
  observedEndedCount = 0;
  updateBadge("badgeReplay");
  if (!currentVideo) return;
  try {
    currentVideo.currentTime = 0;
    currentVideo.play?.().catch?.(() => {});
  } catch (error) {
    debug("repeat current video failed", { message: error?.message });
  }
}

function getPauseReason() {
  if (!settings.pauseOnInteraction) return "";
  if (document.activeElement?.matches("input, textarea, [contenteditable='true']")) return "typing";
  if (isUserWorkingInComments()) return "comments";
  if (Date.now() - lastMeaningfulInteractionAt < 1500) return "recent interaction";
  return "";
}

function isUserWorkingInComments() {
  const activeElement = document.activeElement;
  if (activeElement?.closest?.(getOpenCommentSelector())) return true;
  if (isCommentPanelOpen()) return true;
  return Boolean(
    Date.now() - lastMeaningfulInteractionAt < 1500 &&
      lastMeaningfulInteractionTarget?.closest?.(getOpenCommentSelector())
  );
}

function isCommentPanelOpen() {
  return Array.from(document.querySelectorAll(getOpenCommentSelector()))
    .some((node) => {
      const rect = node.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) return false;
      const style = window.getComputedStyle(node);
      if (node.matches("ytd-engagement-panel-section-list-renderer") && node.hasAttribute("hidden")) return false;
      if (node.getAttribute("visibility") === "HIDDEN") return false;
      return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0;
    });
}

function getOpenCommentSelector() {
  return [
    "ytd-comments",
    "ytd-comment-dialog-renderer",
    "ytd-engagement-panel-section-list-renderer[target-id='engagement-panel-comments-section']"
  ].join(", ");
}

function isBlockedShort() {
  return hasFilterMatch(getFilterMatch(getShortMetadataText()));
}

function getFilterMatch(text, source = "visible") {
  const channelMatch = findMatchingListItem(text.channelText, settings.channelBlocklist);
  const keywordMatch = findMatchingListItem(text.allText, settings.keywordSkiplist);
  const details = {
    source,
    channelMatch,
    keywordMatch,
    channelContext: getMatchContext(text.channelText, channelMatch),
    keywordContext: getMatchContext(text.allText, keywordMatch),
    text
  };
  if (channelMatch || keywordMatch) {
    logFilterMatch(details);
  }
  return details;
}

function getFilterMatchDetails(text) {
  const match = getFilterMatch(text, "test");
  return {
    channelMatch: match.channelMatch,
    keywordMatch: match.keywordMatch,
    channelContext: getMatchContext(text.channelText, match.channelMatch),
    keywordContext: getMatchContext(text.allText, match.keywordMatch)
  };
}

function hasFilterMatch(match) {
  return Boolean(match.channelMatch || match.keywordMatch);
}

async function checkFilterForActiveShort() {
  if (!settings.enabled || !isShortsPage() || !currentVideo) return;
  if (Date.now() - lastAdvanceAt < 1000) return;

  const videoKey = currentVideoKey;
  const shortId = getCurrentShortId();
  const visibleText = getShortMetadataText();
  const visibleMatch = getFilterMatch(visibleText, "visible");
  if (hasFilterMatch(visibleMatch)) {
    skipFilteredShort(videoKey, visibleMatch);
    return;
  }

  const remoteText = await getRemoteShortMetadataText(shortId);
  if (!settings.enabled || !isShortsPage() || videoKey !== currentVideoKey) return;
  const metadataMatch = getFilterMatch(mergeMetadataText(visibleText, remoteText), "metadata");
  if (!hasFilterMatch(metadataMatch)) return;

  skipFilteredShort(videoKey, metadataMatch);
}

function getShortMetadataText() {
  const activeRenderer = getActiveShortRenderer();
  const channelText = collectChannelNameText(activeRenderer);
  const allText = [collectKeywordVisibleText(activeRenderer, channelText), currentVideo?.title]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return { channelText, allText };
}

function skipFilteredShort(videoKey, match = {}) {
  const key = `${videoKey}|filter`;
  if (lastFilterSkipKey === key) return;
  lastFilterSkipKey = key;
  debug("force skip", {
    key: videoKey,
    source: match.source,
    channelMatch: match.channelMatch || "",
    keywordMatch: match.keywordMatch || "",
    channelContext: match.channelContext || "",
    keywordContext: match.keywordContext || ""
  });
  scheduleOrRunAdvance("badgeSkip");
}

function scheduleFilterChecks() {
  clearFilterCheckTimers();
  for (const delay of [150, 500, 1100, 2000]) {
    const timer = window.setTimeout(() => {
      filterCheckTimers = filterCheckTimers.filter((item) => item !== timer);
      checkFilterForActiveShort();
    }, delay);
    filterCheckTimers.push(timer);
  }
}

function clearFilterCheckTimers() {
  for (const timer of filterCheckTimers) window.clearTimeout(timer);
  filterCheckTimers = [];
}

function getCurrentShortId() {
  const match = location.pathname.match(/^\/shorts\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

async function getRemoteShortMetadataText(shortId) {
  if (!shortId) return { channelText: "", allText: "" };
  if (shortMetadataCache.has(shortId) && shortMetadataCache.get(shortId).channelText) {
    return shortMetadataCache.get(shortId);
  }

  const embeddedMetadata = getEmbeddedShortMetadataText(shortId);
  let metadata = embeddedMetadata;
  metadata = mergeMetadataText(metadata, await fetchOEmbedMetadataText(shortId, "shorts"));
  if (!metadata.channelText) {
    metadata = mergeMetadataText(metadata, await fetchOEmbedMetadataText(shortId, "watch"));
  }

  if (!metadata.channelText) {
    metadata = mergeMetadataText(metadata, await fetchWatchPageMetadataText(shortId));
  }
  if (!metadata.channelText) {
    metadata = mergeMetadataText(metadata, await fetchShortsPageMetadataText(shortId));
  }
  shortMetadataCache.set(shortId, metadata);
  return metadata;
}

async function fetchOEmbedMetadataText(shortId, kind) {
  try {
    const videoUrl = kind === "watch"
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(shortId)}`
      : `https://www.youtube.com/shorts/${encodeURIComponent(shortId)}`;
    const response = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`, {
      credentials: "omit"
    });
    if (!response.ok) {
      debug("metadata fetch failed", { shortId, kind, status: response.status });
      return { channelText: "", allText: "" };
    }
    const data = await response.json();
    const metadata = {
      channelText: [data.author_name, data.author_url].filter(Boolean).join("\n"),
      allText: [data.title].filter(Boolean).join("\n")
    };
    debug("oembed metadata", { shortId, kind, channelText: metadata.channelText, titleText: metadata.allText });
    return metadata;
  } catch (error) {
    debug("metadata fetch failed", { shortId, kind, message: error?.message });
    return { channelText: "", allText: "" };
  }
}

function getEmbeddedShortMetadataText(shortId) {
  const playerResponse = findEmbeddedPlayerResponse(shortId);
  return getPlayerResponseMetadataText(playerResponse);
}

function getPlayerResponseMetadataText(playerResponse) {
  if (!playerResponse) return { channelText: "", allText: "" };
  const videoDetails = playerResponse.videoDetails || {};
  const microformat = playerResponse.microformat?.playerMicroformatRenderer || {};
  const ownerProfileUrl = microformat.ownerProfileUrl || "";
  return {
    channelText: uniqueTextLines([
      videoDetails.author,
      microformat.ownerChannelName,
      getHandleFromUrl(ownerProfileUrl)
    ].filter(Boolean).join("\n")).join("\n"),
    allText: uniqueTextLines([
      videoDetails.title,
      microformat.title?.simpleText,
      videoDetails.shortDescription,
      microformat.description?.simpleText
    ].filter(Boolean).join("\n")).join("\n")
  };
}

async function fetchWatchPageMetadataText(shortId) {
  try {
    const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(shortId)}&hl=ko`, {
      credentials: "include"
    });
    if (!response.ok) {
      debug("watch metadata fetch failed", { shortId, status: response.status });
      return { channelText: "", allText: "" };
    }

    return parseMetadataFromHtml(await response.text(), shortId);
  } catch (error) {
    debug("watch metadata fetch failed", { shortId, message: error?.message });
    return { channelText: "", allText: "" };
  }
}

async function fetchShortsPageMetadataText(shortId) {
  try {
    const response = await fetch(`https://www.youtube.com/shorts/${encodeURIComponent(shortId)}?hl=ko`, {
      credentials: "include"
    });
    if (!response.ok) {
      debug("shorts metadata fetch failed", { shortId, status: response.status });
      return { channelText: "", allText: "" };
    }
    return parseMetadataFromHtml(await response.text(), shortId);
  } catch (error) {
    debug("shorts metadata fetch failed", { shortId, message: error?.message });
    return { channelText: "", allText: "" };
  }
}

function parseMetadataFromHtml(html, shortId) {
  const playerResponse = parseJsonObjectAfter(html, "ytInitialPlayerResponse");
  const parsed = getPlayerResponseMetadataText(playerResponse);
  const regexFallback = {
    channelText: uniqueTextLines([
      ...extractJsonStringValues(html, "ownerChannelName"),
      ...extractJsonStringValues(html, "ownerProfileUrl").map(getHandleFromUrl)
    ].filter(Boolean).join("\n")).join("\n"),
    allText: uniqueTextLines([
      ...extractJsonStringValues(html, "title"),
      ...extractJsonStringValues(html, "shortDescription")
    ].filter(Boolean).join("\n")).join("\n")
  };
  debug("parsed html metadata", {
    shortId,
    channelText: regexFallback.channelText || parsed.channelText,
    titleText: regexFallback.allText || parsed.allText
  });
  return mergeMetadataText(parsed, regexFallback);
}

function extractJsonStringValues(text, key) {
  const values = [];
  const pattern = new RegExp(`"${escapeRegExp(key)}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, "g");
  for (const match of String(text || "").matchAll(pattern)) {
    values.push(decodeJsonString(match[1]));
  }
  return values;
}

function decodeJsonString(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return value;
  }
}

function findEmbeddedPlayerResponse(shortId) {
  for (const script of document.scripts) {
    const text = script.textContent || "";
    if (!text.includes("ytInitialPlayerResponse") || !text.includes(shortId)) continue;
    const parsed = parseJsonObjectAfter(text, "ytInitialPlayerResponse");
    if (parsed?.videoDetails?.videoId === shortId) return parsed;
  }
  return null;
}

function parseJsonObjectAfter(text, marker) {
  const markerIndex = text.indexOf(marker);
  if (markerIndex < 0) return null;
  const start = text.indexOf("{", markerIndex);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaping = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (char === "\\") {
        escaping = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }
    if (char === "\"") {
      inString = true;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function mergeMetadataText(...items) {
  return {
    channelText: cleanChannelText(items.map((item) => item?.channelText || "").join("\n")),
    allText: uniqueTextLines(items.map((item) => item?.allText || "").join("\n")).join("\n")
  };
}

function cleanChannelText(text) {
  const lines = uniqueTextLines(String(text || "")
    .split(/\n+/)
    .map((line) => {
      const handle = getHandleFromUrl(line);
      return handle || line;
    })
    .join("\n"));
  const handles = extractChannelHandles(lines.join("\n"));
  if (handles.length > 0) return handles[0];

  return lines
    .map(removeSubscribeText)
    .map(getCompactText)
    .filter(Boolean)
    .sort((a, b) => a.length - b.length)[0] || "";
}

function removeSubscribeText(text) {
  return String(text || "")
    .replace(/\b(?:\uAD6C\uB3C5\uC790|\uAD6C\uB3C5\uC911|\uAD6C\uB3C5|subscribers?|subscribe|subscribed)\b/giu, " ");
}

function matchesList(text, rawList) {
  return Boolean(findMatchingListItem(text, rawList));
}

function findMatchingListItem(text, rawList) {
  const haystack = normalizeFilterText(text);
  return String(rawList || "")
    .split(/\r?\n|,/)
    .map(normalizeFilterText)
    .filter(Boolean)
    .find((item) => matchesFilterItem(haystack, item)) || "";
}

function normalizeFilterText(value) {
  return String(value || "").normalize("NFKC").trim().toLowerCase();
}

function matchesFilterItem(haystack, item) {
  if (!haystack || !item) return false;
  if (needsExactWordMatch(item)) {
    const boundary = "[^\\p{Script=Hangul}\\p{L}\\p{N}_]";
    return new RegExp(`(^|${boundary})${escapeRegExp(item)}(?=$|${boundary})`, "u").test(haystack);
  }
  return haystack.includes(item);
}

function needsExactWordMatch(item) {
  return item.length === 1 && /^[\p{Script=Hangul}]+$/u.test(item);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getMatchContext(text, item) {
  const haystack = normalizeFilterText(text);
  const needle = normalizeFilterText(item);
  if (!haystack || !needle) return "";
  const index = haystack.indexOf(needle);
  if (index < 0) return "";
  return haystack.slice(Math.max(0, index - 24), index + needle.length + 24);
}

function logFilterMatch(details) {
  debug("filter matched", details);
}

function collectKeywordVisibleText(root, channelText = "") {
  if (!root) return "";
  const channelTokens = splitTextTokens(channelText);
  const titleText = collectTitleCandidateText(root, channelTokens);
  if (titleText) return titleText;

  return uniqueTextLines(Array.from(root.querySelectorAll("*"))
    .filter(isVisibleTextElement)
    .filter((node) => !isChannelTextElement(node))
    .filter(isLikelyContentTextElement)
    .map((node) => sanitizeKeywordText(node.innerText || node.textContent || "", channelTokens))
    .filter(Boolean)
    .join("\n")).join("\n");
}

function collectTitleCandidateText(root, channelTokens) {
  const candidates = Array.from(root.querySelectorAll("*"))
    .filter(isVisibleTextElement)
    .filter((node) => !isChannelTextElement(node))
    .map((node) => ({
      text: sanitizeKeywordText(node.innerText || node.textContent || "", channelTokens),
      rect: node.getBoundingClientRect()
    }))
    .filter(({ text }) => isLikelyTitleText(text))
    .sort((a, b) => {
      const aScore = getTitleCandidateScore(a.text, a.rect);
      const bScore = getTitleCandidateScore(b.text, b.rect);
      return bScore - aScore;
    })
    .map(({ text }) => text);
  return uniqueTextLines(candidates.slice(0, 2).join("\n")).join("\n");
}

function isLikelyContentTextElement(node) {
  const text = sanitizeKeywordText(node.innerText || node.textContent || "", []);
  return isLikelyTitleText(text);
}

function isLikelyTitleText(text) {
  const value = getCompactText(text);
  if (value.length < 4 || value.length > 160) return false;
  if (isCommonShortsUiText(value)) return false;
  return /[\p{Script=Hangul}\p{L}\p{N}]/u.test(value);
}

function getTitleCandidateScore(text, rect) {
  let score = Math.min(getCompactText(text).length, 80);
  if (rect?.width > window.innerWidth * 0.35) score += 30;
  if (rect?.bottom > window.innerHeight * 0.45) score += 20;
  if (/#/.test(text)) score += 8;
  return score;
}

function collectVisibleText(root) {
  if (!root) return "";
  return Array.from(root.querySelectorAll("*"))
    .filter(isVisibleTextElement)
    .map((node) => node.innerText || node.textContent || "")
    .filter(Boolean)
    .join("\n");
}

function isVisibleTextElement(node) {
  if (!(node instanceof Element)) return false;
  if (node.matches("script, style, button, tp-yt-paper-button, [role='button'], svg, path")) return false;
  if (node.closest("button, tp-yt-paper-button, [role='button']")) return false;
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(node);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
}

function isChannelTextElement(node) {
  if (node.closest(getChannelSelector())) return true;
  const text = getCompactText(node.innerText || node.textContent || "");
  return /^@\S{2,}(?:\s|$)/u.test(text) && text.length <= 80;
}

function collectText(root, selector = "*") {
  if (!root) return "";
  const nodes = selector === "*" ? [root, ...root.querySelectorAll("*")] : Array.from(root.querySelectorAll(selector));
  return nodes
    .map((node) => [
      node.innerText,
      node.textContent,
      node.getAttribute?.("aria-label"),
      node.getAttribute?.("title"),
      node.getAttribute?.("href")
    ].filter(Boolean).join(" "))
    .join("\n");
}

function collectChannelNameText(root) {
  if (!root) return "";
  const selectedText = Array.from(root.querySelectorAll(getChannelSelector()))
    .map((node) => [
      node.innerText,
      node.textContent,
      node.getAttribute?.("title"),
      getHandleFromUrl(node.getAttribute?.("href"))
    ].filter(Boolean).join(" "))
    .join("\n");
  const handleText = extractChannelHandles([
    selectedText,
    collectVisibleText(root),
    root.innerText,
    root.textContent
  ].filter(Boolean).join("\n")).join("\n");
  return uniqueTextLines([
    selectedText,
    handleText
  ].filter(Boolean).join("\n")).join("\n");
}

function getChannelSelector() {
  return [
    "ytd-channel-name",
    "#channel-name",
    "a[href^='/@']",
    "a[href*='/@']",
    "a[href^='/channel/']",
    "a[href*='youtube.com/@']",
    "[id='author-text']"
  ].join(", ");
}

function extractChannelHandles(text) {
  const handles = new Set();
  const pattern = /(^|[^\p{Script=Hangul}\p{L}\p{N}._-])(@[\p{Script=Hangul}\p{L}\p{N}._-]{2,})/gu;
  for (const match of String(text || "").matchAll(pattern)) {
    handles.add(match[2]);
  }
  return Array.from(handles);
}

function getHandleFromUrl(url) {
  const match = String(url || "").match(/(?:^|\/)(@[^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function sanitizeKeywordText(text, channelTokens) {
  return String(text || "")
    .split(/\n+/)
    .map((line) => sanitizeKeywordLine(line, channelTokens))
    .filter(Boolean)
    .join("\n");
}

function sanitizeKeywordLine(line, channelTokens) {
  let next = getCompactText(line);
  if (!next) return "";
  if (isLinkedAuxiliaryText(next)) return "";
  if (isCommonShortsUiText(next)) return "";
  for (const token of channelTokens) {
    if (!token) continue;
    next = next.replace(new RegExp(`(^|\\s)${escapeRegExp(token)}(?=\\s|$)`, "giu"), " ");
  }
  next = next.replace(/(^|\s)@[\p{Script=Hangul}\p{L}\p{N}._-]{2,}(?=\s|$)/gu, " ");
  next = next.replace(/^(?:\uAD6C\uB3C5\uC911|\uAD6C\uB3C5|subscribe|subscribed)(?=\s|$)\s*/iu, "");
  next = removeCommonShortsUiFragments(next);
  next = getCompactText(next);
  return isCommonShortsUiText(next) ? "" : next;
}

function isLinkedAuxiliaryText(text) {
  return /^[>›▶▷▸▹►]\s*\S+/u.test(getCompactText(text));
}

function removeCommonShortsUiFragments(text) {
  return String(text || "")
    .replace(/(?:^|\s)[>›▶▷▸▹►]\s*[^#\n]+?(?=\s{2,}|#|$)/gu, " ")
    .replace(/\d+(?:\.\d+)?\s*(?:\uCC9C|\uB9CC)?\s*(?:\uCD08|\uBD84|\uC2DC\uAC04|\uC77C|\uC8FC|\uAC1C\uC6D4|\uB144)\s*\uC804/gu, " ")
    .replace(/\s+\d+(?:\.\d+)?\s*(?:\uCC9C|\uB9CC)?(?:\s+\d+(?:\.\d+)?\s*(?:\uCC9C|\uB9CC)?)*(?=\s*#|$)/gu, " ")
    .replace(/\uC2EB\uC5B4\uC694\s*[\d,.]*(?:\s*(?:\uCC9C|\uB9CC))?/gu, " ")
    .replace(/\uC88B\uC544\uC694\s*[\d,.]*(?:\s*(?:\uCC9C|\uB9CC))?/gu, " ")
    .replace(/\uB9AC\uBBF9\uC2A4/gu, " ")
    .replace(/\b\d+\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago\b/giu, " ")
    .replace(/\b(?:dislike|like|remix)\s*[\d,.]*\b/giu, " ");
}

function isCommonShortsUiText(text) {
  const value = getCompactText(text).toLowerCase();
  if (!value) return true;
  const commonFragments = [
    "\uC74C\uC18C\uAC70 \uD574\uC81C",
    "\uC74C\uC18C\uAC70",
    "\uACF5\uC720",
    "\uB9C1\uD06C \uBCF5\uC0AC",
    "\uC7AC\uC0DD\uC774 \uC2DC\uC791\uB418\uC9C0 \uC54A\uC73C\uBA74",
    "\uAE30\uAE30\uB97C \uB2E4\uC2DC \uC2DC\uC791",
    "\uC624\uB958\uAC00 \uBC1C\uC0DD\uD588\uC2B5\uB2C8\uB2E4",
    "\uC7AC\uC0DD\uBAA9\uB85D",
    "\uC815\uBCF4\uB97C \uAC00\uC838\uC624\uB294 \uC911",
    "unmute",
    "mute",
    "share",
    "copy link",
    "if playback doesn't begin",
    "restart your device",
    "an error occurred"
  ];
  return commonFragments.some((fragment) => value.includes(fragment.toLowerCase()));
}

function splitTextTokens(text) {
  return String(text || "")
    .split(/\s+|\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function getCompactText(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function uniqueTextLines(text) {
  return Array.from(new Set(
    String(text || "")
      .split(/\n+/)
      .map(getCompactText)
      .filter(Boolean)
  ));
}

function scheduleAdvance(label) {
  clearPendingAdvance();
  updateBadge(label);
  debug("advance scheduled", { delayMs: settings.delayMs, label });
  if (settings.delayMs <= 0) {
    runScheduledAdvance(label);
    return;
  }
  pendingTimer = window.setTimeout(() => runScheduledAdvance(label), settings.delayMs);
}

function runScheduledAdvance(label) {
  pendingTimer = null;
  const pauseReason = getPauseReason();
  if (!settings.enabled || pauseReason) {
    retryAdvanceWhenReady(label);
    return;
  }
  advanceToNextShort();
}

function retryAdvanceWhenReady(label) {
  clearPendingAdvance();
  updateBadge("badgePause");
  pendingTimer = window.setTimeout(() => {
    pendingTimer = null;
    if (!settings.enabled) {
      updateBadge();
      return;
    }
    if (getPauseReason()) {
      retryAdvanceWhenReady(label);
      return;
    }
    scheduleAdvance(label);
  }, 750);
}

function advanceToNextShort() {
  const beforeKey = currentVideo ? getVideoKey(currentVideo) : "";
  if (!triggerNativeNextShort()) {
    if (!clickNextOrScroll() && !scrollToNextShort()) scrollActiveContainerByPage();
  }
  completeAdvance(beforeKey);
}

function triggerNativeNextShort() {
  const targets = [document.activeElement, currentVideo, document.body, document.documentElement, document].filter(Boolean);
  for (const target of targets) {
    dispatchNavigationKey(target, "ArrowDown", "ArrowDown", 40);
  }
  return true;
}

function clickNextOrScroll() {
  const nextButton = findNextButton();
  if (nextButton) {
    nextButton.click();
    return true;
  }
  return false;
}

function scrollToNextShort() {
  const nextRenderer = findNextShortRenderer();
  if (nextRenderer) {
    scrollElementIntoShortsView(nextRenderer);
    return true;
  }
  return false;
}

function completeAdvance(beforeKey) {
  advancedCount += 1;
  lastAdvanceAt = Date.now();
  observedEndedCount = 0;
  completionHandledForCycle = false;
  writeSessionCount();
  window.setTimeout(kickActiveVideoPlayback, 80);
  queuePostAdvanceAttachChecks();
  window.setTimeout(() => verifyAdvance(beforeKey), 400);
  updateBadge();
}

function queuePostAdvanceAttachChecks() {
  for (const delay of [120, 300, 700, 1300]) window.setTimeout(attachToActiveShort, delay);
}

function kickActiveVideoPlayback() {
  const video = findActiveVideo();
  if (!video || video === currentVideo) return;
  try {
    video.play?.().catch?.(() => {});
  } catch (error) {
    debug("kick playback failed", { message: error?.message });
  }
}

function writeSessionCount() {
  try {
    chrome.storage.local.set({ advancedCount });
  } catch {
    // Session counter is best-effort only.
  }
}

function recordCurrentShort() {
  const shortId = getCurrentShortId();
  if (!shortId) return;
  const metadata = mergeMetadataText(getShortMetadataText(), shortMetadataCache.get(shortId) || {});
  const item = {
    id: shortId,
    url: `https://www.youtube.com/shorts/${shortId}`,
    title: getHistoryTitle(metadata.allText),
    channel: metadata.channelText || "",
    thumbnail: `https://i.ytimg.com/vi/${shortId}/hqdefault.jpg`,
    watchedAt: Date.now()
  };
  try {
    chrome.storage.local.get({ shortHistory: [] }, ({ shortHistory }) => {
      const next = [item, ...(shortHistory || []).filter((entry) => entry.id !== shortId)].slice(0, MAX_HISTORY_ITEMS);
      chrome.storage.local.set({ shortHistory: next });
    });
  } catch (error) {
    debug("record history failed", { message: error?.message });
  }
}

function getHistoryTitle(text) {
  return uniqueTextLines(text).find(Boolean) || location.pathname;
}

function verifyAdvance(beforeKey) {
  attachToActiveShort();
  const afterKey = currentVideo ? getVideoKey(currentVideo) : "";
  if (!beforeKey || afterKey !== beforeKey) {
    advanceRetryCount = 0;
    return;
  }
  if (advanceRetryCount >= 4) {
    if (replaceWithNextShortUrl()) {
      advanceRetryCount = 0;
      return;
    }
    advanceRetryCount = 0;
    debug("advance failed", { key: afterKey });
    return;
  }
  advanceRetryCount += 1;
  tryAlternateAdvance(advanceRetryCount);
  window.setTimeout(() => verifyAdvance(beforeKey), 400);
}

function tryAlternateAdvance(step) {
  if (step === 1) {
    triggerNativeNextShort();
    return;
  }
  if (step === 2) {
    const button = findNextButton();
    if (button) {
      button.click();
      return;
    }
  }
  if (step === 3) {
    const nextRenderer = findNextShortRenderer();
    if (nextRenderer) {
      nextRenderer.scrollIntoView({ block: "start", behavior: "auto" });
      return;
    }
  }
  if (step === 4) {
    triggerPlaybackAdvanceFallback();
    return;
  }
  scrollActiveContainerByPage();
}

function triggerPlaybackAdvanceFallback() {
  if (!currentVideo) return;
  try {
    currentVideo.focus?.();
    currentVideo.play?.().catch?.(() => {});
  } catch (error) {
    debug("video play fallback failed", { message: error?.message });
  }
  for (const target of [currentVideo, document.activeElement, document.body, document.documentElement, document].filter(Boolean)) {
    dispatchSpaceKey(target);
  }
}

function dispatchSpaceKey(target) {
  dispatchNavigationKey(target, " ", "Space", 32);
}

function dispatchNavigationKey(target, key, code, keyCode) {
  const options = {
    key,
    code,
    keyCode,
    which: keyCode,
    bubbles: true,
    cancelable: true,
    composed: true
  };
  target.dispatchEvent(new KeyboardEvent("keydown", options));
  target.dispatchEvent(new KeyboardEvent("keyup", options));
}

function replaceWithNextShortUrl() {
  const nextUrl = findNextShortUrl();
  if (!nextUrl) return false;
  location.replace(nextUrl);
  return true;
}

function findNextShortUrl() {
  const currentPath = location.pathname;
  const urls = [
    getFirstDifferentShortsUrl(getActiveShortRenderer(), currentPath),
    getFirstDifferentShortsUrl(findNextShortRenderer(), currentPath),
    ...Array.from(document.querySelectorAll("a[href*='/shorts/']")).map((anchor) => anchor.href)
  ];
  return urls.find((href) => isDifferentShortsUrl(href, currentPath)) || "";
}

function getFirstDifferentShortsUrl(scope, currentPath) {
  if (!scope) return "";
  return Array.from(scope.querySelectorAll("a[href*='/shorts/']")).find((anchor) =>
    isDifferentShortsUrl(anchor.href, currentPath)
  )?.href || "";
}

function isDifferentShortsUrl(href, currentPath) {
  try {
    const url = new URL(href, location.origin);
    return url.origin === location.origin && url.pathname.startsWith("/shorts/") && url.pathname !== currentPath;
  } catch {
    return false;
  }
}

function scrollElementIntoShortsView(element) {
  const container = findScrollableAncestor(element) || findShortsScrollContainer();
  if (!container) {
    element.scrollIntoView({ block: "center", behavior: "auto" });
    return;
  }
  const elementRect = element.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  container.scrollBy({ top: elementRect.top - containerRect.top, behavior: "auto" });
}

function scrollActiveContainerByPage() {
  const container = findScrollableAncestor(getActiveShortRenderer()) || findShortsScrollContainer();
  const amount = Math.max(window.innerHeight * 0.9, 650);
  if (container) {
    container.scrollBy({ top: amount, behavior: "auto" });
  } else {
    window.scrollBy({ top: amount, behavior: "auto" });
    document.scrollingElement?.scrollBy({ top: amount, behavior: "auto" });
  }
}

function findScrollableAncestor(element) {
  let node = element?.parentElement || null;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(`${style.overflowY} ${style.overflow}`) && node.scrollHeight > node.clientHeight + 20) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function findShortsScrollContainer() {
  const candidates = [
    document.querySelector("ytd-shorts"),
    document.querySelector("ytd-reel-video-renderer")?.parentElement,
    document.scrollingElement
  ].filter(Boolean);
  return candidates.find((node) => node.scrollHeight > node.clientHeight + 20) || null;
}

function findNextButton() {
  const nextWords = ["next", "next video", "\ub2e4\uc74c", "\ub2e4\uc74c \ub3d9\uc601\uc0c1", "\u6b21", "\u6b21\u306e\u52d5\u753b"];
  return Array.from(document.querySelectorAll("button, tp-yt-paper-button, [role='button']")).find((button) => {
    if (button.disabled || button.getAttribute("aria-disabled") === "true") return false;
    const label = [button.getAttribute("aria-label"), button.getAttribute("title"), button.textContent]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return nextWords.some((word) => label.includes(word.toLowerCase())) || button.className?.toString().toLowerCase().includes("down");
  }) || null;
}

function findNextShortRenderer() {
  const activeRenderer = getActiveShortRenderer();
  if (!activeRenderer) return null;
  const activeRect = activeRenderer.getBoundingClientRect();
  return getShortRenderers()
    .filter((node) => node !== activeRenderer)
    .map((node) => ({ node, rect: node.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0)
    .filter(({ rect }) => rect.top > activeRect.top + activeRect.height * 0.25)
    .sort((a, b) => a.rect.top - b.rect.top)[0]?.node || null;
}

function getActiveShortRenderer() {
  const candidates = getShortRenderers();
  const activeByAttribute = candidates.find((node) =>
    ["is-active", "active", "selected"].some((attr) => node.hasAttribute(attr) || node.getAttribute(attr) === "true")
  );
  if (activeByAttribute) return activeByAttribute;

  const viewportCenter = window.innerHeight / 2;
  return candidates
    .map((node) => ({ node, rect: node.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0)
    .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
    .sort((a, b) => {
      const aDistance = Math.abs((a.rect.top + a.rect.bottom) / 2 - viewportCenter);
      const bDistance = Math.abs((b.rect.top + b.rect.bottom) / 2 - viewportCenter);
      return aDistance - bDistance;
    })[0]?.node || null;
}

function getShortRenderers() {
  return Array.from(document.querySelectorAll("ytd-reel-video-renderer, ytd-shorts-video-renderer, ytd-rich-item-renderer"));
}

function clearPendingAdvance() {
  if (!pendingTimer) return;
  window.clearTimeout(pendingTimer);
  pendingTimer = null;
}

function updateBadge(overrideText) {
  try {
    if (extensionContextInvalidated) return;
    if (!settings.showBadge || !isShortsPage()) {
      removeBadge();
      return;
    }
    if (!badge) {
      badge = document.createElement("div");
      badge.id = "shorts-scroll-badge";
      badge.innerHTML = `
        <button id="shorts-scroll-badge-toggle" type="button"></button>
        <button id="shorts-scroll-badge-settings" type="button" aria-label="Settings">›</button>
      `;
      badge.querySelector("#shorts-scroll-badge-toggle")?.addEventListener("click", toggleEnabled);
      badge.querySelector("#shorts-scroll-badge-settings")?.addEventListener("click", toggleSettingsPanel);
      document.documentElement.appendChild(badge);
      injectBadgeStyle();
    }
    const toggleButton = badge.querySelector("#shorts-scroll-badge-toggle");
    const settingsButton = badge.querySelector("#shorts-scroll-badge-settings");
    const label = overrideText ? t(overrideText) : settings.enabled ? t("badgeOn") : t("badgeOff");
    toggleButton.textContent = `ShortsScroll ${label}`;
    toggleButton.title = t("badgeTitle");
    settingsButton.title = t("badgeSettingsTitle");
    badge.dataset.enabled = String(settings.enabled);
  } catch (error) {
    handleExtensionError(error);
  }
}

function removeBadge() {
  closeSettingsPanel();
  badge?.remove();
  badge = null;
}

function injectBadgeStyle() {
  if (document.getElementById("shorts-scroll-style")) return;
  const style = document.createElement("style");
  style.id = "shorts-scroll-style";
  style.textContent = `
    #shorts-scroll-badge {
      position: fixed;
      right: 20px;
      bottom: 22px;
      z-index: 2147483647;
      display: inline-flex;
      align-items: stretch;
      border: 1px solid rgba(255, 255, 255, 0.24);
      border-radius: 8px;
      background: rgba(15, 15, 15, 0.82);
      color: #fff;
      font: 600 12px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
      overflow: hidden;
    }
    #shorts-scroll-badge button {
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    #shorts-scroll-badge-toggle {
      padding: 9px 10px 9px 11px;
    }
    #shorts-scroll-badge-settings {
      min-width: 28px;
      border-left: 1px solid rgba(255, 255, 255, 0.16) !important;
      padding: 0 8px;
      font-size: 17px !important;
      line-height: 1 !important;
    }
    #shorts-scroll-badge button:hover,
    #shorts-scroll-badge button:focus-visible {
      background: rgba(255, 255, 255, 0.12);
    }
    #shorts-scroll-badge[data-enabled="false"] {
      opacity: 0.62;
    }
    #shorts-scroll-panel {
      position: fixed;
      right: 20px;
      bottom: 64px;
      z-index: 2147483647;
      width: min(320px, calc(100vw - 32px));
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 10px;
      background: rgba(18, 18, 18, 0.96);
      color: #fff;
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.38);
      font: 500 12px/1.35 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      overflow: hidden;
    }
    #shorts-scroll-panel header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
    }
    #shorts-scroll-panel strong {
      font-size: 13px;
    }
    #shorts-scroll-panel button,
    #shorts-scroll-panel input,
    #shorts-scroll-panel select,
    #shorts-scroll-panel textarea {
      font: inherit;
    }
    #shorts-scroll-panel-close {
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #ddd;
      cursor: pointer;
      font-size: 18px !important;
      line-height: 1 !important;
      padding: 4px 7px;
    }
    #shorts-scroll-panel-close:hover,
    #shorts-scroll-panel-close:focus-visible {
      background: rgba(255, 255, 255, 0.12);
    }
    .shorts-scroll-panel-body {
      display: grid;
      gap: 10px;
      padding: 12px;
      max-height: min(520px, calc(100vh - 110px));
      overflow: auto;
    }
    .shorts-scroll-panel-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .shorts-scroll-panel-check {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .shorts-scroll-panel-stack {
      display: grid;
      gap: 6px;
    }
    #shorts-scroll-panel select,
    #shorts-scroll-panel textarea {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 7px;
      background: #202020;
      color: #fff;
    }
    #shorts-scroll-panel select {
      height: 30px;
      padding: 0 8px;
    }
    #shorts-scroll-panel textarea {
      min-height: 56px;
      resize: vertical;
      padding: 8px;
    }
    .shorts-scroll-panel-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 10px 12px 0;
    }
    .shorts-scroll-panel-tab {
      min-height: 30px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 7px;
      background: #222;
      color: #fff;
      cursor: pointer;
    }
    .shorts-scroll-panel-tab[aria-selected="true"] {
      border-color: #ff3d55;
      background: #3a1d24;
    }
    #shorts-scroll-panel input[type="search"] {
      width: 100%;
      box-sizing: border-box;
      height: 30px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 7px;
      background: #202020;
      color: #fff;
      padding: 0 8px;
    }
    .shorts-scroll-panel-history-list {
      display: grid;
      gap: 7px;
      max-height: 310px;
      overflow: auto;
    }
    .shorts-scroll-panel-history-item {
      display: grid;
      grid-template-columns: 42px 1fr;
      gap: 9px;
      align-items: center;
      width: 100%;
      min-height: 58px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 8px;
      background: #202020;
      color: #fff;
      padding: 6px;
      text-align: left;
      cursor: pointer;
    }
    .shorts-scroll-panel-history-item:hover,
    .shorts-scroll-panel-history-item:focus-visible {
      border-color: #ff3d55;
      background: #2a1d22;
    }
    .shorts-scroll-panel-history-thumb {
      width: 42px;
      height: 56px;
      border-radius: 5px;
      background: #2a2a2a;
      object-fit: cover;
    }
    .shorts-scroll-panel-history-title {
      display: block;
      color: #fff;
      font-size: 12px;
      line-height: 1.3;
    }
    .shorts-scroll-panel-history-meta,
    .shorts-scroll-panel-empty {
      display: block;
      color: #aaa;
      font-size: 11px;
      line-height: 1.35;
    }
  `;
  document.documentElement.appendChild(style);
}

function toggleEnabled() {
  settings.enabled = !settings.enabled;
  safeStorageSet({ enabled: settings.enabled });
  if (!settings.enabled) clearPendingAdvance();
  updateBadge();
}

function toggleSettingsPanel(event) {
  event?.stopPropagation();
  if (settingsPanel) {
    closeSettingsPanel();
    return;
  }
  openSettingsPanel();
}

function openSettingsPanel() {
  try {
    settingsPanel = document.createElement("section");
    settingsPanel.id = "shorts-scroll-panel";
    settingsPanel.addEventListener("click", (event) => event.stopPropagation());
    settingsPanel.addEventListener("input", handleSettingsPanelInput);
    settingsPanel.addEventListener("change", handleSettingsPanelInput);
    settingsPanel.addEventListener("click", handleSettingsPanelClick);
    renderSettingsPanel();
    document.documentElement.appendChild(settingsPanel);
    loadPanelHistory();
    window.setTimeout(() => {
      document.addEventListener("pointerdown", handleSettingsPanelOutsideClick, true);
      document.addEventListener("keydown", handleSettingsPanelKeydown, true);
    }, 0);
  } catch (error) {
    handleExtensionError(error);
  }
}

function closeSettingsPanel() {
  settingsPanel?.remove();
  settingsPanel = null;
  document.removeEventListener("pointerdown", handleSettingsPanelOutsideClick, true);
  document.removeEventListener("keydown", handleSettingsPanelKeydown, true);
}

function renderSettingsPanel() {
  if (!settingsPanel) return;
  settingsPanel.innerHTML = `
    <header>
      <strong>ShortsScroll</strong>
      <button id="shorts-scroll-panel-close" type="button" title="${escapeAttribute(t("panelClose"))}">×</button>
    </header>
    <nav class="shorts-scroll-panel-tabs" aria-label="ShortsScroll">
      <button class="shorts-scroll-panel-tab" type="button" data-panel-tab="history" aria-selected="${settingsPanelTab === "history"}">${escapeHtml(t("tabHistory"))}</button>
      <button class="shorts-scroll-panel-tab" type="button" data-panel-tab="keywords" aria-selected="${settingsPanelTab === "keywords"}">${escapeHtml(t("panelKeywordsTab"))}</button>
    </nav>
    <div class="shorts-scroll-panel-body">
      ${settingsPanelTab === "history" ? renderPanelHistoryTab() : renderPanelKeywordsTab()}
    </div>
  `;
  settingsPanel.querySelector("#shorts-scroll-panel-close")?.addEventListener("click", closeSettingsPanel);
}

function renderPanelHistoryTab() {
  return `
    <label class="shorts-scroll-panel-stack">
      <span>${escapeHtml(t("historySearch"))} · ${panelHistoryItems.length}${escapeHtml(t("countUnit"))}</span>
      <input type="search" data-panel-history-search value="${escapeAttribute(panelHistorySearch)}" placeholder="${escapeAttribute(t("historySearchPlaceholder"))}">
    </label>
    <div class="shorts-scroll-panel-history-list">${renderPanelHistoryList()}</div>
  `;
}

function renderPanelHistoryList() {
  const visibleItems = filterPanelHistoryItems();
  if (!panelHistoryItems.length) return `<div class="shorts-scroll-panel-empty">${escapeHtml(t("historyEmpty"))}</div>`;
  if (!visibleItems.length) return `<div class="shorts-scroll-panel-empty">${escapeHtml(t("historySearchNoResults"))}</div>`;
  return visibleItems.map(renderPanelHistoryItem).join("");
}

function updatePanelHistoryList() {
  const list = settingsPanel?.querySelector(".shorts-scroll-panel-history-list");
  if (list) list.innerHTML = renderPanelHistoryList();
}

function renderPanelHistoryItem(item) {
  const thumbnail = item.thumbnail
    ? `<img class="shorts-scroll-panel-history-thumb" src="${escapeAttribute(item.thumbnail)}" alt="">`
    : `<div class="shorts-scroll-panel-history-thumb"></div>`;
  return `<button class="shorts-scroll-panel-history-item" type="button" data-history-url="${escapeAttribute(item.url || "")}">
    ${thumbnail}
    <span>
      <span class="shorts-scroll-panel-history-title">${escapeHtml(item.title || "-")}</span>
      <span class="shorts-scroll-panel-history-meta">${escapeHtml([item.channel, formatPanelHistoryTime(item.watchedAt)].filter(Boolean).join(" · ") || "-")}</span>
    </span>
  </button>`;
}

function renderPanelKeywordsTab() {
  return `
    ${renderPanelTextarea("channelBlocklist", t("forceSkipChannels"), settings.channelBlocklist, t("forceSkipChannelsPlaceholder"))}
    ${renderPanelTextarea("keywordSkiplist", t("forceSkipKeywords"), settings.keywordSkiplist, t("skipKeywordsPlaceholder"))}
  `;
}

function renderPanelTextarea(key, label, value, placeholder) {
  return `<label class="shorts-scroll-panel-stack">
    <span>${escapeHtml(label)}</span>
    <textarea data-setting="${key}" placeholder="${escapeAttribute(placeholder)}">${escapeHtml(value)}</textarea>
  </label>`;
}

function handleSettingsPanelInput(event) {
  const target = event.target;
  if (target?.hasAttribute?.("data-panel-history-search")) {
    panelHistorySearch = target.value;
    updatePanelHistoryList();
    return;
  }
  const key = target?.dataset?.setting;
  if (!key) return;
  const value = target.type === "checkbox" ? target.checked : target.value;
  settings = normalizeSettings({ ...settings, [key]: value });
  if (key === "language") {
    safeStorageSet({ [key]: value });
    updateBadge();
    renderSettingsPanel();
  } else {
    savePanelSetting(key, value);
    updateBadge();
  }
  if (!settings.showBadge) closeSettingsPanel();
}

function savePanelSetting(key, value) {
  if (!["channelBlocklist", "keywordSkiplist"].includes(key)) {
    safeStorageSet({ [key]: value });
    return;
  }
  window.clearTimeout(panelSettingsSaveTimers[key]);
  panelSettingsSaveTimers[key] = window.setTimeout(() => {
    safeStorageSet({ [key]: value });
    delete panelSettingsSaveTimers[key];
    scheduleFilterChecks();
  }, 250);
}

function handleSettingsPanelClick(event) {
  const tab = event.target.closest("[data-panel-tab]");
  if (tab) {
    settingsPanelTab = tab.dataset.panelTab;
    renderSettingsPanel();
    if (settingsPanelTab === "history") loadPanelHistory();
    return;
  }
  const historyItem = event.target.closest("[data-history-url]");
  if (historyItem?.dataset.historyUrl) {
    location.href = historyItem.dataset.historyUrl;
    closeSettingsPanel();
  }
}

function loadPanelHistory() {
  try {
    chrome.storage.local.get({ shortHistory: [] }, ({ shortHistory }) => {
      panelHistoryItems = Array.isArray(shortHistory) ? shortHistory : [];
      renderSettingsPanel();
    });
  } catch (error) {
    debug("load panel history failed", { message: error?.message });
  }
}

function filterPanelHistoryItems() {
  const query = normalizePanelSearchText(panelHistorySearch);
  if (!query) return panelHistoryItems;
  return panelHistoryItems.filter((item) => normalizePanelSearchText([
    item.title,
    item.channel,
    item.url,
    formatPanelHistoryTime(item.watchedAt)
  ].join(" ")).includes(query));
}

function formatPanelHistoryTime(value) {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat(settings.language, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function normalizePanelSearchText(value) {
  return String(value || "").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function handleSettingsPanelOutsideClick(event) {
  if (settingsPanel?.contains(event.target) || badge?.contains?.(event.target)) return;
  closeSettingsPanel();
}

function handleSettingsPanelKeydown(event) {
  if (event.key === "Escape") closeSettingsPanel();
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

function escapeAttribute(value) {
  return escapeHtml(value);
}

function handleKeydown(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (document.activeElement?.matches("input, textarea, [contenteditable='true']")) return;

  if (isUserShortsNavigationKey(event)) noteManualShortsNavigation(event);

  const key = event.key.toLowerCase();
  if (key === "a") {
    event.preventDefault();
    toggleEnabled();
  }
}

function isUserShortsNavigationKey(event) {
  if (!isShortsPage() || !event.isTrusted) return false;
  return ["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key);
}

function noteManualShortsNavigation(event) {
  manualNavigationSuppressUntil = Date.now() + 2200;
  clearPendingAdvance();
  advanceRetryCount = 0;
  debug("manual navigation detected", { key: event.key });
  for (const delay of [150, 450, 900]) window.setTimeout(attachToActiveShort, delay);
}

function isManualNavigationSuppressed() {
  return Date.now() < manualNavigationSuppressUntil;
}

function markInteraction(event) {
  if (event.target === badge || badge?.contains?.(event.target) || settingsPanel?.contains?.(event.target)) return;
  if (isMeaningfulInteractionTarget(event.target)) {
    lastMeaningfulInteractionAt = Date.now();
    lastMeaningfulInteractionTarget = event.target;
  }
}

function isMeaningfulInteractionTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("input, textarea, [contenteditable='true']") ||
      target.closest("ytd-comments, ytd-comment-dialog-renderer") ||
      target.closest("button, a, tp-yt-paper-button, [role='button']")
  );
}

function observeRouteChanges() {
  if (routeObserver) return;
  routeObserver = new MutationObserver(() => {
    window.clearTimeout(observeRouteChanges.timer);
    observeRouteChanges.timer = window.setTimeout(attachToActiveShort, 250);
  });
  routeObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function debug(message, details = {}) {
  if (settings.debugMode && !extensionContextInvalidated) console.info("[ShortsScroll]", message, details);
}

function t(key) {
  try {
    return shortsScrollT(settings.language, key);
  } catch {
    return key;
  }
}

function registerStorageChangeListener() {
  if (extensionContextInvalidated || !isExtensionContextAvailable()) return;
  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "sync") handleSyncStorageChanges(changes);
      if (areaName === "local" && changes.advancedCount) advancedCount = Number(changes.advancedCount.newValue) || 0;
      if (areaName === "local" && changes.shortHistory && settingsPanel) {
        panelHistoryItems = Array.isArray(changes.shortHistory.newValue) ? changes.shortHistory.newValue : [];
        if (settingsPanelTab === "history") renderSettingsPanel();
      }
    });
  } catch (error) {
    handleExtensionError(error);
  }
}

function registerMessageListener() {
  if (extensionContextInvalidated || !isExtensionContextAvailable()) return;
  try {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message?.type !== "SHORTS_SCROLL_TEST_FILTER") return false;
      buildFilterTestResult()
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error?.message || "Unknown error" }));
      return true;
    });
  } catch (error) {
    handleExtensionError(error);
  }
}

async function buildFilterTestResult() {
  if (!isShortsPage()) return { ok: false, reason: "notShortsPage" };
  attachToActiveShort();
  const shortId = getCurrentShortId();
  const mergedText = await collectFilterTestText(shortId);
  const match = getFilterMatchDetails(mergedText);
  return {
    ok: true,
    shortId,
    source: mergedText.remoteAllText ? "visibleMetadata" : "visibleOnly",
    matched: Boolean(match.channelMatch || match.keywordMatch),
    ...match,
    channelText: truncateForPopup(mergedText.channelText),
    allText: truncateForPopup(mergedText.allText)
  };
}

async function collectFilterTestText(shortId) {
  const visibleText = getShortMetadataText();
  const remoteText = await getRemoteShortMetadataText(shortId);
  let mergedText = mergeMetadataText(visibleText, remoteText);
  if (!mergedText.channelText) {
    await sleep(800);
    attachToActiveShort();
    const retryVisibleText = getShortMetadataText();
    const retryRemoteText = await getRemoteShortMetadataText(shortId);
    mergedText = mergeMetadataText(retryVisibleText, retryRemoteText);
  }
  return {
    ...mergedText,
    remoteAllText: remoteText.allText
  };
}

function truncateForPopup(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > 240 ? `${text.slice(0, 240)}...` : text;
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function handleSyncStorageChanges(changes) {
  const next = { ...settings };
  for (const [key, change] of Object.entries(changes)) next[key] = change.newValue;
  applySettingsSnapshot(next, changes);
}

function applySettingsSnapshot(rawSettings, changes = {}) {
  settings = normalizeSettings(rawSettings);
  lastSettingsSignature = getSettingsSignature(settings);
  if (changes.resetCounterAt || changes.resetCounterAt === true) {
    advancedCount = 0;
    writeSessionCount();
  }
  clearPendingAdvance();
  updateBadge();
  attachToActiveShort();
  applyChangedSettingsToActiveShort(changes);
}

function applyChangedSettingsToActiveShort(changes) {
  if (!isShortsPage()) return;
  if (!settings.enabled) {
    clearPendingAdvance();
    clearFilterCheckTimers();
    return;
  }
  if (changes.enabled || changes.channelBlocklist || changes.keywordSkiplist || changes.debugMode) {
    scheduleFilterChecks();
  }
}

function startSettingsPolling() {
  if (settingsPollTimer || extensionContextInvalidated || !isExtensionContextAvailable()) return;
  settingsPollTimer = window.setInterval(pollSettingsSnapshot, 1000);
}

function pollSettingsSnapshot() {
  if (extensionContextInvalidated || !isExtensionContextAvailable()) return;
  safeStorageGet(DEFAULT_SETTINGS, (items) => {
    const next = normalizeSettings(migrateSettings(items));
    const signature = getSettingsSignature(next);
    if (signature === lastSettingsSignature) return;
    applySettingsSnapshot(next, getChangedSettings(settings, next));
  });
}

function getChangedSettings(previous, next) {
  const changes = {};
  for (const key of Object.keys(next)) {
    if (previous[key] !== next[key]) changes[key] = true;
  }
  return changes;
}

function getSettingsSignature(value) {
  return JSON.stringify({
    enabled: value.enabled,
    delayMs: value.delayMs,
    repeatCount: value.repeatCount,
    pauseOnInteraction: value.pauseOnInteraction,
    sessionLimit: value.sessionLimit,
    showBadge: value.showBadge,
    debugMode: value.debugMode,
    language: value.language,
    channelBlocklist: value.channelBlocklist,
    keywordSkiplist: value.keywordSkiplist,
    resetCounterAt: value.resetCounterAt
  });
}

function safeStorageGet(defaults, callback) {
  if (extensionContextInvalidated || !isExtensionContextAvailable()) {
    callback(defaults);
    return;
  }
  try {
    chrome.storage.sync.get(defaults, callback);
  } catch (error) {
    handleExtensionError(error);
    callback(defaults);
  }
}

function safeStorageSet(value) {
  if (extensionContextInvalidated || !isExtensionContextAvailable()) return;
  try {
    chrome.storage.sync.set(value);
  } catch (error) {
    handleExtensionError(error);
  }
}

function installGlobalErrorGuard() {
  window.addEventListener("error", (event) => {
    if (isExtensionContextError(event.error || event.message)) {
      extensionContextInvalidated = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener("unhandledrejection", (event) => {
    if (isExtensionContextError(event.reason)) {
      extensionContextInvalidated = true;
      event.preventDefault();
    }
  }, true);
}

function isExtensionContextAvailable() {
  try {
    return Boolean(chrome?.runtime?.id && chrome?.storage?.sync);
  } catch (error) {
    handleExtensionError(error);
    return false;
  }
}

function handleExtensionError(error) {
  if (isExtensionContextError(error)) {
    extensionContextInvalidated = true;
    return;
  }
  throw error;
}

function isExtensionContextError(error) {
  return String(error?.message || error || "").includes("Extension context invalidated");
}
