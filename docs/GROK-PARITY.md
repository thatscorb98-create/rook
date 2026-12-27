# Rook vs Grok Bot: feature gap audit (piece 25)

Date: 2026-12-26. Rook baseline: phone v1.23.0 (now 1.31.0) and desktop 0.9.0 (now 0.15.1).

## Sources read for this audit

Official Grok Bot pages read on 2026-12-26:

- https://docs.grok.com/grok-bot/overview
- https://docs.grok.com/grok-bot/bots
- https://docs.grok.com/grok-bot/chat-and-collaboration
- https://docs.grok.com/grok-bot/files-and-results
- https://docs.grok.com/grok-bot/skills-routines-and-automations
- https://docs.grok.com/grok-bot/routine-triggers
- https://docs.grok.com/grok-bot/computer-and-apps
- https://docs.grok.com/grok-bot/mobile

Pages I could not read or confirm directly:

- https://x.ai/news/introducing-grok-bot — search results named this announcement page, but I did not open it. Nothing below depends on it.
- https://grok.com/pricing and https://grok.com/grok-bot — not read (the web search could not confirm them as current official pages). Pricing and plan limits are not part of this table.
- Other docs.grok.com pages listed in the site menu (pages, vault, slack, teams, initiative, settings, FAQ, etc.) were not read. Rows that would depend on them are marked "not audited" or are based only on the pages above.

Note: some retrieved page text referred to "SpaceXSI" in legal links and privacy wording. I record only the feature facts stated on the pages above.

Rook status below is based on `README.md`, `PROGRESS.md`, `CHANGELOG.md` and the v1.23.0 code in this repo. Status key: **have** = works in Rook today; **partial** = some of it works; **missing** = not built.

## Feature table

