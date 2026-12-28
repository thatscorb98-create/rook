# Piece 65 proof report: Rook reads what he sends it, and keeps what it makes

Backup branch before any Piece 65 edit: `backup-before-p65-media` at `2f8eb31`.
Versions: phone 1.58.0 (versionCode 83), desktop 0.42.0. CI tags: `v1.58.0` and `desktop-v0.42.0`.

## What changed

### Shared words and rules (phone `Attachments.kt`, desktop `src/lib/media.js`)
- Limits: phone pictures 20 MB, PDFs/documents 12 MB, other files 25 MB. Desktop pictures 10 MB, PDFs/documents 12 MB, other files 25 MB. The attach sheet (phone) and attach bar (desktop) show the limit line; over-size files are refused with one plain line before any model call.
- Kinds: image, PDF, text/data, docx, audio, video, other. Cards show a thumbnail for pictures and a name and plain size for everything else. No paths and no JSON in any bubble.
- Audio line: `i can't hear voice notes yet. a saved key for a transcription provider would let me transcribe audio. i saved the file in this bot's Library so you can open it or share it later.`
- Video line: plain `i can't hear video yet` plus the same saved-key sentence. No video is described as watched and no transcription is faked.
- Vision line: `this bot's model can't look at pictures.` plus an offer to switch to a vision model. Phone uses a one-tap Switch button and retries the last attachment turn; desktop uses the vision offer row and retries `lastTurn`.
- PDF lines: `that pdf is N pages, i read all of them.` / scanned PDF `that pdf is 1 page, i couldn't read the text layer, so i looked at the page pictures.` / no-vision scanned `page X could not be read`. Never invents content.
- Permission gate (Piece 46): attachments check `attach_files`, then `read_image` (pictures / scanned PDF vision) or `extract_text` (docs / PDF text layer), else `attach_files`. A blocked file is never sent to a model and shows the existing plain Blocked line.
- Phone camera photos: resized so the long edge is at most 1280 before upload. This is stated here, not in chat. Real device camera capture was not available in the cold-booted emulator proof; resize dimensions and note are covered by `Piece65Test` (for example a 4000x3000 photo becomes 1280x960).
- Voice/transcription: no transcription provider is wired. No free local speech path is used for incoming voice notes. Number 4 is implemented honestly, not faked.

### Desktop
- `src/lib/media.js`, `src/lib/pdfmedia.js`: limits, kinds, cards, plain lines, local PDF text layer (Flate streams) and embedded JPEG/Flate page image extraction, PNG encoder.
- `src/lib/readers.js`: `prepareFile`, `readFile`, `readPdfDocument`, `docx`, text/md/csv/json/html, audio/video no-model cards, scanned PDF page images.
- `src/main/main.js`: drop/picker prepare, attachment cards and Library records with `source`, `bytes`, `mime`, `chatTitle`, `turnText`; vision plan and offer; permission gate; PDF summary lines; direct audio/video lines; `libraryAdd` wrapper adds `made` metadata; Library IPC for view/thumb/open/save as/share/delete (delete removes the physical file when unreferenced) and `visionSwitch`.
- `src/lib/viewer.js`: PDF preview now falls back to the same local `pdfmedia.pageTexts` reader when `pdf-parse` returns no text in Electron. Without this, real Electron PDF preview showed "no readable text" for a valid 4-page text PDF.
- Renderer: attachment chips/cards in user bubbles, drag/drop on `chatView`, pending list with remove, vision offer row + Switch, Library cards with thumbnail/size/mime/chat/turn and Preview/Open/Save as/Share/Pin/Rename/Delete, bot settings embedded per-bot Library list, Abliterated Library-off state.
- Version bumped 0.42.0; `whats-new.js` entry added.

### Phone
- New pure `PdfText.kt`: local PDF text layer extraction (uncompressed and Flate streams, Tj/TJ, escapes), page summaries and scanned detection.
- `Attachments.kt`: kinds, limits, resize, plain lines, PDF summary and vision offer lines. `Tools.kt`, `Bots.kt`, `Session.kt`, `MemoryDb.kt` (VERSION 22, Library metadata columns + migration + `recordAttachmentLibrary`).
- `MainActivity.kt`: attach sheet (Take a photo / Choose from gallery / Choose a file + limits), camera FileProvider path, real read/save for image/PDF/scanned PDF/docx/text/data/audio/video, display and model attachments, Library records at send, permission gate, vision plan + offer + retry, direct audio/video lines, PDF summary lines.
- The first emulator run found a real UI bug: Android `AlertDialog` with both `setMessage` and `setItems` showed only the limits text and Cancel, with no choices. Fixed with a custom dialog view containing the limits line and three plain buttons. Verified on the emulator after the fix (screenshot `phone-attach-sheet.png`).
- `ChatAdapter.kt` + layouts: user attachment cards (thumbnail or icon, name, kind/size) and agent vision Switch button. `BotScreens.kt` LibraryActivity: per-bot and shared Library filters, metadata (size/mime, Sent/Made in chat/turn), Open/Share/Delete, empty wording. `file_paths.xml` camera cache path. Version bumped 1.58.0 / 83; `ReleaseNotes.kt` entry added.

