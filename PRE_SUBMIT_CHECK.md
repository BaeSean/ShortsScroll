# Pre-submit Check

Last checked: 2026-06-21

## Package

- Upload ZIP: `dist/ShortsScroll-0.3.0.zip`
- Extracted test folder: `release-check`
- Version: `0.3.0`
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

Status: passed by manual test.

Installed from the extracted `release-check` folder with Chrome `Load unpacked`, then verified:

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
- History clear and counter reset work.
- Settings export/import work.

## Publisher Action Items

- Contact URL is set to GitHub Issues in `PRIVACY_POLICY.md`.
- Decide whether to publish as public or unlisted.
- Upload screenshots from `store-assets/screenshots`.
- Optionally upload promotional images from `store-assets/promotional`.
- Copy Chrome Web Store dashboard fields from `STORE_FORM_QUICK_COPY.md`.
