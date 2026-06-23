# Chrome Web Store Submission Notes

## Package

Upload:

```text
dist/ShortsScroll-0.5.0.zip
```

The ZIP has `manifest.json` at the top level and includes only extension files.

For copy-ready dashboard fields, use `STORE_FORM_QUICK_COPY.md`.
For version summary, use `RELEASE_NOTES.md`.

## Store Listing

### Korean Listing

#### Name

```text
ShortsScroll
```

#### Short Description

```text
YouTube Shorts를 자동으로 넘기고 채널/키워드로 원하지 않는 쇼츠를 건너뜁니다.
```

#### Detailed Description

```text
ShortsScroll은 YouTube Shorts를 볼 때 반복적인 수동 스크롤을 줄여주는 Chrome 확장 프로그램입니다.

주요 기능:
- 현재 Shorts 영상이 끝나면 다음 영상으로 자동 이동합니다.
- YouTube Shorts의 기본 넘김 방식에 가깝게 동작해 빠르고 가볍게 전환합니다.
- A 키로 자동넘김을 켜거나 끌 수 있습니다.
- 댓글창이 열려 있을 때는 다음 영상으로 넘기지 않고 현재 영상을 반복 재생합니다.
- 채널명/채널 핸들 또는 키워드 기준으로 원하지 않는 Shorts를 강제넘김할 수 있습니다.
- 팝업에서 현재 Shorts가 필터에 걸리는지 바로 테스트할 수 있습니다.
- 최근 시청한 Shorts의 제목, 채널, 썸네일, 시청 시간을 로컬 기록으로 확인할 수 있습니다.
- 설정을 JSON 파일로 내보내거나 가져올 수 있습니다.
- 한국어, 영어, 일본어 UI를 지원합니다.

ShortsScroll은 YouTube Shorts 페이지에서만 동작하도록 설계되었습니다. 분석 데이터를 수집하지 않고, 원격 서버를 사용하지 않으며, 사용자 데이터를 판매하거나 공유하지 않습니다.
```

### English Listing

### Name

```text
ShortsScroll
```

### Short Description

```text
Automatically advances YouTube Shorts and lets you skip Shorts by channel or keyword.
```

### Detailed Description

```text
ShortsScroll helps you watch YouTube Shorts with less manual scrolling.

Core features:
- Automatically advances to the next Shorts video when the current one ends.
- Uses YouTube's native Shorts-style navigation where possible for fast transitions.
- Press A to toggle auto-advance on or off.
- Replays the current video instead of advancing while a comments panel is open.
- Force-skip Shorts by channel name, channel handle, or keyword.
- Test filters against the current Short from the popup.
- Keep a local watch history of recent Shorts, including title, channel, thumbnail, and watched time.
- Show the number of Shorts currently saved in local history.
- Search local Shorts history and open a saved Short from the popup.
- Open a lightweight on-page quick panel from the Shorts page badge for History and Keywords.
- Export and import settings as a JSON backup.
- Supports Korean, English, and Japanese in the popup.

ShortsScroll is designed for YouTube Shorts pages only. It does not collect analytics, does not use a remote server, and does not sell or share user data.
```

### Category

Recommended:

```text
Productivity
```

Alternative:

```text
Accessibility
```

## Privacy

Use `PRIVACY_POLICY.md` as the privacy policy draft. The support/contact URL is GitHub Issues:

```text
https://github.com/BaeSean/ShortsScroll/issues
```

### Single Purpose

```text
ShortsScroll automatically advances YouTube Shorts and provides local controls for filtering, history, and settings backup.
```

### Permission Justifications

#### `storage`

```text
Used to save extension settings, channel and keyword filters, local Shorts watch history, and session counters.
```

#### `activeTab`

```text
Used when the user clicks "Test current Short" in the popup so the popup can request filter information from the currently active YouTube Shorts tab.
```

#### Host permission: `https://www.youtube.com/*`

```text
Required to run on YouTube Shorts pages, detect the current video state, navigate to the next Short, read visible Shorts metadata for filters, and fetch YouTube metadata for the current Short when needed.
```

### Data Usage Notes

```text
ShortsScroll stores settings and recent Shorts history locally in Chrome storage. This can include video IDs, Shorts URLs, titles, channel names or handles, thumbnail URLs, and watched timestamps.

This data is used only to provide the extension's history and filtering features. ShortsScroll does not transmit this data to the developer or to any third-party server.
```

### User Data Categories

Likely relevant categories to declare if asked:

- Website content: current YouTube Shorts title, channel, and video metadata used for filtering/history.
- User activity: recent Shorts watch history stored locally.
- User settings: filter lists, language, badge/debug preferences.

Not used:

- Personally identifiable information
- Health information
- Financial/payment information
- Authentication information
- Personal communications
- Location

## Test Instructions For Review

```text
1. Install the extension and open https://www.youtube.com/shorts/.
2. Let a Shorts video finish. The extension should advance to the next Short.
3. Press A to toggle auto-advance off and on.
4. Open the popup and go to Filters.
5. Add a keyword from the current Short title, then click "Test current Short" to verify the match.
6. Open the History tab and confirm the current/recent Shorts are recorded locally.
7. Open a comments panel on a Short and let the video end. The video should replay instead of advancing.
8. Close the comments panel and let the video end again. Auto-advance should resume.
9. Open the Backup tab and export/import settings JSON.
```

## Assets To Prepare Manually

Chrome Web Store listing assets usually require:

- 128x128 store icon: already available at `assets/icon128.png`.
- At least one 1280x800 screenshot.
- Optional small promo tile: 440x280 PNG or JPEG.
- Optional marquee promo tile: 1400x560 PNG or JPEG.
- Optional YouTube promo video.

Recommended screenshots:

1. Popup General tab.
2. Filters tab with "Test current Short" result.
3. History tab with recent Shorts.
4. Backup tab.
5. YouTube Shorts page with the status badge.

Generated local assets:

- `store-assets/screenshots/01-general.png`
- `store-assets/screenshots/02-filters.png`
- `store-assets/screenshots/03-history.png`
- `store-assets/screenshots/04-backup.png`
- `store-assets/promotional/small-promo-440x280.png`
- `store-assets/promotional/marquee-promo-1400x560.png`

## Items The Publisher Must Provide

- Chrome Web Store developer account.
- Support contact email or support website.
- Privacy policy URL if Chrome asks for one.
- Store screenshots captured from the final extension.
- Final category selection.
- Final distribution settings, such as public or unlisted.
- Final review notes/test account details if requested by the Developer Dashboard.

## Final Pre-submit Checklist

- Load unpacked from a clean folder extracted from `dist/ShortsScroll-0.5.0.zip`.
- Confirm `manifest.json` version is `0.5.0`.
- Confirm popup tabs work.
- Confirm auto-advance works.
- Confirm comments-open replay works.
- Confirm comments-closed auto-advance works.
- Confirm filter test works.
- Confirm history records current and recent Shorts.
- Confirm settings export/import works.
- Capture store screenshots.
- Complete privacy fields in the Chrome Web Store Developer Dashboard.