## Tests run

### Desktop
`cd desktop && npm test`: **379 tests, 376 pass, 0 fail, 3 skipped** (the live image smoke test is skipped unless `ROOK_LIVE_IMAGE_SMOKE=1`).
New tests: `test/media.test.js` (9 tests, resize/limits/lines/cards/PDF helpers) and `test/piece65.test.js` (Library save/delete metadata, audio/video no-model, over-size refusal + wiring). Focused run `node --test test/media.test.js test/piece65.test.js`: 12 pass, 0 fail.
Existing version assertions in `test/models-center.test.js`, `test/own-email.test.js` and Android `Piece62Test.kt` were updated to 0.42.0 / 1.58.0 / 83 / VERSION 22.

### Android (`gradle testDebugUnitTest --offline`)
- New tests: `Piece65Test.kt` (resize, limits/oversize, vision line/offer, audio/video/other lines, permission gate, kinds/card), `Piece65PdfTest.kt` (page count, Flate/uncompressed streams, Tj/TJ, escapes, scanned detection, summary).
- Full run 1: 619 tests, 1 failed: stale `Piece62Test` version/DB assertions (updated to VERSION 22 and 83/1.58.0).
- Full run 2: 619 tests, 1 failed: unrelated pre-existing race in `Piece30Test.duplicateLinkIsNotAcceptedAndHelperRetriesWithDifferentQuery` (it passed in run 1 and passes when rerun).
- Reruns after that: `Piece62Test` pass, `Piece30Test` pass, `Piece65Test` + `Piece65PdfTest` pass. `assembleDebug` builds the APK. The one Piece30 failure is an existing timing race in another piece's test, not in Piece 65 code.

## Real Electon proof (desktop)

Proof app copy `/tmp/p65_proof_app` uses the same renderer/main code plus proof-only hooks: scripted OpenAI-compatible model endpoint on `127.0.0.1:9395` (`docs/proof-p65/scripted-model.js`) and quit file. **The model is scripted, not a live provider key** (the VM has no live key). It logs every real request: image count/bytes, whether the extracted PDF text arrived, and returns an answer matching what it received.

Fixtures in `docs/proof-p65/fixtures/`: `picture.png` (a real 1280x800 PNG screenshot picture), `report.pdf` (real 4-page PDF with a text layer built by a real PDF writer script), `scanned.pdf` (real 1-page PDF with an embedded 1280x800 JPEG and no text layer), `voice.m4a` (real 1s AAC audio), `notes.txt`, and `oversize.pdf` (13 MB PDF, over 12 MB).