| Grok Bot feature (what it does) | Source page | Rook status | Note |
| --- | --- | --- | --- |
| Named Bots as teammates with a name, job, own chat and working context | `docs.grok.com/grok-bot/bots` | **have** | Phone has bots table, Bots screen, per-bot chats, per-bot memory and skills. Desktop stores bots and delegates to them. |
| Primary Bot that checks in and coordinates other Bots | `docs.grok.com/grok-bot/bots` | **partial** | Piece 37 adds a phone lead bot (Rook by default, shown as `Lead`, editable), plain-text coordination, team check requests and an off-by-default scheduled lead check-in in Rules using real job/routine state. Desktop 0.17.0 has no lead role or check-in. |
| Bot memory: lasting preferences, rules, facts, dated work log; per-bot and shared; view/correct/remove in chat | `docs.grok.com/grok-bot/bots` | **have** | Phone SQLite + desktop `memory.json`, shared encrypted sync, "What I remember" screen, `remember`/`recall`. No separate import-from-another-assistant flow. |
| Group chats with 2–6 Bots, `@` mentions, replies, handoffs visible in the group | `docs.grok.com/grok-bot/chat-and-collaboration` | **partial** | Piece 37 makes phone group chats work: create/edit 2–6 bots, everyone-answers or lead-only plain text, `@Name`/`@everyone`, sequential replies with a thinking row, one plain handoff line, 3-answer cap, 60 s timeout, loop guard, own memory/thread history, and `Groups: off` in Abliterated. Desktop 0.17.0 has no group chat screen. |
| Bot-to-bot handoff (one bot gives a piece to another bot in its own chat) | `docs.grok.com/grok-bot/chat-and-collaboration` | **have** | `delegate_to_bot` / `join_delegations` on phone and desktop, depth 2, 3 pieces at a time, 60 s timeout, Abliterated off. |
| Shared persistent cloud computer: browser, filesystem, terminal; work continues while the phone/laptop is closed | `docs.grok.com/grok-bot/overview`, `docs.grok.com/grok-bot/computer-and-apps` | **partial** | Free GitHub Actions runner "cloud computer" (`cloud_run`, approval first): shell, fetch, python, write. Not persistent, no interactive browser/desktop, no saved logins. |
| Connected apps: Gmail, Google Calendar/Drive/Docs/Sheets/Slides, GitHub, Notion, Slack, Teams, Linear, PagerDuty, 1Password, MCP/custom connectors | `docs.grok.com/grok-bot/computer-and-apps`, `docs.grok.com/grok-bot/overview` | **partial** | Rook has Gmail, Google Calendar, Drive, phone calendar/contacts/SMS, GitHub connector and custom MCP. Google connection is blocked until Corbin turns on Google 2-step. No Slack, Teams, Notion, Linear, PagerDuty, 1Password, Outlook. |
| Skills: save a repeatable method, use it by name across chats/bots | `docs.grok.com/grok-bot/skills-routines-and-automations` | **have** | Long-press a finished reply → "Save as skill" (phone), `save_skill`/`use_skill`/`list_skills`, desktop Save as skill. Skills are per bot; team publishing and teach-by-demonstration are missing. |
| Routines: scheduled workflow for one Bot, start time in the future, pause/resume/test/delete, run history | `docs.grok.com/grok-bot/skills-routines-and-automations` | **partial** | Phone `Routines` screen: every N minutes/hour/day/weekdays, Gmail filter trigger, web page watch, pause/resume/run now/delete/run history/suggestions. Desktop has no routines screen. |
| Routine triggers from app events: Slack, GitHub, Teams, Linear, PagerDuty, Bot email, Gmail, webhook, watch a web page | `docs.grok.com/grok-bot/routine-triggers` | **partial** | Rook triggers: schedule, Gmail filter, web page watch (every 15 min, up to 5). Gmail trigger also exists as a routine type. No Slack/GitHub/Teams/Linear/PagerDuty/email/webhook triggers, no reply/subject filters beyond the Gmail query. |
| Approvals and Auto Review: consequential actions stop on a card; rules can auto-review | `docs.grok.com/grok-bot/approvals-security-and-privacy` | **partial** | Piece 36 adds phone Auto Review rules (exact match, deny wins, deny-only for payment/delete/public page publish, run log, Abliterated off). Rook still shows approval cards for other consequential actions and some non-rule tool approvals. Desktop still has cards only and no Rules view. |
| Files: attach images/audio/video, PDF, Word, Excel, PowerPoint, CSV/JSON/YAML, code, HTML, email, notebooks; make files | `docs.grok.com/grok-bot/files-and-results` | **have** | Phone attachments (text, markdown, CSV, image, PDF) and make/read xlsx, pptx, pdf, docx, csv, txt, md, json, yaml; file cards and in-app viewer. Audio/video/notebooks are not read. |
| Images: make pictures from a description or reference images, several aspect ratios | `docs.grok.com/grok-bot/files-and-results` | **partial** | Free Pollinations image generation works in both modes, with "edit" done by rewriting the prompt from a source picture (not true image-to-image). No person-reference or 14-image video references. |
| Videos: make short 1–15 s clips from text or images | `docs.grok.com/grok-bot/files-and-results` | **missing** | No free video generator is built. |
| Library: per-Bot list of pages, files, apps, images, videos, links, grouped by recency | `docs.grok.com/grok-bot/files-and-results` | **partial** | Piece 34: phone has a private per-bot Library tab/button and a menu Library entry with all bots + bot filter, holding files, images, pages, links and saved results, with type filters and counts, recency groups, Pinned row, search, Pin/Rename/Delete and page-delete prompt. Desktop 0.17.0 has its own Library view reading the synced `library` kind. No apps or videos in the Library. |
| Shareable Pages (a Bot builds a web page card you can open and share) | `docs.grok.com/grok-bot/pages` (menu link; page not read) | **have** | Pieces 31–32: long-press Share on a finished answer makes a public GitHub Pages page in `thatscorb98-create/rook-pages` with a random slug, dark blue readable HTML, Copy link, Open link and Remove page; failed drafts publish again with one tap; off in Abliterated. Phone publish, Copy link, Open link 200, Remove page and Open link 404 were proven live at 390x844 with a real GitHub token in `PROOF-v1320.md` (debug-only stored-token seed; release build has no seed path). Desktop reaches the same GitHub Pages publish path; Windows runtime unverified in the VM. |
| Bookmarks / booking hotels / Bot makes phone calls / real payments | `docs.grok.com/grok-bot/chat-and-collaboration` | **missing** | Rook has only a payment request card that opens a URL; no booking, calling or card vault. |
| Own email address (`name@mail.grokbot.com`) for Bots to receive/read/send mail | `docs.grok.com/grok-bot/computer-and-apps` | **missing** | Needs a mail service/domain (paid). Left for Corbin to decide. |
| Vault and secure sign-in (saved logins, secure forms, 1Password) | `docs.grok.com/grok-bot/vault` (menu link; page not read) | **partial** | Piece 35 adds a phone Vault for saved logins (Keystore AES-GCM at rest, phone-credential lock, background and 2-minute idle auto-lock, copy buttons with 30 s clipboard clear, Abliterated off) and **Fill from vault** in Rook's in-chat browser with host matching and a searchable picker for non-matching pages. No 1Password import/handoff, no desktop Vault, no fill in the legacy link browser. |
| Slack, Microsoft Teams, tag @bot on X, X Chat | `docs.grok.com/grok-bot/slack`, `.../microsoft-teams`, `.../tag-on-x` (menu links; not read) | **missing** | Requires external accounts/sign-in. Not started. |
| Local desktop computer control: commands on your own laptop, ask/always/never policy | `docs.grok.com/grok-bot/computer-and-apps` | **partial** | Rook Windows has laptop control with an approval window for each command; phone can drive the paired laptop through the same bridge. Not audited against every policy option on the Grok page. |
| Phone apps: calendar, contacts, location, alarms/timers, reminders (iPhone), Home (iPhone) | `docs.grok.com/grok-bot/mobile` | **partial** | Rook phone reads/writes phone calendar (with permission) and contacts, and sends SMS drafts with approval. Location is now added in piece 31 (one permission card, rough place, near-me answers); Apple Home and Clock-app alarms are still missing. **Alarms/timers/reminders: now added in piece 25** (Rook's own notifications, not the Clock app's ringing alarm; one-shot at a local time or repeating daily/weekdays/weekly/every N minutes ≥15; Timers list in Routines screen; same tools on Windows with system notifications). Google side of calendar is blocked on 2-step verification. |
| Voice: dictation into the composer, live voice chat with the Bot answering aloud, voice memos | `docs.grok.com/grok-bot/mobile`, `docs.grok.com/grok-bot/chat-and-collaboration` | **partial** | Rook 0.7.0 added hold-to-talk and spoken replies (README, `Voice.kt`). Corbin reports the mic button does nothing today; a new voice piece was stopped on request, so this was not re-verified or rebuilt in piece 25. |
| Search across messages, bots, groups, files, routines | `docs.grok.com/grok-bot/mobile`, `docs.grok.com/grok-bot/chat-and-collaboration` | **have** | Phone has a Search screen (messages, bots, groups, files, routines). Desktop has chat find/palette limited to the open session. |
| Sync across phone and desktop, same conversations and memory | `docs.grok.com/grok-bot/mobile` | **have** | Shared encrypted memory/skills/etc. sync over a private GitHub store; both apps ship. A sync bug in one field would still be a partial case, not seen in tests. |
| Notifications when a Bot has a result, question or approval | `docs.grok.com/grok-bot/mobile` | **partial** | Piece 36 adds a phone per-bot **Notify me** switch (on by default); off suppresses that bot's notifications while chat still shows results, questions and approval requests. Phone posts notifications for jobs, tasks, timers and background chat events; Abliterated posts none. Desktop still has no per-bot switch. |
| Share sheet into the app (share text, photos, files, PDFs) | `docs.grok.com/grok-bot/mobile` | **have** | Phone `ACTION_SEND` handles text, images, PDF and shared files. |
| Bot marketplace, templates, share a Bot as template, team bots | `docs.grok.com/grok-bot/overview`, `docs.grok.com/grok-bot/bots` | **missing** | No template sharing or marketplace. Not free/offline, not planned now. |
| Plans, weekly usage limits, usage resets, referrals | `docs.grok.com/grok-bot/mobile` | **not applicable** | Rook is free with free model providers; no paid plans. |
| Team Bots, teams/enterprise admin, single tenant, SSO, network controls | `docs.grok.com/grok-bot/teams-and-enterprises` (menu link; not read) | **missing** | Not audited; not relevant for one user. |

