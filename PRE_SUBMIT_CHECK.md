# Pre-submit Check

Last checked: 2026-06-23

## Package

- Upload ZIP: `dist/ShortsScroll-0.5.0.zip`
- Extracted test folder: `release-check`
- Version: `0.5.0`
- Manifest version: `3`

## Automated Checks

- ZIP extracts successfully.
- `manifest.json` is at the package root.
- Manifest references were checked: icons, content scripts, popup, action icons.
- Missing referenced files: none.
- JavaScript syntax check passed:
  - `src/content.js`
  - `src/popup.js`
  - `src/i18n.js`
- Whitespace check passed with `git diff --check`.

## Manual Checks

Status: required for `0.5.0`.

Install from the extracted `release-check` folder with Chrome `Load unpacked`, then verify:

- Popup opens normally.
- General, Filters, History, and Backup tabs switch correctly.
- Auto-advance works when a Shorts video ends.
- `A` toggles auto-advance.
- Comments panel open: current video repeats instead of advancing.
- Comments panel closed: auto-advance resumes.
- Channel filters only match channel information.
- Keyword filters match title/content text, not channel names.
- Current Short filter test updates without page refresh.
- Current/recent Shorts appear in History.
- History count matches the number of Shorts saved in local history.
- History search filters items by title, channel, URL, or watched time.
- Clicking a history item opens that Short in the current tab.
- On-page badge arrow opens the quick panel without opening a new browser window.
- Quick panel closes when clicking outside or pressing `Esc`.
- Quick panel History tab supports Korean search input without duplicated/reversed text.
- Quick panel Keywords tab saves channel and keyword filter edits.
- History clear resets the saved Shorts count to 0.
- Settings export/import work.

Additional manual navigation regression check:

- While a Shorts video is playing, press `ArrowDown` near the middle of the video. It should move to only the next video.
- Press `ArrowDown` again near the end of a video. It should move to only the next video, not the video after that.
- Repeat once with `ArrowUp` if there is a previous Short available.

## Publisher Action Items

- Contact URL is set to GitHub Issues in `PRIVACY_POLICY.md`.
- Decide whether to publish as public or unlisted.
- Upload screenshots from `store-assets/screenshots`.
- Optionally upload promotional images from `store-assets/promotional`.
- Copy Chrome Web Store dashboard fields from `STORE_FORM_QUICK_COPY.md`.