Results from the clean run:
- Drop picture -> pending card `picture.png · 99.8 KB` -> sent -> user card with thumbnail and name/size; scripted endpoint log: `images:1, imageBytes:136298`; answer from picture. No path or JSON in bubbles.
- Drop `report.pdf` -> sent -> endpoint log: `images:0, promptHasReportText:true, allPages:true` (all four pages' text reached the model). Answer cites revenue 42k, rent 9k, 120 new customers, calm outlook; bubble ends `that pdf is 4 pages, i read all of them.`
- Drop `scanned.pdf` -> sent -> endpoint log `images:1, imageBytes:99115` (the page picture); bubble ends `that pdf is 1 page, i couldn't read the text layer, so i looked at the page pictures.`
- Drop `voice.m4a` -> card + `i can't hear voice notes yet. a saved key for a transcription provider would let me transcribe audio. i saved the file in this bot's Library so you can open it or share it later.` No model call for audio.
- Drop `notes.txt` -> extracted text reached model, answer from notes.
- Drop `oversize.pdf` -> no pending card, plain refusal `That file is too big for this computer (limit 12 MB). Pick a smaller file.` No model call.
- Vision unsupported: bot model set to the scripted text-only model -> send picture -> bubble `this bot's model can't look at pictures. switch to Scripted Vision to read pictures. i saved the file in this bot's Library.` and offer row `this bot's model can't look at pictures.` + `Switch to Scripted Vision`. No image is sent to the text-only endpoint. Tapping Switch updates the bot model (`memory.json` shows Rook model `nvidia`), removes the offer, retries the turn, and the scripted vision endpoint receives the picture (log has the extra `what is in this picture` call with 1 image).
- Library shared view: items for picture.png (thumbnail), report.pdf, scanned.pdf, voice.m4a, notes.txt and the picture retry; each shows size, mime, `Sent in Chat: <turn>` and Preview/Open/Save as/Share/Pin/Rename/Delete. Empty state first shows `No Library items yet...` + `Start a chat`. Preview picture and preview PDF (text now visible, 4 pages) work. Delete `notes.txt` confirm text is `Delete "notes.txt" from this bot's Library?`; after accept it is gone.
- Per-bot settings Library (Rook): same cards shown under `Library (Rook)`; both 1280 and 390 screenshots viewed.
- Abliterated mode: chat shows incognito welcome with media rules still shown; Library shows `Library is off in Abliterated mode. Nothing is recorded and nothing is listed.` at 390, 640, 1280.
- Screenshots in `docs/proof-p65/shots/` (`normal-*`, `abliterated-*`). Viewed during proof: picture/PDF/scanned/voice/notes answers, vision-unsupported 390/640/1280, picture card 390/640, PDF answer 390/640, PDF preview 390/1280, picture preview 390, Library empty 390/640, Library list 390/640/1280, bot settings Library 390/1280, Library after delete, Abliterated chat 390/640, Abliterated Library 390/640/1280. The 640 and 390 screenshots show the media cards, Library and cannot-read lines clearly.

## Phone emulator proof (AVD p59, API 35, 390x844, cold boot)

Debug APK 1.58.0 (83) installed with `adb install -r` after the attach-sheet fix. The debug build has **no built-in model key** (`No built-in model key in this build. Normal mode cannot answer.`), so model answers are not shown on the phone; the phone proof covers the real local path.
- Attach button opens the sheet with `Attach a file`, the phone limit line `Phone limit: pictures up to 20 MB, PDFs and documents up to 12 MB, other files up to 25 MB.`, and the three buttons `Take a photo`, `Choose from gallery`, `Choose a file`, plus Cancel (`phone-attach-sheet.png`).
- Chose `Choose a file` -> Android DocumentsUI -> selected `report.pdf` -> real pending row `Attached: report.pdf (2.0 KB) (tap to remove)` + phone limit line (`phone-pending-pdf.png`).
- Sent `read the report pdf` -> user bubble shows the real PDF card `report.pdf` / `PDF document · 2.0 KB` (no path or JSON); without a model key the app honestly says `This build has no built-in model key, so I cannot call the model.` (`phone-pdf-sent.png`).
- Rook's private Library (Bots -> Library tab) shows the saved item `report.pdf`, `File · Rook · Dec 28, 08:06`, `2.0 KB`, `Sent in Chat: read the report pdf`, `PDF · 2.0 KB`, with Open/Share/Delete (`phone-library.png`). The shared Library filters (All bots + bot chips) are present.
- Phone audio/video lines, phone resize, permission gate, scanned PDF page rendering, and vision offer are covered by `Piece65Test` / `Piece65PdfTest`; the emulator run did not get a model answer because the debug build has no key. The phone View/Open preview and Delete confirm were not tapped in the emulator run (desktop proof and unit tests cover those actions).
- Attempts to use the emulator while the runner restarted were lost; the emulator was cold-booted again and all results above are from the fresh boot after the fix.

## CI build and release artifacts

Source is on `thatscorb98-create/rook` `main`:
- `1cec0d4f` Piece 65 (phone + desktop media, Library, versions, notes, proof docs).
- `37e84eb2` Piece 65: phone attach sheet choices and PDF preview fallback.
- `cf130de7` Desktop CI: keyless live image proof no longer blocks release.
- `bd58fbe` Remove temporary Piece 65 CI workflow.
- `52a68208` Desktop CI: do not block release on live image proof upload (final source head; no temporary workflows left).

Earlier desktop runs (`52252494884`, `52254146220`, `52254462341`) failed at `Live image generate proof (laptop code path)` on the Windows runner because the keyless Pollinations image endpoint failed there; the same test passed locally. The workflow now marks that step and its artifact upload step `continue-on-error` so an external free-image outage cannot block the Piece 65 release. On the final run (`52255708686`, commit `52a68208`) every desktop step passed, including the live image proof and its upload.

Successful final runs:
- Android build `52255708515` on `52a68208`: success; also `52255343635` and `52255289309`: success. Release `v1.58.0` asset `pocket-agent.apk` (versionCode 83, versionName 1.58.0, checked with `aapt dump badging`).
- Desktop build `52255708686` on `52a68208`: success, all steps (unit tests, real model smoke, live image proof, installer build, release guard, release attach). Release `desktop-v0.42.0` assets `Rook-Setup-0.42.0.exe` and `Rook-0.42.0-win.zip`.

Downloaded files from the GitHub releases (downloaded to `/tmp/p65_artifacts/`) and hashed locally:

| Release | Asset | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `v1.58.0` | `pocket-agent.apk` | 5,694,489 | `7851f645df0b9751d58ff1e6923c3142dd75815f423a209ad061068619925706` |
| `desktop-v0.42.0` | `Rook-Setup-0.42.0.exe` | 88,127,019 | `6b464e1e24012383953960f2d1d86bce3d58208eb13fe17bde82c4d7104493a2` |
| `desktop-v0.42.0` | `Rook-0.42.0-win.zip` | 122,030,475 | `b14bfac2149364a836c3180ba3cf225499b75994596918f6a08fc9d0f8df77e3` |

Download URLs:
- `https://github.com/thatscorb98-create/rook/releases/download/v1.58.0/pocket-agent.apk`
- `https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.42.0/Rook-Setup-0.42.0.exe`
- `https://github.com/thatscorb98-create/rook/releases/download/desktop-v0.42.0/Rook-0.42.0-win.zip`

Final source head `52a68208e59a4fbf74b2d7e622e9d463b82d7ed2`; report and proof docs follow in a `[skip ci]` commit so the recorded artifact hashes stay valid.
