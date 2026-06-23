# ShortsScroll Release Notes

## 0.4.1

### Changed

- Changed the History tab counter from session auto-advance count to saved Shorts history count.
- Removed the now-unneeded counter reset button from the History tab.

### Package

- Upload file: `dist/ShortsScroll-0.4.1.zip`

## 0.4.0

### Added

- Added search to the History tab.
- History search matches saved Shorts by title, channel, URL, and watched time.
- Added click-to-open behavior for History items, opening the saved Short in the current tab.

### Package

- Upload file: `dist/ShortsScroll-0.4.0.zip`

## 0.3.1

### Fixed

- Prevented occasional double navigation when the user manually presses Shorts navigation keys near the middle or end of a video.
- Manual `ArrowDown`, `ArrowUp`, `PageDown`, and `PageUp` navigation now cancels pending auto-advance work and briefly suppresses completion-triggered auto-advance.

### Package

- Upload file: `dist/ShortsScroll-0.3.1.zip`

## 0.3.0

Initial Chrome Web Store submission candidate.

### Added

- YouTube Shorts auto-advance when the current video ends.
- Native Shorts-style navigation for faster transitions.
- `A` keyboard shortcut to toggle auto-advance.
- Pause/replay behavior while comments, text input, or active interaction is detected.
- Channel and keyword force-skip filters.
- Current Short filter test from the popup.
- Local Shorts history with title, channel, thumbnail, and watched time when available.
- Settings export/import and reset controls.
- Korean, English, and Japanese popup language support.
- Optional on-page status badge.
- Optional debug console logs.

### Changed

- Removed low-use controls from the popup: skip delay, repeat-before-skip, and session limit.
- Split popup controls into General, Filters, History, and Backup tabs.
- Separated channel matching from keyword matching.
- Improved visible metadata extraction to avoid common YouTube UI text and unrelated linked text.

### Privacy

- Stores settings, filters, counters, and recent Shorts history locally in Chrome storage.
- Does not use a remote server.
- Does not collect analytics.
- Does not sell or share user data.

### Package

- Upload file: `dist/ShortsScroll-0.3.0.zip`