## What piece 25 changed from this audit

1. **Alarms, timers and one-shot reminders** (was missing on both platforms) — added on phone and Windows. See `CHANGELOG.md` 1.24.0 / desktop 0.10.0.
2. **Team-job reliability** (criterion 2 of PROOF-v1210: helpers timed out on search pages and picked dead URLs) — helper prompt now forbids search-result pages as sources and asks for one real article, a 50 s hard stop returns what the helper has, and the team retries one failed helper once with a smaller one-page brief. Unit tests cover the retry rules; a live emulator run is reported in `PROOF-v1240.md`.

## What piece 33 changed from this audit

1. **Own email address for Rook** (was missing) — added on phone and desktop with the existing hardwired AgentMail key, no new key or paid plan. Rook has one real inbox (`disturbedfear617@agentmail.to` live), shown with Copy in Settings and the **My email** screen, synced to desktop and shared with Local Reach Workshop. Inbox is plain text only with mark read and delete confirm; send and reply require Corbin's yes on a card that shows From, To, Subject, whole body and that it goes out as him. Abliterated shows only `Email: off`. Live proof in `PROOF-v1330.md`; Windows runtime not available here.

## What piece 34 changed from this audit

1. **Per-Bot Library** (gap 7) — added on phone and desktop. Each bot has a private Library with files, images, pages, links and saved results; type filters with counts, recency groups, Pinned row, search by title or bot name, Pin/Rename/Delete and a page-delete prompt for the public page. Items are stored in the existing SQLite database and synced as kind `library`. Abliterated records and lists nothing. Live phone proof in `PROOF-v1340.md`; live page publish was blocked because the release phone had no GitHub connection. Desktop view is covered by unit tests and the Windows build only; desktop does not yet auto-record its own files, images or results.

