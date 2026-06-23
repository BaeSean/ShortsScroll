# ShortsScroll

ShortsScroll is a Chrome extension that automatically moves to the next YouTube Shorts video when the current one finishes.

## Features

- Auto-advances near the actual end of the current Shorts video.
- Uses YouTube's native Shorts-style navigation when possible for faster, lighter transitions.
- `A` toggles auto-advance on and off.
- Pauses auto-advance while typing, interacting, or viewing an open comments panel.
- Replays the current video while comments are open instead of advancing.
- Force-skip filters for channels and keywords.
- Current Short filter test from the popup.
- Watch history tab with channel, title, thumbnail, and watched time.
- History count shows the number of Shorts currently saved in local history.
- Search local Shorts history and open a saved Short from the popup.
- Settings backup and restore with JSON export/import.
- On-page status badge.
- On-page quick panel with History and Keywords tabs.
- Popup languages: Korean, English, Japanese.
- Optional debug console logs.

## Popup Tabs

### General

- Toggle auto-advance.
- Change popup language.
- Enable pause while interacting.
- Show or hide the on-page status badge.
- Enable debug console logs.

### Filters

- Force-skip channels: one channel name or handle per line.
- Force-skip keywords: one keyword per line or comma-separated.
- Test the current Short against your filter settings.

Channel filters only match collected channel information. Keyword filters use the current Shorts title and visible content text, excluding common YouTube UI text and auxiliary linked text such as play-arrow related video labels.

### History

- Shows recently watched Shorts.
- Stores up to 100 items.
- Includes the channel, title, thumbnail, and watched time when available.
- The currently playing Short is recorded as soon as it is detected.
- Search by title, channel, URL, or watched time.
- Click a history item to open that Short in the current tab.

### Backup

- Export settings to a JSON file.
- Import settings from a JSON file.
- Reset settings.

## Install

1. Open `chrome://extensions` in Chrome.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select the project folder.
5. Open YouTube Shorts.

## Usage

- Open any `/shorts/...` page.
- Let a video reach the end to auto-advance.
- Press `A` to toggle auto-advance.
- Open the popup to adjust filters, view history, or manage backups.
- Use the on-page badge arrow to open the quick History/Keywords panel.

## Release Checklist

- Auto-advance works at the end of a Shorts video.
- `A` toggles auto-advance on and off.
- Opening comments replays the current video instead of advancing.
- Closing comments restores auto-advance.
- Channel force-skip only matches channel information.
- Keyword force-skip matches title/content text, not channel names.
- `Filters > Test current Short` shows channel, match status, context, and text.
- `History` records the currently playing Short and recent Shorts.
- `Backup` exports and imports settings JSON.
- Language changes apply in the popup.
- Debug logs only appear when enabled.

## Chrome Web Store

- Upload package: `dist/ShortsScroll-0.5.0.zip`.
- Submission notes: `CHROME_WEB_STORE_SUBMISSION.md`.
- Quick copy fields: `STORE_FORM_QUICK_COPY.md`.
- Privacy policy draft: `PRIVACY_POLICY.md`.
- Release notes: `RELEASE_NOTES.md`.
- Pre-submit check: `PRE_SUBMIT_CHECK.md`.

## Notes

- YouTube changes Shorts markup often, so filter text extraction is intentionally conservative.
- If a filter behaves unexpectedly, use `Filters > Test current Short`.
- Debug logs appear only when `Debug console logs` is enabled.