## What piece 35 changed from this audit

1. **Vault and secure sign-in** (gap 8, phone partial) — added on phone: `vault_items` in the existing SQLite DB with AES-GCM ciphertext from an Android Keystore key, phone-credential lock (BiometricPrompt with device credential fallback; legacy confirm screen on API 26/27), background and 2-minute idle auto-lock, Settings **Lock vault when app closes**, copy username/password with 30 s clipboard clear, Abliterated `Vault: off`, and **Fill from vault** in the in-chat browser for matching saved logins with a searchable picker when nothing matches. Live proof in `PROOF-v1350.md`. Desktop was left untouched (no Electron runtime here to verify `safeStorage` safely); 1Password import/handoff and fill in the legacy `BrowserActivity` are still missing.

## What piece 36 changed from this audit

1. **Approvals and Auto Review** — added on phone: `AutoReview.kt` rule engine (exact match, deny wins, payment/charge, delete and public page publish deny-only), SQLite tables `auto_review_rules` and `auto_review_log` (last 50), Rules screen (`RulesActivity.kt`), step lines in chat, rule-named refusals, sync kind `rules`, and Abliterated off state (`Rules: off`; actions still ask). Live proof in `docs/PROOF-v1360.md` and `docs/proof-p36/`.
2. **Per-bot notifications** — added on phone: **Notify me** switch in each bot's settings (on by default, synced with the bot), suppression of that bot's result/question/approval notifications while chat still shows them, and no notifications at all in Abliterated. Desktop was left untouched at 0.17.0 (no Electron runtime here to verify a desktop Rules view safely); desktop Rules view, desktop per-bot switch and cross-device rules sync remain open.

## What piece 37 changed from this audit

1. **Group chats with 2–6 Bots** — fixed on phone: `GroupRules.plan` routes `@Name` to one bot, `@everyone` to a capped full round, and plain text to the lead alone unless the group is set to everyone answers. `GroupLoopGuard` enforces 3 answers, 60 s timeout and no handoff loops; `GroupTeamOps` shows one plain handoff line; bots keep separate own-chat history and store what they said in the group in their own memory; the group thread has its own stored history. Live proof and screenshots in `docs/PROOF-v1370.md` and `docs/proof-p37/`.
2. **Primary Bot** — added on phone as the lead bot (`bots.lead`, Rook default, `Lead` tag, editable), a scheduled off-by-default `Rook opens a check-in chat` setting in Rules with daily time and group picker (WorkManager + boot reschedule), and `check with the team` summary handling. The check-in uses real bot job, routine, next-run and last-run state. Desktop was left untouched at 0.17.0 (no Electron runtime here to verify a desktop group/lead change safely); desktop groups, desktop lead role and check-in, and cross-device group/lead sync remain open.
3. **Abliterated** — no groups, no group history saved, no lead check-ins, no notifications; menu and group screen show `Groups: off`.

## What piece 38 changed from this audit

1. **Reliable model turns** — fixed on phone: shared model call path with a hard 45 s per-provider budget, one retry after a fast failure, automatic fallback through Gemini → NVIDIA → Kitani for every tool step and the step-budget final answer, failed providers skipped for the rest of the turn, one plain switch line (`Gemini is busy, trying another model`) and one plain final line only when all providers fail. The raw `Model call failed: ...` group line is gone.
2. **Provider health that survives restarts** — added on phone: local health record per provider (last success, last failure, failure streak, failed-today, average latency, status) and a 5-minute cooldown after two failures in a row. The next call orders the chain with cooling providers last (never removed). Abliterated keeps its own separate cooldown record only, stays on its own endpoint and records no usage stats or recent calls.
3. **Models screen** — added on phone: Settings **Models** row with provider status dots (Working, Busy, Out of quota, Not checked), last answer, average latency, failed today, cooldown countdown, next try order, a real **Test models** button and the last 20 calls (time, provider, purpose, latency, outcome; no prompt text or keys). Abliterated shows dark-red `Models: off`. Live proof in `docs/PROOF-v1371.md` and `docs/proof-p38/`.
4. **Desktop** was left untouched at 0.17.0 (no Electron runtime here to verify a desktop Models screen or health store safely); desktop Models screen and health remain open. Direct non-Agent callers (automation compare, vision/document summarize, image prompt check) still use their old direct loops and are not shown in Models.

## What piece 39 changed from this audit

1. **Bring-your-own OpenAI-compatible provider** — added on phone so more fallback destinations can be added with a free key: **Add provider** on Models takes only Name, Base URL (https only), Model name and API key, speaks plain `POST <base>/chat/completions` with `stream:false` (keeps typed URL unless it ends `/v1`, then appends only `/chat/completions`), encrypts the key with the Vault's Android Keystore key in the existing SQLite DB (version 12, `custom_providers`), masks it, lets it be replaced or deleted, and keeps it out of chat, steps, logs, recent calls and sync. Add-form **Test** sends one real prompt before save. Custom providers join the Normal chain after built-ins by default and can be reordered Up/Down through the full chain; retry, 45 s budget, cooldown, health, switch lines and recent calls apply the same way; Turn off/on and Delete with confirm are included. Abliterated stays on its own endpoint only and shows `Models: off`. Live proof in `docs/PROOF-v1390.md` and `docs/proof-p39/` used a local HTTPS OpenAI-compatible stub because no free third-party key was reachable; no real third-party provider was added. Desktop was left untouched at 0.17.0.

## What piece 40 changed from this audit

1. **Clock-app alarms and timers (gap 6, phone done)** — added `ClockAlarms.kt` and the `set_clock_alarm` tool for Normal and Abliterated: real `ACTION_SET_ALARM` (hour/minute/message/`SKIP_UI=true`) and `ACTION_SET_TIMER` (length seconds/message/`SKIP_UI=true`) intents into the phone's Clock app, with one retry without `SKIP_UI` when refused or when an alarm is not confirmed (up to 8 s for a cold start). `resolveActivity` is checked first; no handler returns one plain line offering a Rook reminder instead. The chat shows a plain step and a Clock card (`Alarm set for 7:00 am, 'wake up'`, `Timer set for 10 minutes, 'tea'`); missing/wrong time asks one short question. Reading alarms back is refused plainly because Android has no public list API; list questions are answered directly without screen control. Abliterated works with no memory/file/sync writes. Live proof in `docs/PROOF-v1390-clock.md` and `docs/proof-p40/`. Desktop stays 0.17.0 with a phone-feature prompt line.

## What piece 41 changed from this audit

1. **Honest action claims (reliability)** — phone and desktop now check final plain-text action claims against successful tools in the same turn using a narrow fixed word list plus real tool names. Backed claims keep the existing step and card; an unbacked claim gets one app-generated `ACTION CHECK:` nudge naming the real tool, and if the retry still has no tool, one plain line (`I did not do that. My model did not run the step. Want me to try again?`) with a phone Try again button. Normal logs one Models recent entry `action retry: no tool call` without prompt text or keys; Abliterated logs `recent=false` and writes no memory/files/sync. Desktop 0.17.0 uses the same rules with its existing Retry UI. Live proof in `docs/PROOF-v1400-honest.md` and `docs/proof-p41/`; desktop GUI was not run here (Node agent-loop proof only).

## What is still missing for Grok Bot parity, in order

1. Voice that really works (mic talk + spoken replies) — stopped on request; needs a fresh piece.
2. Reliable team jobs proven live on the phone, then desktop parity for routines/timers list where absent.
4. Event triggers beyond schedule/Gmail/watch: GitHub, Slack, webhooks (needs accounts/sign-in).
5. Google connection (blocked until Corbin turns on Google 2-step verification).
6. Clock-app alarms — phone done in piece 40 (set real alarms/timers; Android has no public API to list them back); desktop is a phone-feature prompt only. (Rook's own location-aware answers were added in piece 31.)
7. Per-Bot Library with filters/pinning — done in piece 34 on phone and desktop (desktop runtime unverified here). Videos/apps are still not in the Library.
8. Vault / secure sign-in and 1Password-style handoff — phone Vault and in-chat browser fill done in piece 35; 1Password handoff, desktop Vault and legacy link-browser fill still missing.
9. Video generation (no free service built; audio/video reading also missing).
10. Bookings, phone calls, real payments.
11. Slack/Teams/X integrations, marketplace/templates, team/enterprise controls.
