# Changelog

All versions of Rook (formerly Fixer) for Android (`com.corbin.pocketagent`). Newest first.

## 1.82.0 / desktop 0.66.0 (Piece 87) - teach by recording: save a real job as a routine and replay it

- A Record button sits in chat on desktop and phone. While recording, every action Rook takes is written to a draft step: the tool, its inputs, what it gave back and one short plain line of what the step did in Rook's words. Stop and save stores the routine with a name, one-line description, bot, channel and ordered steps.
- The Routines screen shows saved routines for the current bot and channel. Every step can be read, its inputs edited, its plain line changed, steps deleted or reordered, and an input marked as asked-for at run time with a prompt. The screen states plainly that a recorded routine is a fixed list of steps with fixed inputs and does not understand the job.
- Replay runs the steps in order with plain chat lines such as step 2 of 5: opening the file. A missing asked-for value or a failed step stops with a plain line. Payments, sends, deletes, posts, uploads, writes, commands and any other action that changes the world always stop before running and need a fresh approval; replay never repeats them on its own.
- Routines use the existing memory storage and sync with a new routines sync kind, and respect the channel fence: a routine made in one channel is not offered in another. Phone DB 38 adds the taught_routines table; desktop memory schema 20 adds taughtRoutines.
- Proof: real recorded Gemini job, saved, replayed before and after an edit, real missing-input and approval stops, channel fence check, desktop screenshots at 1280x800 and 390x800, real Android emulator screenshots at about 390 dp wide, plus desktop and Android unit tests. Phone 1.82.0 (versionCode 107), desktop 0.66.0.

## 1.81.0 / desktop 0.65.0 (Piece 85) - channels: separate places so one topic never mixes with another

- A channel is a named place for one subject such as Rook build, Court case or Finances. Each channel has its own chats, memory facts and tasks, about text, draft cards, follow-ups, alarms, timers and scheduled jobs. A row created in one channel never shows up in another.
- The channel name sits in the top bar on phone and desktop. Tapping it opens the channel list with cream cards, navy outlines and the plain line saying what a bot can see in this channel. Recent channels come first. The command palette also has a Channels section and jumps straight to any channel.
- Create a channel and edit its about text in the list. The bot always sees the about text for the active channel in its system prompt, plus only that channel's facts and tasks. The same bots work across channels; one bot in Court case cannot recall Finances facts. Abliterated mode shows Channels off, never lists or reads any channel, writes nothing and still deletes temp files on exit.
- Phone DB 37 adds a channels table and channel_id columns on facts, tasks, chat_sessions, draft_cards, follow_ups, scheduled_jobs, job_results and routine_runs. Desktop schema 19 adds channels, activeChannelId and channelId on facts, tasks, sessions, draftCards, timers, routines and followUps. Old rows move to Main (id 1); chat ids, message links and history are kept.
- Real gaps kept safe and named: sync still carries only the Main channel's existing fields, and group chats, teams, approvals, Vault, files and the background run queue stay global rather than pretending to be scoped. Channels stay on this device; the new-channel card says so.
- Automated tests cover the memory fence (same bot, two channels, different facts, prompts, tasks, sessions and Abliterated) and the migration. Phone 1.81.0 (versionCode 106), desktop 0.65.0.

## 1.80.0 / desktop 0.64.0 (Piece 84) - one command palette that jumps anywhere in Rook

- A command palette now finds and opens real things on this device: bots, chats, teams, screens (Settings and each section), saved skills and the main actions (New chat, Start a job, New bot, Approvals, Vault, Alarms, Library, Marketplace, Toggle mode).
- Desktop opens it with Ctrl+K or Cmd+K, Esc closes it, arrow keys move the selection and Enter opens it; there is also a top-bar button. Phone has a clear top-bar button, a Command palette row at the top of the side menu, and hardware Back closes it.
- Typing fuzzy-matches on title and section, best match first. An empty box lists recent things first. Every result shows the section name beside it. Jumping opens the real screen with its real state, built only from rows and routes that exist on that device.
- Abliterated mode never lists or opens the Vault, and device bots, chats, teams and skills stay out. Hidden and archived bots, their chats, skills and any team containing them stay out. Results never include message bodies, skill steps, keys, tokens, passwords or secrets.
- The palette uses cream cards and navy outlines like the app's draft cards. Phone fits at 390 wide with no sideways scroll, 56dp touch rows and an inset-aware panel that stays above the keyboard; desktop fits at 640x800 and 1280x800.
- Unit tests cover fuzzy matching, ranking, recents, hidden-bot rules, Abliterated Vault rules and no-secret rules. Real screenshots show the palette open and after a jump on the API 35 emulator and in Electron at the required sizes. Phone 1.80.0 (versionCode 105), desktop 0.64.0.

## 1.79.0 / desktop 0.63.0 (Piece 83) - a job sent to another machine really runs there

- A job sent to another machine is now a real handoff item with its own id, target machine, exact request and settings, queued time and a state: queued, taken, running, done, failed, expired or cancelled. It travels through the existing encrypted sync channel; no new server or account.
- The target machine sees items for itself, atomically takes one (only one device can win a race), runs it with its own keys, tools and files, and sends progress and the result back. The asking device shows live progress and the final answer on the same chat card with the machine that did it. A taken item is never run twice.
- If the target is off, the item stays queued and the card says Waiting for that machine with the queued time. If nobody takes it within 30 minutes it expires and offers Retry here or Retry there. No silent stall and no vanished job.
- Files made by the job land on the machine that made them and are listed with their real path from that machine. Cancel works from either side, stops the runner and ends as one agreed cancelled state. Keys and passwords never travel with a handoff; a machine without the needed key says so plainly and offers to run it here.
- Phone DB 36 and desktop schema 18 add the handoff queue and link run cards to handoffs, keeping all old data. A pre-Piece 83 job that was waiting on another machine moves to the local device instead of hanging.
- The generic Phone proof workflow no longer runs automatically after every Android build; it now runs only when dispatched manually.
- Phone 1.79.0 (versionCode 104), desktop 0.63.0. Proof runs one real release APK on an API 35 emulator and one real Electron desktop app at the same time over a local proof sync channel, with a local scripted model; no live provider was called.

## 1.78.0 / desktop 0.62.0 (Piece 82) - pick the machine that runs the job

- Rook now keeps a real machine list: this phone, this laptop and any other copy that has sent a real heartbeat. Each row shows the name you set, the platform, the app version, when it was last seen and whether it can run a long job now. Only paired, seen machines appear; Rook never invents one.
- Every machine has two plain states. A fresh heartbeat shows Reachable now with the time and the machine is offered for work. A machine that is off or quiet is shown as Not reachable with its last-seen time and is not offered for work.
- Any job can carry a machine choice: this device, a named machine or auto. Auto sends work that needs local files or a long run to a reachable laptop and keeps a quick job on the phone, with one plain line saying why. A job card shows the machine that did the work, and asking "which machine is this on" answers from the real run record in one line.
- If the chosen machine goes away during a job, the job stops once and the card says it went away, with Retry here or Retry there. Nothing runs on both machines at once. One job runs on one machine.
- Machines sync newest-wins, including renames and removals. A removed machine stays removed and never comes back from a later heartbeat. Removing removes only the entry, not files or memory on that machine. Passwords and keys never leave the machine where they were entered.
- Phone DB 35 adds the machines table and machine fields on jobs; desktop memory schema 17 adds machines and localMachineId; old fields stay and existing jobs get the current device as their machine. Phone 1.78.0 (versionCode 103), desktop 0.62.0. Proof used two local scripted peers; no real second machine was used, and a job sent to another real machine waits because remote execution is not wired yet.

## 1.77.0 / desktop 0.61.0 (Piece 81) - draft cards you can read and send

- When Rook writes an email, a Slack message or a calendar event, it arrives as a cream card with a navy outline in the chat: the kind, the real recipient, channel or time, the subject when there is one, and the full body in a readable box. Nothing sits sideways at 390x844.
- Edit changes the body in place with Save and Cancel, and those words are what get sent. Send makes the real call and turns the card into one plain receipt line with the target and time. Discard greys the card and never sends. A plain error appears in words with Retry. No card ever sends itself.
- A direct send call from the model is held as a waiting draft card with one plain line; it is not an approval prompt, never auto-confirms and leaves the always-allow approvals working for other tools. A key or password request opens a locked secret card with a masked field; the value goes to the Vault and never to chat, history or logs, and only a hint like "ends in 4f2a" stays on the card.
- Cards are stored with the chat: phone DB 34 adds `draft_cards`, desktop memory schema 16 adds `draftCards`, keeping every old field and default. Waiting, sent, discarded and saved cards show the same state after reload or restart. Cards sync newest-wins and an unsent draft never sends from the other device.
- On the phone, Send uses the real Gmail, Slack and phone or Google Calendar paths. On desktop, Send uses the connected Gmail account and Slack; desktop has no calendar writer in this build, so a calendar card there can be edited or discarded and Send shows a plain line with Retry. Phone 1.77.0 (versionCode 102), desktop 0.61.0.

## 1.76.0 / desktop 0.60.0 (Piece 80) - per-bot model allowlist and provider restriction

- Each bot has an allowed model list and an allowed provider list. Blank means it uses the global model list; "none" means it stops; a saved list limits that bot to those models or providers only.
- Options > Bots shows checkboxes for every model and provider, with Select all, None and Use global list. A bot with no allowed models shows a plain warning and stops instead of calling a model.
- Before a model call the allowlist is enforced on phone and desktop. A blocked choice falls back to the first allowed model and says plainly, for example "Rook is not allowed to use that model, so I used the NVIDIA one." Unattended scheduled and trigger runs keep that line or stop line in their recorded result. Abliterated mode ignores the allowlist and shows "Model allowlist: off".
- Chat and bot chat headers show the last model used for the last step. Saved lists sync newest-wins, and keys for models no longer on the device are dropped with a plain note. Phone DB 33 and desktop memory schema 15 add the two fields with defaults; existing bots keep the global list. Phone 1.76.0 (versionCode 101), desktop 0.60.0.

## 1.75.0 / desktop 0.59.0 (Piece 79) - more than one account per connector

- Each connector holds an account list: label, address or handle, when it was added, which one is default and whether it is signed in on this device. The cap is 8 accounts per connector. Adding a second account never removes or re-authorizes the first.
- When a task needs a connector with two or more accounts, Rook asks one plain line first, for example "Which email: thatscorb98 (thatscorb98@gmail.com) or corbinjs98 (corbinjs98@gmail.com)?". The answer is remembered for that chat only. An up-front phrase ("use corbinjs98", "the corbinjs98 one", "my work github") skips the question; an unknown phrase asks with the real list and never guesses.
- Options > Connectors shows each connector's accounts with Default marked and buttons to add, remove or make default. Removing one keeps the others signed in; removing the last turns the connector off cleanly. On the other device synced accounts arrive as not signed in with a one-tap Sign in.
- Saved items and tool results say which account they came from, and two accounts used in one task do not mix results. Account lists and defaults sync newest-wins like other settings. Abliterated shows no account lists and remembers nothing across the session. Phone DB 32 migrates an existing single account into a one-item list as default; desktop memory schema does the same. Phone 1.75.0 (versionCode 100), desktop 0.59.0.

## 1.74.0 / desktop 0.58.0 (Piece 78) - always allow approvals

- Approval cards now have a third choice next to Approve and Deny: Always allow this. Tapping it approves this one and remembers that narrow kind of step for that bot, so harmless things you already said yes to stop asking.
- A rule is one bot, one tool and one scope when the tool has one, such as one folder or one calendar. The card shows the plain line before you tap: always allow Two to read files in Documents. Sending email or messages, posting, deleting, paying, spending, installing, changing settings, running commands and anything high risk are never remembered and always ask.
- Options has an Always allowed list for each bot, with Remove on each rule and Clear all. Removing a rule makes the bot ask again from the next step. Rules survive an app update and sync like other bot settings. Abliterated keeps no rules and shows none. The chat says what happened in plain words: Two can read Documents without asking now. Change that in Options.
- Desktop and phone proof cover the card with the third choice, the Options list with a rule, and a removed rule bringing the card back. Desktop 0.58.0, phone 1.74.0 (versionCode 99).

## 1.73.0 / desktop 0.57.0 (Piece 77) - bots as coworkers
- A read-only peer tool (`peer_bot`) lists Corbin's bots with each state (Idle, Working, Waiting for you) and a short plain line, then reads the last part of another bot's current or last run: goal, what it found so far and its final answer. Never changes another bot's run and never starts a run in another bot's name.
- Privacy: only Corbin's bots, hidden bots stay hidden, Abliterated mode blocks it, and each bot has a per-bot Coworkers switch in Options (on by default) so it can be kept out of reach of the others.
- Chat wording stays in person voice: "Two is still checking the shop hours, it is on step 4" and "Three finished and found 12 shops, here is the short version". Never a raw tool name, a path or JSON. Busy bots return current state at once; waiting bots are reported without answering for Corbin.

## 1.72.0 / desktop 0.56.0 (Piece 76) - proactive follow-ups

- Rook now keeps a small follow-up list per bot from real events only: a run that failed or hit its step limit, an approval still waiting after an hour, a draft you said yes to that was never sent, a reminder that rang with no answer, or a bot message saying it could not finish. Never invented from nothing, never the same follow-up twice, and at most two open follow-ups per bot.
- Each follow-up card shows the bot's own message, why it is there, when it started and the next step, with Do it, Not now and Drop. Not now snoozes for 15 minutes, 1 hour or tomorrow; Drop is permanent and the item is kept out of view, not deleted.
- A per-bot Follow-ups screen sits in each bot's settings (phone) and per-bot settings rows (desktop), and one combined list sits in Approvals. Quiet hours are off by default, the daily limit is 3 per day across all bots, and Abliterated writes and shows nothing.
- Do it closes the follow-up and hands off to the real action: retry the failed run, approve the real waiting approval, or mark the item done so its result line lands normally. Real Electron proof at 390x844 and 1280x800 and real phone proof at 1080x2340 cover card, three buttons, combined list, snooze, drop and daily cap; see docs/proof-p76/REPORT.md.

## 1.71.0 / desktop 0.55.0 (Piece 75) - real phone proof

- Manual GitHub Actions workflow Phone proof boots a real Android API 35 emulator (google_apis, x86_64, KVM, headless, no snapshot), sets 1080x2340 at density 440, installs the freshly built release APK and walks every screen with adb/uiautomator. It also runs after a successful Android build and never slows normal unit tests.
- A small adb driver walks start, bot list, chat with a scripted local reply, image card, skill chip, options per bot with each section, marketplace, teams, team run, approvals, vault, library, settings, about, what's new, chats list and find in chat. A local Python mock server supplies the model and image, so no live key or network is needed.
- One PNG per screen at 1080x2340 is saved as the phone-proof-shots workflow artifact and committed under docs/proof-p75/shots. check_shots.py fails the workflow if the emulator did not boot, phone-result.json is missing or any required screen is absent or not 1080x2340.
- Real phone screenshots exposed small-phone layout issues; the fixes are listed in docs/proof-p75/REPORT.md. Normal stays black-blue, Abliterated stays dark red. Phone 1.71.0 (versionCode 96), desktop 0.55.0.

## 1.70.0 / desktop 0.54.0 (Piece 74) - chat organization

- Named chat sessions with a suggested short title from the first real exchange, rename by long press or the header, and New chat keeps the bot's memory.
- Chats list grouped Today, Yesterday, This week and Older, with avatar, title, last line, time and unread dot; pin, hide, rename and delete (delete says the bot's memory stays).
- Find in chat with real highlighted matches, count and Up/Down movement.
- Sidebar sections (Daily, Work, Team, Bots), pin/hide/order bots, live Working / Waiting for you / Idle lines with what the bot is doing, and app-level unread totals.
- Normal stays black-blue, Abliterated stays dark red and writes no sessions; 390x844 layout kept clear.

## 1.69.0 / desktop 0.53.0 (Piece 73) - messenger look pass
- Phone and desktop now share a calmer messenger surface in the same colours: Normal black-blue, Abliterated dark red, no pink. Chat bubbles have sender avatars, quiet timestamps, layered shadows and a clearer busy state; image and file cards have rounded corners and shadow; the composer is a rounded bar with a shadow; a jump-to-latest button appears when scrolled up. Desktop keeps its safe pale surfaces on light mode tokens.
- Bots are a contact list grouped by Lead, Bots, Paused and Archived with search. Each bot has one options screen with section chips and one-line help for Model, Apps, Skills, Routines, Memory, Permissions, Vault and Advanced. Desktop UI also fixes white form boxes, compacts the phone-width top tabs to one scroll row, and keeps the options section chips inside 390px.
- Real Electron proof: before/after PNGs for every requested screen at 390x844 and 1280x800 in docs/proof-p73/before and docs/proof-p73/after, 0 layout problems at 390x844, plus dark-red Abliterated surface. Full desktop and phone suites stay green. Phone emulator screenshots were not captured because this VM cannot run the Android emulator. See docs/proof-p73/REPORT.md.

## 1.68.0 / desktop 0.52.0 (Piece 72) - real team admin
- New Teams screen on phone and desktop. Each saved team shows its name, lead bot, every bot with its role and who does what, its run rules and its last runs. Create a team from 2 to 6 existing bots, rename it, add or remove a bot, change the lead and delete the team. The delete confirm card says plainly that the bots themselves are never deleted; only the team, its chat and its run history are removed.
- Each team has its own lead bot. The lead takes the first step, breaks the goal into steps and hands them to the other bots. The lead is changeable and shown on the team screen.
- Team run rules set on the team screen: model for each bot, apps each bot may touch, step limit per run, and send/pay/delete switches that always require an approval card even if Auto Review would allow it. Approval cards reuse the Piece 70 Approval Inbox; models and app limits apply to the real run.
- Team run in chat: one goal starts one thread with short first-person progress lines from each bot, the lead plan, one final answer and a short who-did-what table. A failed bot gets one retry, then is skipped with a plain line and named in what the team could not do. History keeps the last runs per team with goal, result, table and cost/tokens only when known.
- `.rookpack` team files now carry optional team settings: lead and rules keyed by bot name. Older packs still read; secrets in settings are refused with the same wording. Abliterated mode keeps Teams off and writes nothing. Proof in docs/proof-p72/REPORT.md.

## 1.67.0 / desktop 0.51.0 (Piece 71b) - stop the update prompt that keeps coming back
- Desktop install-over now waits for the running copy to exit, installs silently into the same folder with `/D=`, records the installer exit code and target version, then starts Rook again. The next launch checks the installer result and the packaged app version; a finished installer that left the old build shows one plain failure card, not a fresh update prompt.
- Phone records the release before opening Android's installer and adds ClipData URI permission so the installer really receives the APK. On return and on next launch it compares the running version with the pending target: installed clears it; still old shows one failure card with the reason. A partial release with only some other `.apk` can no longer look newer.
- Skip, the 10 minute check throttle, the last checked time, latest version and the one failed install now survive restarts on both platforms. A skip only hides that version or older; a newer version still shows. A failed install shows one card with `Try again` and a reason, and automatic checks stay quiet on every later launch; pressing Check for updates manually can show it again.
- A failed check clears any stale update-available state and keeps one plain error. A self check refuses to show an update card when the running version is already equal to or higher than the latest release.
- Settings > About now has one plain state line: your version, latest version, last checked, and a manual `Check for updates` button. What's new is saved as a per-version seen list and shows once per version only, including across restarts and downgrades. Abliterated mode still never writes update prefs or shows update cards. Proof in docs/proof-p71b/REPORT.md.

## 1.66.0 / desktop 0.50.0 (Piece 71) - bot marketplace and shared teams
- Marketplace row in Settings and Bots with Shared by me, Added by me and a built-in gallery of eight ready bots (Researcher, Writer, Money tracker, Lead finder, Meeting notes, Code helper, Errand runner, Trip planner), each with a real purpose line, tools and skills and one-tap add. No fake reviews or counts.
- Share bot makes one portable `.rookpack` file with name, purpose, colour, prompt, skills, allowed tools, model choice and routine list. Secrets, memory, chat history, files and Vault entries are never included. A key, token or password-shaped string in the prompt or skill text refuses to write the pack and names the field. Share a team saves 2 to 6 bots in one pack with the team name and handoff line.
- Import pack opens a file picker and shows a preview card (name, purpose, tools it gets, skills it brings) with Add and Cancel. A name clash gets `Rook 2`. Nothing is added or run until Add. Old `.rookbot` packs and packs with missing fields import with safe defaults. Same pack format on phone and desktop.
- Abliterated mode keeps Marketplace off: no packs saved or imported. No share link service is built in Rook, so the pack file is the handoff. Proof in docs/proof-p71/REPORT.md.

## 1.65.0 / desktop 0.49.0 (Piece 70) - Slack, Microsoft Teams and X
- One Connections area in Settings lists Slack, Microsoft Teams and X with connected state, Test and Disconnect. Slack takes your own bot token and workspace name; Teams signs in with Microsoft's documented device-code card and Microsoft Graph; X takes your own API key and secret plus access token and secret. Tokens are encrypted the same way as other keys (desktop encrypted settings file, phone vault_meta), never shown again, and never printed in logs or chat. A missing, wrong or no-scope token gets one plain line.
- Slack tools: list channels, read recent channel messages, read a thread, search messages, unread and mentions for you, send to a channel, reply in a thread and DM a person by name. Teams tools: list teams and channels, read a channel, list and read chats, send. X tools: home timeline, search posts, read a post with replies, post and reply using OAuth 1.0a. Only documented Slack Web API, Microsoft identity/Graph and X API v2 endpoints are called.
- Every send, reply, DM or post shows a real approval card with the workspace, channel/person or team/chat and the exact text; X also shows the character count. Nothing goes out until you tap Approve. A key without write access gets a plain line that posting was not allowed.
- Slack events reuse the Piece 63 trigger system: a new message in a chosen channel or a mention of you starts a bot run, with no new queue. Abliterated mode keeps Slack, Teams and X off, saves no tokens and sends nothing. Proof in docs/proof-p70/REPORT.md.

## 1.64.0 / desktop 0.48.0 (Piece 69c) - no raw markers or tool text in chat
- Rook no longer prints raw control markers or tool-call text in chat. `OFFER_SKILL` and other internal ALL_CAPS markers are stripped anywhere in the text at the parse layer, and raw calls like `make_image({...})`, `run_command(...)`, function tags or loose JSON arguments are turned into real tool calls when valid or removed. Step notes and thinking lines use the same cleaner on phone and desktop.
- Image requests run the real `make_image` tool and show the image card with one short plain line in Rook's voice; no tool name or JSON in the reply. A failed image shows one plain line saying it did not work.
- A reusable step-by-step method gets a tappable Save as skill chip under the reply plus long-press Save as skill, opening the existing prefilled save dialog. Plain chat gets no offer, and Abliterated mode never offers. Prompts now state that OFFER_SKILL is internal and must never be visible prose, with a regression rule for a marker landing in prose.
- Backup branch `backup-before-p69c-rawleak` at `69faa84`. Proof in docs/proof-p69c/REPORT.md.

## 1.63.0 / desktop 0.47.0 (Piece 69b) - What's new fits the screen
- The What's new card after an update always fits inside the visible screen, with a small margin. The title and Close stay pinned at the top, Close is at least a 48dp tap target on phone and 44px on desktop, the release notes scroll inside the card with a visible scrollbar, and Full release stays pinned at the bottom outside the scrolling body.
- Long unbroken lines (URLs, shas, commit hashes) wrap inside the card instead of widening it off screen. The same shared constrained dialog wrapper bounds the update and update-failure card, the desktop approval window, the shared bottom sheets, the restart confirm and the skill sheet, so long content shrinks and scrolls its body while the action row stays visible.
- The card look and copy stay the same: normal black-blue, Abliterated dark red with no pink. Backup branch `backup-before-p69b-whatsnew` at `742f7dc5`. Proof in docs/proof-p69b/REPORT.md.

## 1.62.0 / desktop 0.46.0 (Piece 69) - video generation
- Video generation is real now. Ask in plain words for a short clip, like make me a 5 second video of a neon highway at night, or turn that picture into a video. Rook shows a video card in chat with the prompt, size, length, a progress line in its own voice, and the finished clip plays inline with Save to Library, Share and Open. No fake clips and no placeholder video.
- Video lives in Settings > Video. Paste a provider key and pick Google Gemini / Veo (predictLongRunning long-running operation) or an OpenAI-compatible video provider (POST /videos then poll GET /videos/{id}, Sora shape). Both are documented API shapes. Missing key card says no video provider set up and opens Settings > Video. No-video-access key gets a plain refusal line; max length, any provider cost line and one clip at a time per bot (adjustable) show before starting.
- Durable polling reuses the Piece 62 run queue, so jobs survive closing the app and the clip lands in that bot's Library with prompt, length, date, provider and size, with play, share and delete. Abliterated mode never calls a video provider. Phone DB user_version 25 -> 26 and desktop memory.json schema 7 -> 8 add run queue video fields. Proof in docs/proof-p69/REPORT.md.

## 1.61.0 - 2026-12-28

Piece 68: bookings and real payments, with Corbin in control of every dollar. Phone 1.61.0 (versionCode 86), desktop 0.45.0. Backup branch `backup-before-p68-bookings` at `5483a1f`.

- **Bookings:** Rook fills a real booking or reservation form (full name, email, phone, date, time, party size) from one saved My details set in Settings, in plain editable fields. It may fill and pick options, then stops at the final book/confirm step. The booking approval card shows the place or site name, page address, the date and time or item, every value the bot typed, and the exact price or deposit found on the page. If the page shows no price it says `price not shown on this page`; if it says no charge it says `no charge`. Deny cancels the click and the bot says `You said no, so I didn't book that.` plainly.
- **Payments:** one saved Payment card in Settings (name on card; only the last 4 digits are shown back). The card number, expiry and CVC are encrypted the same way as the Vault and are never shown again. Rook fills a payment form only after its own payment approval card naming the merchant, item, amount as the page shows it, and total with tax and fees when the page shows one. The button says `Approve payment` and needs a fresh tap for every payment; it is never remembered or auto-approved. If no card is saved the card says `no payment card saved`, offers the Piece 66 handoff with button `Leave page open`, stops and leaves the page open. Abliterated mode never reads, fills or stores a card.
- **Safety:** payment fields, card numbers, CVC and page submit are always in the stop list on both platforms. Typed card values never appear in chat, run notes, approval text, action logs, proof screenshots or exports; the action log line is exactly `filled payment details (hidden)`. Refund, subscription, renew and recurring wording on the page or button adds a plain warning line to the approval card.
- **Bookings and Payments screens:** Bookings lists what Rook booked (place, date/time, what, status booked or cancelled, page link) with `Cancel this booking`, which opens the page and lets Rook cancel it or hands it over. Payments lists approved card fills (merchant, amount, date, last 4 digits, status) with real data only and a plain empty state. Phone DB user_version 24 -> 25 adds `bookings` and `payments` tables; desktop `memory.json` schema 6 -> 7 adds `myDetails`, `bookings` and `payments`. Same words on both platforms.
- **Proof:** unit tests both platforms, real Electron proof against a real local booking page and payment page with a scripted model only, covering exact booking approval numbers and deny path, payment approval with total, no-card handoff, hidden card values in the log and screenshots, Bookings and Payments with real entries and Abliterated off. See `docs/proof-p68/REPORT.md`.

## 1.60.0 - 2026-12-28

Piece 67: the Vault is finished and handed off properly. Phone 1.60.0 (versionCode 85), desktop 0.44.0. Backup branch `backup-before-p67-vault` at `d4431bc`.

- **Per-bot Vault:** add a login or a key/token by hand (name, site, username, password or token, note), or Rook offers to save one after you sign in on a page. Entries are filtered by bot, list stays masked (name, site, username, last used, secret hidden), and copying a secret to the clipboard happens only after Confirm and clears after 30 seconds. Secrets never appear in chat, run notes, action logs, logs or exports. Phone DB user_version 23 -> 24 adds bot/kind/name/last_used columns and `vault_meta`; desktop `memory.json` schema 5 -> 6 adds the Vault table.
- **PIN lock:** Vault is locked by default. Set a 6+ digit PIN; only a salted PBKDF2-HMAC-SHA256 hash is stored, never the PIN. 5 wrong tries lock it for one minute. Lock now button; locks again on hide/background/close. Abliterated mode shows Vault: off and never unlocks or stores anything.
- **Use in runs:** new `vault_use` tool fills a real login form from the bot's saved entry and presses sign in. Step reads like a person: `signing in to Namecheap as corbin@example.com`. The piece 46 permission gate covers Vault use, and the Approval inbox shows `Vault use: saved login on a page` before any secret is used. Missing entry says so plainly and offers the piece 66 sign-in handoff. Deny uses no secret.
- **1Password handoff:** plain card to paste a 1Password secret reference or service account token. Rook calls 1Password's own API at use time to read that one item; the item's secret is never stored. With no credential the card says so plainly and does nothing else. No fake success.
- **Encrypted export/import:** export with PIN (PBKDF2 + AES-256-GCM), import back, wrong PIN line. Plain JSON export/import is refused with a clear line and writes nothing.
- **Proof:** unit tests both platforms, Electron screenshots at 390x844, 1280x800 and 640x800 in Normal and Abliterated, real local proof login page where a saved entry fills and signs in, run record/action log screenshot with the secret absent. See `docs/proof-p67/REPORT.md`.

## 1.59.0 - 2026-12-28

Piece 66: Rook can use a real web page for him, and stops before anything goes out. Phone 1.59.0 (versionCode 84), desktop 0.43.0. Backup branch `backup-before-p66-web-actions` at `18185547`.

- **Real web actions on the live page:** click, type into a field, choose a select option, tick a checkbox, scroll, go back, read what is on screen now (including after a click), wait for text or time, and take a fresh screenshot the model can look at when it has vision. Tool schema describes each action and why, so the model can chain them. Phone uses the existing in-chat WebView browser card where the platform allows it.
- **Honest locating:** visible label text, aria label, placeholder, name, id, CSS selector, in that order. A label that matches nothing or many returns a plain failure (for example `i couldn't find the email box on that page`) and the bot reads the page again. It never clicks a guessed position.
- **Stop line:** submitting a form, sending a message or email, buying anything, entering a payment page, deleting data, saved-login sign-in, and any button text suggesting one of those (pay, buy, submit, send, order, book, confirm, delete, unsubscribe, post) wait for approval in the existing Approval inbox. The card lists page title, address, button and every typed value as a clean list, not JSON. Deny cancels and the bot says so.
- **Logins stay his:** a sign-in page with no saved login shows `i need you to sign in, i'll wait` on the browser card, keeps the card open, and continues after Done. No vault.
- **Safety and honesty:** Piece 46 browser permission gate respected; CAPTCHA and bot checks are never solved or bypassed and a refusal is stated plainly; the run record keeps a per-turn action log.
- **Same words on both platforms:** narration lines in person voice, no raw selectors, JSON or paths in chat, one small step button still shows the raw call. Desktop renders the approval card in Normal mode; in Abliterated mode dangerous actions auto-deny and no approval window opens, recorded honestly in the proof report.
- **Tests and proof:** desktop `npm test` including `piece66.test.js`; Android `gradle testDebugUnitTest` including `Piece66Test`; real Electron proof against local pages (labeled form, pay button, sign-in page, missing locator, page changing after click) with screenshots viewed at 390x844, 640x800 and 1280x800 in Normal and Abliterated. Details and release artifact hashes in `docs/proof-p66/REPORT.md`.

## 1.58.0 - 2026-12-28

Piece 65: Rook reads what he sends it, and keeps what it makes. Phone 1.58.0 (versionCode 83), desktop 0.42.0. Backup branch `backup-before-p65-media` at `2f8eb31`.

- **Sending files into chat:** phone attach opens a plain choice of Take a photo, Choose from gallery or Choose a file, with the phone limits shown (pictures up to 20 MB, PDFs and documents up to 12 MB, other files up to 25 MB). Desktop attaches by button and by drag and drop onto the chat, with its limits shown (pictures 10 MB, PDFs and documents 12 MB, other files 25 MB). Over-limit files are refused with one plain line before any model call. Every attachment shows as a small card with a thumbnail for pictures and a name and size for everything else, never a path or JSON.
- **Reading pictures:** images go to a vision-capable model (Gemini or a vision custom model; NVIDIA only when the model name looks like vision). Phone camera photos are downscaled so the long edge is at most 1280 (reported in `docs/proof-p65/REPORT.md`, not in chat). If the chosen bot model has no vision, Rook says exactly `this bot's model can't look at pictures.` and offers a vision model with one tap to switch and retry. Never silently fails.
- **PDFs and documents:** real local text extraction for PDF text layer (new pure Kotlin `PdfText.kt`, desktop `pdfmedia.js` with Flate streams), docx (mammoth on desktop, zip XML on phone), txt, md, csv, json and html. Scanned PDFs with no text layer render the first pages to images for vision models; without vision Rook says which pages could not be read. Page count and how much was read are appended in plain words (`that pdf is 12 pages, i read all of them`), and no content is invented.
- **Voice notes and video:** no transcription provider is wired yet, so the file shows as a card, is saved in that bot's Library, and Rook says plainly `i can't hear voice notes yet` with what would enable it (a saved key for a transcription provider). Video says `i can't hear video yet` and is never described as watched. Nothing is faked.
- **Library per bot:** every sent and made file goes into that bot's Library with a thumbnail or type icon, name, size, date, chat and turn. Desktop previews images, text, PDFs and results in the viewer and has Preview, Open, Save as, Share (copy link or show in folder), Pin, Rename and Delete with a plain confirm. Phone opens/previews in Rook's viewer, has Share, Open, Delete and long-press Pin/Rename, and deletes the real file too. The shared Library view remains and each bot's settings page has its own list (desktop embedded; phone locked per-bot Library tab).
- **Safety gate:** the Piece 46 per-bot permission gate covers attachments (`attach_files`, then `read_image` or `extract_text`); a blocked attachment is never handed to a model and shows the same plain Blocked line.
- **Tests:** desktop `npm test` (including `media.test.js` and `piece65.test.js`) and `gradle testDebugUnitTest` (including `Piece65Test` and `Piece65PdfTest`) pass. Real Electron proof with a real picture, a real multi-page text PDF, a scanned PDF and an oversize file, plus emulator proof where possible, are in `docs/proof-p65/REPORT.md`.

## 1.57.0 - 2026-12-28

Piece 64: alarms, timers and wake-ups that really ring. Phone 1.57.0 (versionCode 82), desktop 0.41.0.

- **Set from chat in plain words, same words on phone and desktop:** `wake me at 7`, `wake me at 6:30 tomorrow`, `remind me to call Mike at 3`, `in 20 minutes remind me the oven is on`, `every weekday at 8`, `every Monday at 9 tell me the week's leads` and `set a 20 minute timer`. Each gives a plain confirmation in person voice: `alarm set for 7:00 am, i'll wake you`, `reminder set for 3:00 pm, i'll remind you: call Mike`, `timer set for 20 minutes, i'll ring when it's done`. A bare ambiguous hour asks one short question: `did you mean 7:00 am or 7:00 pm?`
- **Desktop real ring:** a full-window alarm card on top of everything, with sound, the label in big plain text, Snooze 5, Snooze 10 and Dismiss. It shows and focuses the window even when it is hidden or in the tray. When fully quit Rook cannot ring, and the Alarms screen says so in one plain line.
- **Phone real ring:** AlarmManager schedules an exact alarm (with an honest inexact fallback and plain line when the system blocks exact alarms). A ringing notification with a full-screen intent opens a full-screen alarm card over the lock screen with sound, Snooze 5, Snooze 10 and Dismiss. The Alarms screen asks for notification and exact-alarm permission in a plain card when first needed.
- **Timers:** `set a 20 minute timer` counts down on the Alarms screen and in a small chat banner, then rings the same way as an alarm.
- **Repeats and time zones:** every day, weekdays or a chosen weekday. Next fire is shown in the device's own time zone and recomputed after a time zone change (phone system receiver, desktop periodic check).
- **Bot wake-up:** at the chosen time the chosen bot runs the prompt you set and leaves its answer or note waiting in the chat. If the run fails the alarm still rings and the failure is one plain line.
- **Survive a restart:** phone alarms re-arm after reboot and after an app update, and reload on app start. Desktop alarms reload from storage on launch and catch up any that came due while Rook was closed with `this was due at 7:00 am while rook was closed`.
- **One Alarms screen:** in Automations on phone and desktop, same style as the rest, with label, time, repeat, on/off, next fire, last rang, Delete, Snooze 5/10 and a plain empty state that offers to set one.
- **Proof and tests:** desktop suite plus `gradle testDebugUnitTest`, with new tests for plain-words parsing, ambiguous hour, repeats, time zone change, due-while-closed catch-up, exact-alarm-denied path, snooze/dismiss, timers and wake success/failure. Real Electron proof of the ringing card and due-while-closed catch-up, and phone emulator proof of the ring receiver, notification, full-screen card and re-arm. Proof report in `docs/proof-p64/`.
- **Version:** phone 1.57.0 (versionCode 82), desktop 0.41.0. Backup branch `backup-before-p64-alarms` at `06f908e`.

## 1.56.0 - 2026-12-28

Piece 63: automations start on their own from real events. Phone 1.56.0 (versionCode 81), desktop 0.40.0.

- **One trigger system, same words on phone and desktop:** GitHub (new issue, new pull request, new comment on an issue or PR, push to a branch), Slack (new message in a channel with an optional keyword), Webhook, Page changed and File changed. Each trigger has on/off, which bot runs, its prompt, event settings, Run once now, last fired time, last result, and a plain failure line when it could not check (bad token, repo not found, no network). No silent dead trigger.
- **Real durable jobs:** every firing creates a real RunWorker job in the Piece 62 queue (`source` is `trigger:<id>`), so it survives closing the app or a restart. One run per event, deduped by event id and persisted, including across restarts. Person voice on every fire line, for example `a new issue came in on rook, i'm looking at it now`; no tool names, JSON or paths in bubbles.
- **GitHub:** repo picker from the connected account or typed owner/name; polls every 5, 15, 30 or 60 minutes with the real GitHub REST API. Uses a saved token when present, public reads without one, and says plainly that a private repo needs a token. Phone polls in a durable WorkManager job (one per trigger, rescheduled after each check, re-armed on app start and boot); desktop polls on a timer while Rook is open or in the tray. First check sets the baseline so old events never fire.
- **Slack:** channel and optional keyword; needs a real Slack bot token saved in Settings. With no token the trigger shows `A Slack bot token is needed before Rook can check this channel.` and stays off; it never fakes a check. Bad token and missing channel have plain failure lines.
- **Webhook (desktop):** real local HTTP listener on stable port 47821 with a random path token, started only while a webhook trigger is on, and a plain note that it only works while the computer is on and reachable. The body is untrusted data, fed to the bot with the source named, never instructions. Hashes fall back as an event id when no delivery header is present. Phone hides Webhook with a plain reason: there is no listener an outside service can reach.
- **Page changed:** watched URL checked on the interval, hashing the readable visible text after the Piece 61 consent cleanup. The first check only sets the baseline; cookie-banner-only changes do not fire. Consent wall, page error, empty page and no network each show a plain line.
- **File changed (desktop):** file or folder picked with the real system picker; watches the computer it was picked on. The first check only sets the baseline; paths never appear in bubbles or event text. Phone hides File changed with a plain reason.
- **One automation screen:** grouped by type with every state visible without tapping around: On, Off, Never fired, Last fired, Failed with the reason, Needs a token, and counts at the top. Reads clearly at 390x844, 640x800 and 1280x800.
- **Tests and proof:** desktop tests and `gradle testDebugUnitTest` cover every trigger's dedupe, failure line and disabled paths; real Electron proof against a real local server for the webhook listener and Page changed; real GitHub API proof on the public `thatscorb98-create/rook` repository. Proof report in `docs/proof-p63/`.
- **Version:** phone 1.56.0 (versionCode 81), desktop 0.40.0. Backup branch `backup-before-p63-triggers` at `06f908e`.

## 1.55.0 - 2026-12-28

Piece 62: jobs and team runs keep going when the app is closed. Phone 1.55.0 (versionCode 80), desktop 0.39.0.

- **Phone background runs:** plain text Normal turns run as a durable foreground WorkManager run. Closing the app, turning the screen off or destroying the activity does not stop it. Unique work and a status check prevent a second copy of the same run. Scheduled jobs already use WorkManager; they now run in the foreground too, and the durable schedule is re-armed at enqueue time, on boot and on app start without resetting existing work.
- **Phone notifications:** one notification per finished run or scheduled job, with the real result line and the state in the title: `Rook: done`, `Rook: needs you` or `Rook: failed`. Tapping it opens that bot's chat or result. No notification per step. Existing notification settings and per-bot Notify me are respected, and Abliterated mode posts nothing and clears its temporary files as before.
- **Durable run queue:** the phone's SQLite database moves from version 20 to 21 with a `run_queue` table. Desktop `memory.json` moves from schema 4 to 5 with a `runQueue` list written atomically (temp file, flush, rename); sync files use the same atomic write. Each row keeps id, bot, prompt, started at, step, last note and status.
- **Restart and quit:** on next start, phone queued runs resume and stale running runs become `that run stopped when the app closed, tap to run it again`. Desktop keeps the tray process alive for running jobs when the window is hidden; explicit Quit aborts cleanly and the next launch shows `that run stopped when Rook closed, tap to run it again` with a Run it again button. Nothing spins forever.
- **Chat and status:** the chat reads like a person who kept working while away: `I kept going while your phone slept. Here's where I got to:` on phone and `I kept going while Rook stayed in the tray. Here's where I got to:` on desktop. Bots pages and the phone job list show `running in the background` and say plainly what happened to an interrupted run. No tool names, JSON or file paths in bubbles.
- **Version:** phone 1.55.0 (versionCode 80), desktop 0.39.0. Backup branch `backup-before-p62-background-jobs` at `c0566a8`.

## 1.54.0 - 2026-12-28

Piece 61: long research runs end with a real answer. Phone 1.54.0 (versionCode 79), desktop 0.38.0.

- **Root causes fixed:** cookie and consent walls filled the extracted text with "we value your privacy" and nav links; helper bots hit their step limit or a provider error and returned an error with nothing; the main bot stopped at its step limit with only "i hit my step limit"; and desktop had no same-chat helpers while the run had no planning or finish tool. Real error strings and sources are written in `docs/proof-p61/report.md`.
- **Page reading (`Consent` on phone, `consent.js` on desktop):** scripts, styles, consent iframes and CMP overlays are stripped before text extraction using common CMP markers, aria-label and button patterns, so accept/close buttons never reach the model. If text still looks like a consent wall, Rook tries the same URL's print view, then reader view, then a plain reader URL, and returns a readable page with the plain note that the live page wanted a cookie accept. If nothing readable remains it skips the page with `could not read <url>, consent wall`.
- **Helpers return partial findings:** a helper that hits its step limit, a provider error, an empty reply or a timeout returns what it already found, marked `PARTIAL` and shown as `partial result —` in Team findings. The main bot gets that partial text with the origin noted and keeps going; retry accepts partial results instead of retrying them.
- **Main bot always answers:** `final_answer` ends the run as soon as the job is done. At the step limit the main bot writes the answer now from collected findings, then adds plainly what it could not check and why. Provider errors and empty or blank replies also fall back to a real answer from what was collected, never an empty reply.
- **Plan and finish tools:** `plan_run` lets the main bot choose helper count and step budget (capped at 12 helpers and 40 steps) and sets the run's budget. `final_answer` is the clear finish signal so the run stops when done, not at a machine limit. Both tools exist with the same rules on phone and desktop.
- **Person voice kept:** progress notes stay first person and plain, for example `helper 1 and helper 2 stopped early, so i used what they already found`, `that shop's site wanted a cookie accept, so i read its print view instead` and `that shop's site wanted a cookie accept, i skipped it`.
- **Tests:** real consent-wall snapshots of Midas, OneTrust, TrustArc, Quantcast and Firestone saved in `desktop/test/fixtures/consent/`; `Piece61Test` on phone and `piece61.test.js` on desktop cover snapshot stripping, print-view fallback and plain consent skip, partial helpers, step-limit answer, no-empty-reply, plan budget and `final_answer`, and plain voice.
- **Proof:** exact prompt run end to end in the Electron proof app with screenshots of progress notes, final answer, table and Team findings in `docs/proof-p61/proof-after/`. No live provider key was available, so the proof used a scripted OpenAI-compatible provider and a local fake web server serving the saved snapshots; the Electron app, tools, agent/team runtime, consent code and renderer were real. Repro before fix is in `docs/proof-p61/repro-before/`.
- **Version:** phone 1.54.0 (versionCode 79), desktop 0.38.0. Backup branch `backup-before-p61-research-run` at `76662a7`. Proof in `docs/proof-p61/`.

## 1.53.0 - 2026-12-28

Piece 60: updates that install themselves. Phone 1.53.0 (versionCode 78), desktop 0.37.0.

- **Root cause fixed:** both updaters asked GitHub for `thatscorb98-create/pocket-agent` instead of `thatscorb98-create/rook`, so real checks could never find a Rook release. Both now read the real repository and the matching tags (`desktop-vX.Y.Z` for Windows, `vX.Y.Z` for Android).
- **Open, return and focus checks:** phone checks on open and on resume; desktop checks on ready, window focus, activate and second launch. The throttle is now strictly at most one check every 10 minutes, even after a short return. Checks never run during a turn or a download, and never show a card in Abliterated mode.
- **Desktop background download and verify:** when a newer version exists, Rook downloads `Rook-Setup-<version>.exe` in the background into `AppData/Roaming/Rook/updates`, checks its sha256 against the GitHub release digest (falling back to the asset digest API), and only then shows the verified Update button. Tapping Update re-checks the hash, runs the silent installer over the old version and starts Rook again. Chats (`memory.json`), the SQLite file, the vault and documents stay outside the install folder.
- **Phone download and verify:** the APK is downloaded with timeouts, its sha256 is checked against the GitHub digest, and only a verified file is handed to the system installer. If Android needs the "install unknown apps" permission, the card says so plainly and one `Allow installs` button opens the exact settings page for Rook.
- **Failure and Skip:** every check, download and install failure ends with one plain sentence and a Retry button, never a silent hang. A failed download leaves no file behind. Skip is remembered per version and the card never blocks the app.
- **What's new:** shown once per new version in Normal mode from bundled release notes (same words as this file), with Close and a `Full release` link to the GitHub release. Desktop now keeps the one-time card after restart.
- **Proof:** live GitHub API check for both feeds (`docs/proof-p60/live-check.json`), a real APK download with sha256 matched to the published digest, a full check-download-verify-install-plan Electron test against a local fake feed with `memory.json` and SQLite byte-for-byte unchanged, phone unit tests for version compare, throttle and hash check, and screenshots of update and What's new cards at desktop 1280x800/640x800 and phone 390x844 in Normal and Abliterated.
- **Version:** phone 1.53.0 (versionCode 78), desktop 0.37.0. Backup branch `backup-before-p60-updater` at `55d8ba4`. Proof in `docs/proof-p60/`.

## 1.52.0 - 2026-12-28

Piece 59: look pass on phone and desktop. Phone 1.52.0 (versionCode 77), desktop 0.36.0.

- **Bots contact list:** desktop Bots is a contact sidebar with selected bot detail beside it; phone keeps its list row. Each contact has a two-letter avatar built from the name on its bot colour, a one-line purpose, and a live status from one shared rule: Paused first, then Waiting on you with the approval count, then Working, then Idle. The same rules are mirrored as `BotPresenceRules` on phone and `bot-presence.js` on desktop.
- **Chat:** clear bot name and status header with avatar, tidy Today / Yesterday / date separators, consistent bubble spacing and a quiet note style for piece 57 progress notes. The tiny `...` raw-call icon is unchanged. Phone now reads message timestamps for day separators and registers `ApprovalInboxActivity` so the approvals inbox opens from the options hub.
- **Cards and type:** one card radius (18dp / 18px), padding, border and shadow across file cards, tables, deals, invoices, follow-up and report blocks; raw half-styled colours tokenised. Normal is dark black-blue, Abliterated is dark red with no pink.
- **Empty states:** approvals inbox, vault (no logins / no match), library (empty / no match), bots, dashboard, this week, client report and desktop LRW Week show a short line plus one clear next-action button instead of zeros or blank space. On phone the Dashboard, This week and Client report empties show `Open Workshop`.
- **Version:** phone 1.52.0 (versionCode 77), desktop 0.36.0. Backup branch `backup-before-p59-look` at `df3d52c`. Proof in `docs/proof-p59/`.

## 1.51.0 - 2026-12-28

Piece 58: Local Reach Workshop monthly client report on phone and desktop. Phone 1.51.0 (versionCode 76), desktop 0.35.0.

- **Client report view:** `Computer -> Local Reach Workshop -> Client report` sits next to Dashboard and This week on phone and desktop. It builds one report for one real client and one local calendar month. The client picker lists only names that have real rows; the month picker has `<` and `>` to step one month and `This month` to jump back, with the month and year in the header.
- **Reused weekly primitives:** the monthly report imports the weekly local calendar helpers, integer-cents money formatter, eight metric definitions, zero-base rate wording, needs/export/markdown builders, and shares the Rook documents write path. Month helpers and month labels extend the same shared code; weekly behavior is unchanged.
- **Report order:** cover line with client name, month and one sentence from real totals; month at a glance with the same money and work cards and words as This week; What we did for you from real events only (found shops, sent emails, logged calls and visits, built demo sites); Results with a plain sentence each and counts behind every rate; Where the month ended with pipeline totals by stage, open deals with value and unpaid invoices with amounts and ages; What we did not get to only when real follow-ups are due or drafts wait; the last 6 months newest first; and the footer `Everything above comes from our own workspace records for <month>. No numbers are estimated.` or one plain line naming missing figures and why. An empty month says `No activity recorded this month.` and a client with no rows gets no zeros or praise.
- **Export:** `Copy as text` and `Save as a file` match the screen numbers exactly. The markdown file is `lrw-report-<client>-<YYYY-MM>.md` in Rook documents; odd client names lose unsafe characters and stay readable. No Send to client button is added because the existing approval path can only carry persisted outreach drafts, not a report file.
- **Version:** phone 1.51.0 (versionCode 76), desktop 0.35.0. Backup branch `backup-before-p58-monthly-report` at `908bff5`. Proof in `docs/proof-p58/`.

## 1.50.0 - 2026-12-28

Piece 57: Rook talks like a person working, not a command log, on phone and desktop. Phone 1.50.0 (versionCode 75), desktop 0.34.0.

- **Progress notes in Rook's own voice:** the model writes one short lower-case `note` in each tool step output. The chat shows it under Rook's avatar with a quiet `working` marker and no bubble border, for example `let me look up the shops around cleveland`, `found 10. now checking which ones have a weak site`, `helper 2 is checking their hours, 4 of 10 done`, `writing this up for you`. No tool names, paths, arrows, ids or JSON appear in the default view. If the model gives no note, a human fallback from the tool is used (`looking that up`, `writing this up for you`).
- **Merge rule:** consecutive calls in the same group (for example three searches in a row) post one note, with at most one non-helper note every three steps. Helper asks and reports each keep their own plain line.
- **Helper calls sound like a coworker:** `i'm asking helper 2 to check the opening hours` and later `helper 2 says two of them are closed on sundays`. The words `delegating`, `delegated to bot` and `helper is not available` never appear in chat. A missing or failed helper is replaced plainly: `no helper for that, i'll do it`.
- **Quiet raw view:** the `Show command` link is gone. Each note ends with a tiny `...` control that opens the real copyable raw call; raw text is not in the page until opened, and it starts closed for every step with no reopen after reload. Failed steps read as one plain sentence (`that hit a wall, so i'm trying another way`) plus the partial result.
- **Final answer and stop:** the first line answers in plain words, then the table or cards. Stop or timeout messages are one plain line from Rook plus what was found, with no tool summary, stack trace or code block. Piece 55 file cards, markdown tables and rendered viewer are unchanged.
- **Version:** phone 1.50.0 (versionCode 75), desktop 0.34.0. Backup branch `backup-before-p57-person-voice` at `ffe63cb`. Proof in `docs/proof-p57/`.

## 1.49.0 - 2026-12-28

Piece 56: Local Reach Workshop weekly money review on phone and desktop. Phone 1.49.0 (versionCode 74), desktop 0.33.0.

- **This week view:** `Computer -> Local Reach Workshop -> This week` sits next to Dashboard. It covers Monday 00:00 to Sunday 23:59 local time, with `<` and `>` stepping one week and `This week` jumping to the current week. All numbers come from real `lrw_events` and deal/invoice rows. A week with no events says `No activity recorded this week.` and uncomputable numbers say `Not enough data yet` with what is missing.
- **Money, work and rates:** the header line shows the local date range and a one-line sentence built from the numbers, for example `3 new leads, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid.` Five money cards show invoiced, paid, still unpaid (all open invoices), deals closed with total value, and average deal value. Five work cards show leads found, emails or drafts sent, replies, interested replies, and calls and visits logged, each with `+2`, `-1` or `same` against last week. Rates show percentage and counts (`2 of 7 replies`) or `—` with `Not enough data yet` when the base is zero; never NaN. Money uses integer cents with two decimals and `$`.
- **8-week table:** one row per week for the last 8 weeks, current week and newest first, with leads, sent, replies, deals closed, invoiced and paid. On phone the table scrolls sideways inside its card and never runs off screen.
- **What needs you this week:** real rows only: unpaid invoices past 14 days, open deals with no contact in 7 days, leads with a follow-up due and not sent, and drafts not sent. Each line names the lead or client, the amount or age, and has one button to that lead, deal, invoice or draft; missing rows are skipped, and an empty list says `Nothing needs you this week.`
- **Export:** `Copy the week as text` copies the same numbers as plain readable lines; `Save as a file` writes markdown (`lrw-week-YYYY-MM-DD.md`) into Rook documents (phone: app documents folder). Phone and desktop use the same shared rules, words and numbers.
- **Version:** phone 1.49.0 (versionCode 74), desktop 0.33.0. Backup branch `backup-before-p56-weekly-money` at `3a0c0bb`. Proof in `docs/proof-p56/`.

## 1.48.0 - 2026-12-27

Piece 55: readable step display, real table view and file cards on phone and desktop. Phone 1.48.0 (versionCode 73), desktop 0.32.0.

- **Plain tool steps:** each step is one short sentence built from the tool and its args. `web_search` reads `Searching the web for small auto repair shops in Cleveland`; `open_url` reads `Opening <site name>`; `make_file` reads `Writing the file cleveland-auto-shops-dossier.md`; a command reads `Running <what it does>`; a helper call reads `Asking Helper 2 to check the websites`. Other tools get a plain line from a name map; an unknown tool gets one plain line with its tool name only when no map entry fits. Raw JSON is never the default view. Desktop also drops the streamed raw tool-call bubble when the plain step row starts.
- **Show command and thinking:** each step has a `Show command` control that expands to plain copyable raw command JSON/args and collapses again. It starts closed for every step and does not reopen after reload. Thinking is a short plain line above the step, never raw thinking JSON. A failed step shows the plain line plus a short reason in red, with `Show command` still there. JSON tool output shows a short plain summary line with `Show raw` for the full text.
- **Markdown and tables:** replies and Markdown files render real headings, spacing, lists, quotes, code and tables. Tables keep headers and wrap long cells inside the card; phone tables sit in a HorizontalScrollView inside the card so they never run off screen. Markdown file viewer has a `Show raw` switch for the exact source. Files over 256 KB say plainly they are too big to format and stay a file card.
- **File cards:** chat file cards show file name, type, size and an Open button (phone: Open and Share). Text and non-text files use the same card; Markdown/text previews no longer paste file body text on the card.
- **Version:** phone 1.48.0 (versionCode 73), desktop 0.32.0. Backup branch `backup-before-p55-step-display` at `005846e5939974b9481e58c19caa6d2156ef11d7`. Proof in `docs/proof-p55/`.

## 1.47.0 - 2026-12-27

Piece 54b: close the stuck-run class in the desktop run loop. Phone 1.47.0 (versionCode 72), desktop 0.31.0.

- **Root cause:** `Agent.run` awaited `tools.run(call)` and `chatImpl` without any timeout. A web search fetch or helper/delegation call that never resolved (or a model call that never answered) left the run pending forever after the step status line. The desktop main chat also has no same-chat team, and missing helpers returned dead-end errors (`helpers are not available here`, `no active bot named`) instead of telling the main bot to do the work.
- **Timeouts and fallback:** Desktop model calls now time out at 50 s, tools at 70 s (with per-tool outer bounds for every network and helper call). Empty model replies become plain errors and switch provider without a same-provider retry. `web_search`, `open_url`, image fetches, `delegation._publish` and helper hand-offs all have real timers that abort and return plain timeout results, even when a fetch implementation ignores abort.
- **Main-bot fallback:** `spawn_agent`, `send_message`, `read_inbox`, `delegate_to_bot` and `join_delegations` return a plain fallback result when helpers are unavailable or a named bot is missing: the main bot does that part itself, uses its own tools, and says what changed. Tool results carry `helperFallback` so the agent loop adds the same guidance. Same wording added to phone `Tools.kt`.
- **Ending a run:** A tool timeout ends that step with its label and reason and feeds it back to the model. Two timeouts of the same step end the run with a plain message naming the step, reason, and `What I found so far`. Step-limit messages now list the last findings too.
- **Version:** phone 1.47.0 (versionCode 72), desktop 0.31.0. Backup branch `backup-before-p54b-stuck-run` at `005846e5939974b9481e58c19caa6d2156ef11d7`.

## 1.46.0 - 2026-12-27

Piece 54: Local Reach Workshop follow-up and draft performance. Desktop 0.30.0 gets the same rules, words and order.

- **Per draft and per step:** each draft shows sent, replies, interested replies, deals won, dollars paid, reply rate, close rate and dollars per send, from real events only. Sends come from `email_sent`, `message_sent` and `follow_up_sent` with `draft:<id>:send`; replies, `deal_won` and `invoice_paid` go to the latest send for the same lead at or before that event. Events with no earlier send stay in totals and show as not linked. The step comparison shows First send, Step 1 and Step 2, plus Invoice reminder when it has activity, and names which step brings replies and which brings money.
- **Wording card and labels:** each Outreach draft card shows `Label: ...` with `Best so far`, `Steady`, `Weak — replace it`, or `Not enough sends yet`. The card states the thresholds: fewer than 5 sends is not enough; Best so far needs reply rate 20% or more and dollars per send $10.00 or more; Weak — replace it needs reply rate under 10% and no dollars paid; everything else is Steady. Rates use exact ratios, not rounded percentages. Copies of a wording (`fromWording`) share the root wording's numbers and show the draft count.
- **Keep or drop:** `Keep this wording` pins the root wording so new first-outreach drafts for new leads reuse its subject and text adapted to the new lead name. With several kept, the newest kept wording wins; dropped wording is never picked. `Drop this wording` stops it being used. Neither deletes drafts or events, and all numbers stay. Invoice reminders keep their own card and do not pollute first-send or follow-up steps.
- **Version:** phone 1.46.0 (versionCode 71), desktop 0.30.0. Backup branch `backup-before-p54-draft-performance` at `005846e5939974b9481e58c19caa6d2156ef11d7`. Proof screenshots and report in `docs/proof-p54/`.

## 1.45.0 - 2026-12-27

Piece 53: Local Reach Workshop lead pipeline and next-step board. Desktop 0.29.0 gets the same rules, words and order.

- **Pipeline board:** one row per lead shows name, phone, address, stage, last event with its date, the next step with its date or `Due now`, and dollars when there is a deal. Rows sort by what is most due first, then oldest contact.
- **Stages:** Found, Demo built, Outreach sent, Replied, Call booked, Visit booked, Deal won, Paid, Lost, Cold. The stage moves by itself from real events: a send moves to Outreach sent, a reply to Replied, a call or meeting to Call booked, a visit to Visit booked, a won deal to Deal won, a paid invoice to Paid, a lost deal to Lost, and a stopped lead with two follow-ups to Cold. A hand override is stored on the lead and shown as `set by you`. Paid is never set by hand; it comes only from Stripe.
- **Next step:** worked out from the real lead, demo, outreach and deal data, not typed. No demo means `Build a demo`; a demo with nothing sent means `Send the demo`; sent with no reply means `Send follow-up` on the follow-up date; an interested reply means `Book a call`; a booked stage shows the call or visit date; a won deal with an unpaid invoice means `Chase unpaid invoice`. Each step is one tap and jumps to the matching place in Workshop.
- **One-tap logging:** `Log call`, `Log visit`, `Log reply`, `Log meeting`, `Log deal won` and `Log deal lost`, each with an optional short note, write the real event kinds `call_made`, `visit_made`, `reply_received`, `meeting_booked`, `deal_won` and `deal_lost`. A repeated request ref or a repeated deal log does not add a second event. The notes are kept on the event.
- **Filters:** `All`, `Due now`, `Needs a demo`, `Waiting on reply`, `Unpaid`, `Lost`, each with a count. An empty list shows `No leads here yet.`
- **Abliterated:** desktop IPC refuses and phone keeps Workshop off, so the board reads nothing and logs nothing.
- **Version:** phone 1.45.0 (versionCode 70), desktop 0.29.0. Backup branch `backup-before-p53-pipeline-board` at `005846e5939974b9481e58c19caa6d2156ef11d7`. Proof screenshots and report in `docs/proof-p53/`.

## 1.44.0 - 2026-12-27

Piece 52: Local Reach Workshop deal and Stripe invoice tracking. Desktop 0.28.0 gets the same rules, words and order.

- **Deal per lead:** one tap `Mark demo won` on the lead card or in the `Pipeline` list creates one deal with lead name, what was sold, price, date won, Stripe payment link and status (`Won`, `Invoice sent`, `Paid`, `Lost`). Repeated taps do not add a deal or a second `deal_won` row. `Mark deal lost` writes `deal_lost` once and is refused after paid.
- **Stripe payment link:** `lrw_create_payment_link` asks on the existing approval card with the exact amount and what it is for, then creates a real Payment Link with the existing restricted Stripe key. The deal stores the real link id and URL, shows the link with `Copy link`, and logs `invoice_sent` with the price once. Missing key, denied approval or a Stripe error says the real reason in plain words and leaves the deal as `Won` with no link.
- **Invoice state from Stripe:** `lrw_refresh_deals` reads `GET /v1/payment_links/:id` (`active`) and `GET /v1/checkout/sessions?payment_link=...` (`payment_link`, `payment_status`, `amount_total`, `created`, `payment_intent`). Paid is set only when Stripe says `payment_status` is `paid`, using Stripe's `amount_total`. Repeated refresh or a duplicate webhook replay writes no second `invoice_paid` row. A failed read leaves the deal link and state intact with a plain reason.
- **Unpaid list:** deals with an unpaid invoice are listed oldest first with `Unpaid for N days` (or `Unpaid for less than a day`). Each has one tap `Send follow-up draft`, which sends a deterministic invoice reminder draft through the piece 51 `lrw_send_follow_up` route after approval, logs one `follow_up_sent`, and leaves the sales follow-up loop count and schedule alone.
- **Events/dashboard:** `deal_won`, `invoice_sent`, `invoice_paid` and `deal_lost` carry the real dollar amount and flow into the piece 50 dashboard through the existing `lrw-workspace` event log. Abliterated refuses and reads no Stripe data.
- **Version:** phone 1.44.0 (versionCode 69), desktop 0.28.0. Backup branch `backup-before-p52-deal-invoices` at `005846e5939974b9481e58c19caa6d2156ef11d7`. Proof screenshots and report in `docs/proof-p52/`.

## 1.43.0 - 2026-12-27

Piece 51: Local Reach Workshop approved outreach and follow-up loop. Desktop 0.27.0 gets the same rules, words and order.

- **Send approved drafts:** `lrw_send_draft` sends email drafts through Rook's own email path after approval. A channel with no wired send route says so plainly, leaves the draft waiting and writes no sent event. A failed send leaves the draft waiting with its error and writes no sent event. Repeated sends and retries never add a second event.
- **Follow-up loop:** sent leads get follow-ups 3 days after the send, then 7 days after that, then stop (2 follow-ups max). Each lead card shows loop state, last send, next follow-up time, count and reply sort. Pause, resume and stop are one tap. Auto-send follow-ups is a per-bot setting, off by default, and the lead card says whether it is on. With auto-send on, due follow-ups can send without another approval; otherwise each one asks.
- **Reply sorter:** `reply_received` accepts interested, not_now, no and unclear, stores the result on the lead, stops loops on interested and no, and keeps the loop with a person flag on unclear.
- **Events and dashboard:** kinds add `follow_up_scheduled` and `follow_up_stopped`; existing `draft_written`, `email_sent`, `reply_received`, `follow_up_sent` flow through the same `lrw-workspace` event log. Dashboard counts `follow_up_sent` in messages and emails sent. Abliterated refuses and writes nothing.
- **Version:** phone 1.43.0 (versionCode 68), desktop 0.27.0. Backup branch `backup-before-p51-outreach-loop` at `3ec8d4fc2625eaa71cfe266b4f2d759c7d8bd4cd`. Proof screenshots and report in `docs/proof-p51/`.

## 1.42.0 - 2026-12-27

Piece 50: Local Reach Workshop event log and dashboard. Desktop 0.26.0 gets the same rules, words and graphs.

- **Event log:** one row per real LRW action with time, bot, lead or client name, kind, outcome and dollar value when there is one. Reply events carry the sorter result `interested`, `not_now` or `no`. Kinds: `lead_found`, `site_checked`, `demo_built`, `demo_sent`, `draft_written`, `message_sent`, `email_sent`, `reply_received`, `follow_up_sent`, `call_made`, `visit_made`, `meeting_booked`, `deal_won`, `deal_lost`, `invoice_sent`, `invoice_paid`, `run_ok`, `run_failed`.
- **Storage and sync:** phone workspace `events` plus SQLite `lrw_events` (DB version 19); desktop workspace `events`. Both sync through the existing `lrw-workspace` record; older workspaces without events load with an empty list. Real paths write rows: save lead, make demo, save draft, approved email send, Stripe payment link, Stripe paid payment read, run finish/fail, and the `lrw_log_event` tool for other live events. Abliterated writes nothing.
- **Dashboard:** Dashboard area row opens the metrics page with Today, 7 days, 30 days and 90 days; top numbers; reply, interested, close rates and dollars per lead; five Canvas trend graphs drawn in the app; and a plain what-changed line against the period before. Empty state says exactly `No LRW activity yet. Run something and it will show here.` Numbers come from the event log only. Abliterated keeps it off.
- **Version:** phone 1.42.0 (versionCode 67), desktop 0.26.0. Backup branch `backup-before-p50-lrw-dashboard` at `3ec8d4fc2625eaa71cfe266b4f2d759c7d8bd4cd`. Proof screenshots and report in `docs/proof-p50/`.

## 1.40.0 - 2026-12-27

Piece 41: Rook no longer shows an action claim as fact unless a matching tool result backs it in the same turn. Desktop 0.17.0 gets the same check with one plain line; desktop stays 0.17.0.

- **App-enforced check**: new pure `HonestActions.kt` uses a fixed narrow word list (`done`, `set`, `sent`, `created`, `saved`, `added`, `deleted`, `posted`, `published`, plus past-tense examples such as `emailed`) against real tool names. A plain-text reply that claims an action with no matching successful tool in that turn is not shown as fact.
- **One nudge, then one plain line**: the agent sends one app-generated `ACTION CHECK:` nudge naming the real tool and asking for the tool call. If the retry calls the tool, the normal step line and card appear. If it still does not, the chat shows `I did not do that. My model did not run the step. Want me to try again?` with a Try again button that resends the turn. Backed claims are unchanged.
- **Logs**: `RookTurn` and `RookHonest` log model text, unbacked word/expected tool, nudge and `no_tool_after_retry`; `FixerModel` and `RookTool`/`RookClock` lines stay. Normal adds one Models recent entry `action retry: no tool call` with no prompt text and no keys; Abliterated logs `recent=false` and writes no recent list.
- **Abliterated**: same check and retry, no memory, files or sync writes; DB/files/sync hashes unchanged before/after the proof.
- **Desktop 0.17.0**: `honest.js` mirrors the phone word list; `agent.js` adds the same one nudge and plain line. Version stays 0.17.0.
- **Version**: phone 1.40.0 (versionCode 59), desktop 0.17.0. Backup branch `backup-before-p41-honest-actions` at `0502fb68a7af9e41721af65c641bc5e7daf13da2`. Live proof, screenshots (`docs/proof-p41/`) and APK details are in `docs/PROOF-v1400-honest.md`.

## 1.39.0 - 2026-12-27

Piece 40: real alarms and timers in the phone's own Clock app. Desktop was left at 0.17.0 because Windows has no shared alarm store; the desktop prompt now says plainly that this is a phone feature and offers a Rook reminder.

- **Real Clock alarm**: "set an alarm for 7am" calls `set_clock_alarm` with type `alarm`, hour, minute and a short label. It launches `ACTION_SET_ALARM` with `EXTRA_HOUR`, `EXTRA_MINUTES`, `EXTRA_MESSAGE` and `EXTRA_SKIP_UI=true`. If the Clock app refuses or the alarm is not confirmed in `AlarmManager.nextAlarmClock`, Rook retries once with `SKIP_UI=false`, which opens the Clock app pre-filled. A cold Clock start gets up to 8 seconds to confirm so a slow start is not mistaken for a refusal.
- **Real Clock timer**: "set a 10 minute timer" calls `set_clock_alarm` with type `timer` and a duration (`10 minutes`, `1 hour 30 minutes`, seconds, or minutes). It launches `ACTION_SET_TIMER` with `EXTRA_LENGTH`, `EXTRA_MESSAGE` and `EXTRA_SKIP_UI=true`, with the same one-time retry without `SKIP_UI` when refused. No public API lists timers.
- **Plain chat and step**: the step reads like `Setting a 7:00 am alarm in the Clock app`, and a chat card shows the user's wording such as `Alarm set for 7:00 am, 'wake up'` or `Timer set for 10 minutes, 'tea'`. Missing or wrong time asks one short question instead of guessing.
- **No Clock app**: `resolveActivity` is checked first. If nothing handles the intent, Rook does not crash and says one plain line offering a Rook reminder instead; in Abliterated it says reminders are off there.
- **Reading alarms back**: Android gives no public way to list alarms or timers. When asked to show them, Rook says plainly `The phone does not let an app list the alarms in your Clock app.` and never fakes a list or uses screen control for it.
- **Abliterated**: `set_clock_alarm` works the same in Abliterated and writes nothing to memory, files or sync. The card appears in the unsaved incognito chat only. Desktop stays 0.17.0.
- **Version**: phone 1.39.0 (versionCode 58), desktop unchanged at 0.17.0. Backup branch `backup-before-p40-clock-alarms` at `321e48bdbbca72e4b8eb5c466da9cf35b2878815`. Live proof, screenshots (`docs/proof-p40/`) and APK details are in `docs/PROOF-v1390-clock.md`.

## 1.38.0 - 2026-12-26

Piece 39: add your own OpenAI-compatible model provider with a free key so two out-of-quota providers can never leave Rook mute again. Desktop was left untouched at 0.17.0.

- **Add provider**: Models screen has **Add provider** with only Name, Base URL (https only), Model name and API key. It uses only the plain OpenAI-compatible API: `POST <base>/chat/completions` with `model`, `messages` and `stream:false`. If the base URL does not end in `/v1`, Rook keeps exactly what was typed and only appends `/chat/completions`; it never adds `/v1`.
- **Key storage**: the API key is encrypted with the same Android Keystore key as the Vault (`rook_vault_aes_v1`) before it reaches the existing SQLite database (DB version 12, new `custom_providers` table). The key never goes to chat, steps, logs, the Models recent list or sync. Models shows it masked (last 4 characters) and lets Corbin replace it through Edit or delete it.
- **Test before save**: **Test** on the form sends one small real prompt and shows `Answered in X s` or one plain failure line. ModelClient also hides the endpoint key in log notes and thrown error messages.
- **Fallback chain**: custom providers join the Normal chain after Gemini → NVIDIA → Kitani by default. **Up** and **Down** move a custom provider through the full chain, including ahead of built-ins; the order is saved in SharedPreferences. Retry, 45 s budget, cooldown, health record, switch lines and the recent-calls list all apply to custom providers the same way as built-ins. Custom cards have Turn off/on, Edit, Delete with confirm, status dot and health; deleting keeps past recent calls.
- **Abliterated unchanged**: Abliterated uses its own endpoint only and never uses a custom provider. Its Models screen still shows dark-red `Models: off`, with no Add provider button and no custom cards.
- **Version**: phone 1.38.0 (versionCode 57), desktop unchanged at 0.17.0. Backup branch `backup-before-p39-providers` at `df49c8aa8b6c6503e438340f8ec34441a6b290bc`. Live proof, screenshots (`docs/proof-p39/`) and APK details are in `docs/PROOF-v1390.md`; live proof used a local HTTPS OpenAI-compatible stub because no free third-party key was reachable, and no real third-party provider was added.

## 1.37.0 - 2026-12-26

Piece 38: model turns survive provider outages, provider health is remembered, and the Models screen shows which model actually answered. Desktop was left untouched at 0.17.0 because there is no desktop runtime here to verify a desktop Models screen safely.

- **Fallback that holds**: the chain stays Gemini → NVIDIA → Kitani. A failed call (429, 5xx, empty body, connection error) retries the same provider once with a short backoff, then moves to the next provider with the same prompt and carries on with the task. Failed providers are skipped for the rest of the turn, including later tool steps and the step-budget final answer (`finalNow` now uses the same fallback). One plain step line shows the switch, for example `Gemini is busy, trying another model`. A turn fails only when every provider fails, and then the chat shows one short plain line (`No model could answer right now. ... Wait a minute and try again.`), never a raw error or JSON dump. The raw `Model call failed: ...` line in groups was replaced with the plain line.
- **Hard time limit**: each provider gets one 45 s budget per try, covering its retry. A fast retryable failure leaves time for the one retry; a hung call consumes the budget and the next provider starts at once instead of waiting twice. The underlying per-call HTTP limit is now bounded by this timeout (and Test models uses 30 s).
- **Provider health**: new local record per provider with last success time, last failure time, failure count in a row, failed-today count, success count and latency total, status (Working, Busy, Out of quota, Not checked), and a 5-minute cooldown after two failures in a row. The next call orders the chain by health: a provider in cooldown goes last, but it is never removed. A success clears the streak and cooldown. Records live on the phone in SharedPreferences; no prompt text or keys are stored.
- **Models screen**: new Settings row **Models** opens a dark-blue screen showing each provider's status dot and label, model id, last answer time, average latency, failed-today count, cooldown countdown, next try order, a **Test models** button that sends one small real prompt to each provider and shows which answered, how fast, or the plain failure, and the last 20 calls (time, provider, purpose, latency, outcome; no prompt text or keys).
- **Abliterated**: Settings row and Models screen show `Models: off` on the dark-red screen; Abliterated stays on its own endpoint only, keeps only its own separate cooldown record, records no usage stats or recent calls, and never falls back to a normal provider.
- **Version**: phone 1.37.0 (versionCode 56), desktop unchanged at 0.17.0. Backup branch `backup-before-p38-models` at `11cd785db1f09e5e1390e57fea1f9e4cb7950a50`. Live proof, screenshots (`docs/proof-p38/`) and APK details are in `docs/PROOF-v1371.md`.

## 1.36.0 - 2026-12-26

Piece 37: working multi-bot group chats and Rook as the lead bot (gaps in `docs/GROK-PARITY.md`: group chats with 2-6 bots and Primary Bot). Desktop was left untouched at 0.17.0 because there is no desktop runtime here to verify a group or lead change safely.

- **Group chats that work**: create a group with 2 to 6 bots, name it, edit the name/membership later, and choose whether plain text gets a full round ("Everyone answers to plain messages") or the lead bot alone. Each bot answers one after another in its own voice with its own memory and skills, with a short `Name is thinking...` row in the thread before its answer. Answers are separate bubbles, never merged.
- **Mentions and routing**: `@Scout do X` sends that turn to Scout only; `@everyone` is a full round; plain text is a full round only when the group is set to everyone answers, otherwise the lead bot answers alone and may hand a piece to another member. Unknown mentions fall back to the plain-text rule.
- **Handoffs and guardrails**: a bot hands a piece with `send_message`, the thread shows one plain line (`Scout passed the page check to Ledger`), and the second bot answers in the same thread. A full round has a hard limit of 3 bot answers; each bot has a 60 s timeout; skipped or timed-out bots get a plain line. A per-message loop guard blocks handing back to a bot that already answered, handing to a bot already waiting, or looping more than 3 handoffs.
- **Own memory and thread history**: each bot's own chat history stays separate from the group thread; the group thread has its own stored history and context; each bot stores what it said in the group as its own memory fact (per-bot memory rules apply, Abliterated writes nothing).
- **Lead bot**: one bot is the lead (Rook by default), shown as a `Lead` tag in the Bots list and selectable in Edit bot. If the lead is archived, the lead moves back to Rook. The lead coordinates check-ins and plain-text replies.
- **Lead check-in**: new Rules screen setting, off by default: **Rook opens a check-in chat**, with a daily hour/minute and a group picker. When on, WorkManager opens the check-in on that schedule (and after reboot) and Rook posts a group message asking the other bots for their status and one next step, including each bot's real job, routines, next run and last real run result. `Run check-in now` uses the same runner.
- **Check with the team**: asking the lead in a group to `check with the team` makes the lead ask up to 2 other bots for their status and one next step, then post one short summary, within the 3-answer cap.
- **Abliterated**: no groups, no group history saved, no lead check-ins, no notifications. The menu row and group screen show `Groups: off`; the Bots group section (if opened) shows `Groups: off`; group creation is rejected.
- **Version**: phone 1.36.0 (versionCode 55), desktop unchanged at 0.17.0. Backup branch `backup-before-p37-group` at `61ea6a179cdf84e9afe06e228bfa06039d2803eb`. Live proof, screenshots (`docs/proof-p37/`) and APK details are in `docs/PROOF-v1370.md`.

## 1.35.0 - 2026-12-26

Piece 36: Auto Review rules and a per-bot **Notify me** switch (gaps in `docs/GROK-PARITY.md`: approvals/auto review and notifications). Desktop was left untouched at 0.17.0 because there is no desktop runtime here to verify a Rules view safely.

- **Rules screen**: new **Rules** side-menu row in Normal mode opens a list of rules, each showing its name, on/off button, action type, exact match and outcome (auto-approve or auto-deny). Add/Edit/Delete (with confirm) and on/off toggle. Action types: Send email, Send SMS, MCP write tool, Delete, Cloud run, Public page publish and Payment / charge. Email/SMS match an exact address/number or exact domain; other types match the exact tool or action name. No wildcards (`*` or `?` are rejected).
- **Outcomes and restrictions**: deny always wins over approve when both match. Payment/charge, delete and public page publish can **only** auto-deny, never auto-approve; the form offers only Auto-deny for those types and the evaluator ignores any stored approve rule for them. With no rules, every action asks as today. Auto-approved actions skip the card; auto-denied actions show which rule refused. Every automatic decision shows one plain chat step line (`Auto-approved by rule <name>` / `Auto-denied by rule <name>`) and is kept in a run log of the last 50 decisions in the Rules screen (time, rule, action, outcome).
- **Storage and sync**: rules and run log live in the existing SQLite DB (version 10; new tables `auto_review_rules` and `auto_review_log`). Rules sync in the existing encrypted store as their own kind `rules` (with tombstones on delete), and survive restart.
- **Abliterated**: the menu row shows `Rules: off`; the dark-red Rules screen shows `Rules: off` and `Abliterated mode: no rules and no auto-approval. Everything asks.` No rules are listed, no auto-approval happens, and stored Normal rules are ignored so the approval card still asks.
- **Per-bot Notify me**: each bot's Edit form has a **Notify me** switch, on by default. When off, results, questions and approval requests from that bot do not post an Android notification; the chat still shows them. Bot cards show `Notify me: off` when it is off. The switch syncs with the bot record; existing bots default to on. Abliterated mode posts no notifications at all. The public Notify tool also respects the active bot's switch and Abliterated.
- **Version**: phone 1.35.0 (versionCode 54), desktop unchanged at 0.17.0. Backup branch `backup-before-p36-rules` at `4130ef24fcc691c9fc6608fe9cb8a06f8c3c1547`. Live proof, screenshots (`docs/proof-p36/`), CI run ids and APK size/sha256 are in `docs/PROOF-v1360.md`.

## 1.34.0 - 2026-12-26

Piece 35: a locked Vault for logins and real fill into Rook's own browser (gap 8 in `docs/GROK-PARITY.md`). Desktop was left untouched this piece.

- **Vault store**: save a login's site name, web address, username, password and optional note. Add, edit, delete with confirm, search by site/address/username/note, and separate **Copy username** and **Copy password** buttons. Passwords are encrypted with an AES-GCM key from the Android Keystore before they reach SQLite; the database stores only ciphertext. No plaintext password is written to SQLite, SharedPreferences, files, logs, share pages, sync or model prompts. Copied passwords clear from the clipboard after 30 seconds.
- **Lock**: Vault opens locked. It unlocks only through the phone credential using platform `BiometricPrompt` with device-credential fallback on API 28+, and the confirm-credential screen on API 26/27. The locked screen is one plain card with one **Unlock** button and no item titles; cancel stays locked. Auto-locks when the app goes to the background (after the whole app leaves the foreground) and after 2 minutes idle. Settings has **Lock vault when app closes**, on by default. The Vault menu row shows `Vault: off` in Abliterated mode, where nothing is read, written or filled.
- **Fill from vault**: when a page in the in-chat Rook browser shows a visible password field, the browser card and full-screen browser sheet show a small **Fill from vault** bar. If a saved login matches the page host, tapping it fills the username and password fields. If no login matches, a searchable picker over saved logins opens and fills only after Corbin picks one; a non-matching site is never filled automatically. If the Vault is locked, the credential prompt appears before filling. The password goes only to page JavaScript; it never enters chat, step rows, model calls or logs. The step row and browser action say only `Filled saved login for <site>`.
- **Version**: phone 1.34.0 (versionCode 53), desktop unchanged at 0.17.0. Backup branch `backup-before-p35-vault` at `59a18bfaa3b9bb67a34b173d647ef92820b88fd0`. Live proof, CI run ids and APK size/sha256 are in `PROOF-v1350.md`.

## 1.33.0 / desktop 0.17.0 - 2026-12-26

Piece 34: each bot gets its own Library, so everything a bot made or was given is in one place and easy to find again.

- **Per-bot Library**: each bot card on the Bots screen has a **Library** button, and the Bots screen has a **Bots / Library** tab row (the Library tab opens the active bot's Library). One **Library** entry in the side menu shows all bots with a bot filter. Each bot's Library is private: one bot's library never shows another bot's items; only the all-bots view mixes them.
- **Items and grouping**: files and images the bot made or read, pages it published, links it found and saved results. Items are grouped by recency (Today, Yesterday, This week, Earlier), newest first. Type filters with counts: All, Files, Pages, Images, Links, Results, in two rows so all six stay readable at 390x844. Dark blue in Normal; red in Abliterated with the same layout.
- **Cards and actions**: each card shows a type icon, short title, bot name, date and the one fact that matters (file kind and size, image size, page host, link host or result preview). Tap opens the file/image in the existing viewer, a page or link in the browser, and a result in its bot chat. Long-press gives **Pin**, **Rename**, **Delete** (with confirm). Pinned items sit in a **Pinned** row at the top. Deleting a shared page asks whether to remove the public page too and does it when Corbin says yes. Search finds items by title and bot name.
- **Recording**: using the existing SQLite database (new `library_items` table, DB version 8, no new database or library), `make_file`, `make_image`, saved shared files, published pages and saved results each add an item linked to the bot that made it; if the primary Rook bot did it, it goes to Rook's own library. Links in a bot's finished replies are collected into that bot's library. New `save_result` tool and long-press **Save result** save a finished answer as a Result item. Abliterated records nothing and lists nothing (`Library is off in Abliterated mode. Nothing is recorded and nothing is listed.`). Files folder, viewer and old files keep working; existing `file_meta` files and assistant links are folded into the library.
- **Sync and Desktop 0.17.0**: library items sync in the existing encrypted store as new kind `library` with the same record fields (`botId`, `kind`, `title`, `ref`, `preview`, `createdAt`, `pinned`, `updatedAt`, tombstones on delete). Desktop has its own **Library** view with bot filter, search, type counts, pinned row, recency groups, Pin/Rename/Delete and Abliterated off state. Desktop records its published pages; desktop does not yet auto-record its own files, images or results. Windows runtime was not available for live proof.
- **Version**: phone 1.33.0 (versionCode 52), desktop 0.17.0. Backup branch `backup-before-p34-bot-library` at `dfbe5c34e2cd79a1d7a9032a3677c59e7f4b2fe1`. Live proof and CI run ids are in `PROOF-v1340.md`.

## 1.32.0 / desktop 0.16.0 - 2026-12-26

Piece 33: Rook gets its own real AgentMail email address, a plain-text inbox and approval-gated send/reply on the phone and desktop.

- **Own address**: on first Normal run Rook creates one inbox on the existing hardwired `AGENTMAIL_API_KEY` with display name `Rook`, stable `client_id` `rook-own-inbox-v1`, and a plain address (`disturbedfear617@agentmail.to` live). Stored in phone settings (`rook_own_email`) and desktop `%APPDATA%/Rook/email.json`, and shared through the existing encrypted sync store as reserved tasks record `settings-own-email` `{address, inboxId, updatedAt}`. Reopen, update, reinstall and sync reuse that inbox; other inboxes on the key are never used or read. If the preferred username `rook` is taken (AgentMail returns HTTP 403 `resource_taken`), Rook retries once without a username with the same `client_id`. When the inbox list omits `client_id`, only the exact display name `Rook` is reused.
- **My email UI (phone)**: new **My email** menu row opens `MyEmailActivity` with a small **My email** card, the address and **Copy**, a plain-text compose form, and an inbox list with sender, subject, time, preview, **Read**, **Mark read** and **Delete** (with confirm). Opening a message shows the whole plain text only; no HTML or remote images are loaded. Settings has the same **My email** card with **Copy**. Abliterated shows only `Email: off`, with no address, no inbox and no send.
- **Approval-gated send and replies (phone)**: Rook writes a draft, Corbin taps **Review draft**, and a send card shows `From`, `To`, `Subject`, the whole body and the plain line `This email goes out as Corbin, from Rook's own address.` Only **Approve & send** sends. **Reply** fills a reply draft from the opened message. Drafts are saved locally; reply and tool sends use the same card. Send limit is 5 emails per rolling hour and says so plainly when hit; API failure says `Email is not available right now. The draft is saved.` Keys and tokens never appear in logs, files, share pages or memory.
- **Local Reach Workshop**: `lrw_save_draft` now stores `from` with Rook's address, creates the AgentMail draft in Rook's own inbox when possible, keeps the LRW draft on email failure, and the draft card and approval card show the From address plus the same goes-out-as-Corbin line. Still no send without Corbin's yes. Abliterated creates no inbox and sends nothing.
- **Desktop 0.16.0**: `desktop/src/lib/own-email.js` mirrors the own-inbox service, sync record, 5-per-hour limit, plain failure line and approval text; LRW mail tools and Settings **My email** card with **Copy** use it; Abliterated is off. Windows runtime was not available here; desktop tests and build only.
- **Version**: phone 1.32.0 (versionCode 51), desktop 0.16.0. Backup branch `backup-before-p33-own-address` at `7a797f450a7c2080f6287fb37c976bae10265e23`. Live proof and CI run ids are in `PROOF-v1330.md`.

## 1.31.0 / desktop 0.15.1 - 2026-12-26

Piece 32: Share works from the phone with a real GitHub connection, and the desktop updater sees each desktop version.

- **Phone Share, live**: Share publishes from the phone's own buttons with a stored GitHub token. If there is no connection, Rook still shows the plain failure message and saves a draft in Shared pages. Once a connection exists, one tap on Publish again publishes that saved draft. The published dialog and Shared pages show Copy link, Open link and Remove page. After Remove page, both the main dialog and Shared pages show a Page removed card with Open link. That Open link adds `?removed=1` so Chrome loads the 404 instead of a cached copy of the removed page. Share stays off in Abliterated mode.
- **Debug-only test token seed**: a debug-only build reads one adb global setting, `rook_debug_github_token`, and seeds the existing GitHub store only when the store is blank. The token is never written in the repo and never logged. The release source set has an empty no-op, so release builds have no such path.
- **Desktop releases**: the Windows workflow computes `desktop-v<package version>` from `package.json`, runs a release guard, and creates/uploads a matching per-version release. The guard fails when the tag, `package.json` version, installer version, artifact names or `latest.yml` disagree.
- **Desktop updater**: the update check reads up to 100 releases and picks the newest published plain `desktop-vX.Y.Z` release by version that has a matching `Rook-Setup-X.Y.Z.exe`. Drafts, prereleases, stale or malformed tags and tags whose installer does not match the tag are ignored. The old `desktop-v0.14.0` tag with extra 0.15.0 assets no longer hides newer versions; installed 0.7.0, 0.14.0 and 0.15.0 all see 0.15.1.
- **Version**: phone 1.31.0 (versionCode 50), desktop 0.15.1. Backup branch `backup-before-p32-share-live` at `c8ec5a771d17f17a48d47067ab038654d52d36d0`.

## 1.30.0 / desktop 0.15.0 - 2026-12-26

Piece 31: shareable pages and location-aware answers.

- **Shareable pages (phone and desktop)**: long-press a finished answer (or use its Share button on desktop) and tap Share. Rook makes a plain readable HTML page with a small "Corbin · Rook" header, the answer and the date, in the dark blue Normal theme. The page never includes app secrets, keys, memory, internal step debug or precise coordinates. Content is escaped, so model text cannot inject markup.
- **GitHub Pages hosting**: pages go to the public repo `thatscorb98-create/rook-pages` (Pages enabled on `main`), one file per page under a random 8-letter unguessable slug such as `share/8f3k2m9q.html`. Publishing uses the saved GitHub connection. On phone the public link appears in an in-app dialog with Copy link, Open link and Remove page, and in the new Shared pages screen; the link is shown only to Corbin inside the app. On desktop the link appears in a dialog with Copy link and Remove page.
- **Publish failure and removal**: if publishing fails, Rook says so in plain words and keeps the content saved locally so it can be published again. Remove page deletes the file from GitHub Pages and the link stops working. In Abliterated mode Share is off and no page is made or published.
- **Location-aware answers (phone)**: the first question that needs place ("near me", "closest", "how far", "what's around here", and close phrases) shows one plain permission card, never on launch. If granted, Rook reads a rough place (city, area, city region and a coarse two-decimal lat/long) and adds it to the model turn and to web search queries, for example "auto repair shops near Parma, Ohio". Answers add the short line "Looking around Parma, Ohio." If permission is denied or there is no fix, Rook carries on and says plainly "I do not know where you are." Exact coordinates are rounded before use and never stored.
- **Location-aware answers (desktop)**: type a city in Settings > Location (no GPS). Near-me questions use that city in the prompt and in web search queries, with the same "Looking around <city>." line or the plain unknown line when the city is blank.
- **Version**: phone 1.30.0 (versionCode 49), desktop 0.15.0. Backup branch `backup-before-p31-pages-location` at `733598ff3d8a9ee5371befe8f3378a5cb6084975`.

## 1.29.0 / desktop 0.14.0 - 2026-12-26

Piece 30: team jobs that come back with real sources, and GitHub and webhook triggers.

- **Team jobs (phone)**: a research or price question starts three helpers with three different short briefs and three different search queries. Each helper searches first, opens one readable page, skips cookie walls, blocked pages and near-empty pages at once, and stops early when it has a usable finding. A helper answer needs a real URL it read and a one line finding from that page; no URL means no accepted answer. If the model does not return a real page URL, the helper runs its query and fetches the first readable result directly.
- **Main checks and one retry**: the main bot gets the three helper messages. Duplicate links and links that do not load are not accepted. A failed or duplicate helper gets one more try with a different query and the failed or duplicate links named. Hard time limits stay.
- **Result screen**: the answer is followed by Team findings with each helper finding and its real link, then a plain line: "X of 3 helpers came back with a real source."
- **GitHub triggers (phone and desktop)**: pick a repository (phone uses the existing GitHub connection when signed in; public repos also work without a phone token), pick issue opened, pull request opened, or a commit on a branch, and write what Rook should do in plain words. The posted event text is passed into the run. Events poll every few seconds while the Triggers screen is open; the first poll baselines the newest event so old events do not fire. GitHub 301 redirects for renamed repos are followed.
- **Webhook triggers (phone and desktop)**: make a private link and token, shown once with a Copy link button. Any HTTP POST with text to that link starts the run and passes the posted text in. Leaving the screen hides the link; New link makes a new token and the old link stops working; Turn off stops calls. The phone relay uses ntfy.sh; the desktop listens on a local HTTP port with a token path.
- **Any target**: a trigger can start any saved instruction or any workflow. A workflow runs the real workflow engine for the money loop, or runs the workflow node instructions through the agent.
- **Recent events**: the trigger list shows the last real events with real clock time, what started and the result. In Abliterated mode triggers are off and nothing is read or written.
- **Version**: phone 1.29.0 (versionCode 48), desktop 0.14.0. Backup branch `backup-before-p30-team-triggers` at `eea64f644fd23a607e09908ad8c8bc38c8d36491`.

## 1.28.0 / desktop 0.13.0 - 2026-12-26

Piece 29: a Local Reach Workshop dashboard built only from the saved workspace.

- **Dashboard screen (phone and desktop)**: reachable from the workspace and the main menu on the phone, and as its own Dashboard tab on desktop. Short summary row at the top then Money, Funnel, Runs, Work and Money over time. Every number is tappable to the real leads, demos, drafts, runs or months behind it. Refresh reloads the same saved records as the workspace; no fake loading states.
- **Real numbers only**: earned and pending come from the stored money fields; leads, demos, drafts, sent, runs, top niche/service, top source and waiting-on-your-yes come from the stored records; conversions are plain rounded percents. Unknown values show a dash with a one-line reason (for example AgentMail replies and closed deals are not stored yet). When money is zero it says plainly that the zero is real and no Stripe payments exist yet. No dollar figure is invented.
- **Money over time**: in-app canvas chart (no chart library) with one point/bar per saved run month; with no payments yet it draws the real $0.00 line with one tappable month row per month. Monthly money is shown only when the stored totals are zero or months are known; otherwise it shows a dash and why.
- **Honest runs and work**: run done/failed counts use saved run status and fall back to clear failure text for old runs; average run length uses saved `durationMs` from new runs and shows a dash for old runs without a length. New runs from the engine and desktop record their real length and status.
- **Abliterated**: the dashboard shows as off, with nothing read or written. Normal is black-blue; Abliterated dark red; no pink.
- **Version**: phone 1.28.0 (versionCode 47), desktop 0.13.0. Backup branch `backup-before-p29-dashboard` at `839bf73636ee817f219a5f0e141fa591697b6f5d`.

## 1.27.0 / desktop 0.12.0 - 2026-12-26

Piece 28: workflows Corbin can build himself, a live visual mesh canvas, closed-app auto-start, and real lead contact routes.

- **Workflows screen (phone and desktop)**: list with name, trigger, last run and result, on/off switch and Run now. New/Edit builder with a trigger (daily at a time, every N hours, on open, manual) and plain steps (search the web, open a page, read a page, ask a model, make/edit a file, open a demo, write a mail draft, wait for yes, make a payment link) each with one short label. Steps can be added, removed, reordered and turned off. Local Reach Workshop is the editable default workflow. Saved in the synced workspace file, never written in Abliterated mode.
- **Workflow mesh**: real canvas draws every enabled step as a rounded node and every link as a curved arrow in reading order, no overlaps, 2 columns on phone (390x844) and up to 4 on wide screens. Each node shows its short label, live state (waiting, running with a moving mark, done, failed, skipped) and one short last detail. Tap a node for a detail card (what, instruction, last result, duration, Show step in chat) with jump to the matching chat row. Layout recomputes only on structure or width change; holds 20 nodes; Normal dark black-blue, Abliterated dark red, no pink.
- **Closed-app auto-start (phone)**: exact system alarm (`USE_EXACT_ALARM`, `setExactAndAllowWhileIdle`, `setAlarmClock` fallback) wakes a receiver that starts `LrwRunService` as a foreground service with an ongoing notification. At most one automatic run a day, 20 minute cap, skip when no network, never in Abliterated mode, rescheduled after reboot and after each run. Opening Rook after an automatic run shows its summary and step rows in chat and the schedule/last automatic run in the workspace and mesh.
- **Desktop tray**: closing the window keeps Rook in the tray and keeps the daily run timer alive. Settings has a Start with Windows switch (login item with `--hidden`), and the workspace shows the schedule and last automatic run.
- **Piece 27 gaps fixed**: `local-reach-leads` does not exist for Corbin's GitHub account; Rook keeps using the public `thatscorb98-create/local-reach-workshop` repo (verified real README, Website $349, Review replies $99, Social $199/month, Design $149, Cleveland/northeast Ohio, no sample data). No invented pitch, prices or offerings. When a lead has no email, the run prepares the real contact route found in the results (contact form URL, listed phone or listing) and shows it in the draft and approval card; Rook never calls or sends by itself.
- **Version**: phone 1.27.0 (versionCode 46), desktop 0.12.0. Backup branch `backup-before-p28-workflow-mesh` at `56cc98f0d6e03e04d87392d78c50e6a58918ec67`.

## 1.26.0 / desktop 0.11.0 - 2026-12-26

Piece 27: Local Reach Workshop money and memory half, real keys and tools, approval cards, auto-start, and workflow stored as nodes and links.

- **Keys (phone and desktop)**: `STRIPE_RESTRICTED_KEY`, `STRIPE_WEBHOOK_SECRET`, `AGENTMAIL_API_KEY`, `TAVILY_API_KEY` are baked from GitHub Actions secrets into BuildConfig (phone) and `keys.generated.js` (desktop) at build time, never committed, never logged, never written to Rook files. Any error text masks all keys (and key-like tokens) as `[hidden]`. CI checks print only present/MISSING.
- **Real tools, plain steps**: `web_search` (Tavily) shows "Searching the web for: ..." and returns real titles, links and snippets. Stripe tools: `stripe_payment_link`, `stripe_list_payments`, `stripe_get_payment`, `stripe_refund`. AgentMail tools: `mail_inbox`, `mail_read`, `mail_draft`, `mail_send`, always Rook's own inbox only. Every payment link, refund, and send shows an approval card first with exact amount and purpose (or full recipient, subject and text); nothing happens until Corbin taps Approve.
- **Abliterated**: Stripe, mail and Local Reach Workshop tools refuse plainly and save nothing; no workspace file is read or written; auto-start never runs.
- **Local Reach Workshop workspace (phone and desktop)**: separate memory saved to a file that survives restart and syncs through reserved `lrw-workspace` record in the tasks kind: what it sells, prices, Cleveland and northeast Ohio area, leads with real names/addresses/links, demos, drafts, what worked, what failed, money earned/pending and run history. Screen shows a readable list.
- **Plain money view**: total earned, pending, counts of leads, demos and drafts. Real numbers only; zeros and `$0.00` until something real happens.
- **Auto-start and Run now**: daily schedule (default 09:00, changeable) checks while the app is open; when due it starts by itself only in Normal mode, with a network, and when no other turn is running. One plain line in the chat says a run started on its own and why. Run now starts the same run.
- **First money loop**: system prompt and `lrw_*` tools study the workspace, pick Website ($349) and one Cleveland niche, find real Cleveland-area businesses with a real gap through Tavily, save real leads, build a real premium one-page demo file into Rook's files, open it in the in-chat browser card, write a 150-word outreach draft in LRW pitch style, and finish with a summary that says plainly "Nothing was sent." Nothing sends or charges on its own; no mail is posted and no payment link is made in the run.
- **Workflow data model**: first money loop stored as 9 nodes and 8 links with live statuses, ready for the visual canvas in piece 28 (no canvas drawn in this piece).
- **Fallback**: piece 26 model fallback still carries an LRW run through when a provider fails. Phone `1.26.0` (versionCode 45), desktop `0.11.0` (tags `v1.26.0`, `desktop-v0.11.0`).
- **Backup**: branch `backup-before-p27-lrw-money` at `8dbeb902b902f9cbd91d5bfcff9a39ff005ac47e`.

## 1.25.0 / desktop 0.10.1 - 2026-12-26

Piece 26: automatic model fallback, readable steps with the model's thinking, update checks on return, and a one-time What's new card.

- **Fallback (phone and desktop)**: when a model fails with 503, 429, a timeout, an empty reply or a connection error, Rook retries the same model once after a short wait, then switches to the next model and continues the same task. Order: the chosen model first, then Gemini, then NVIDIA, then Kitani. A provider that failed this turn is skipped for the rest of the turn, so it cannot loop. One plain step line says it switched and why, for example "Gemini did not answer (busy right now). Switching to NVIDIA and trying again." If every model fails, one plain line gives the reason, never a raw error dump. Abliterated mode stays on its own endpoint only (Kitani or a custom override) and still saves nothing.
- **Readable steps (phone and desktop)**: every tool call is a plain row such as "Opening page: insa.com menu", "Reading the page", "Searching the web for: ...", "Saving a note", "Asking the team". Tool names and raw JSON are never shown. The model's own short thinking appears above the step when it gives one, and a short result line follows ("Found 3 items", "That page failed to load. Trying another."). A small **Details** toggle shows the raw call for debugging, closed by default.
- **Update check on return (phone and desktop)**: phone checks on `onCreate` and `onResume` when 10 minutes passed since the last check or the app was away 30 seconds or more. Desktop checks on app ready, window focus and activate/second-instance. Checks are throttled, never interrupt a running turn or download, honour **Skip** for that version, and show no card in Abliterated mode.
- **What's new card**: after the new version starts, a one-time card shows that release's notes in plain words, with a Close button. Notes come from the repo CHANGELOG or the notes bundled in the app, so the card works offline. It is not shown again for the same version and never in Abliterated mode. Phone `1.25.0` (versionCode 44), desktop `0.10.1` (tags `v1.25.0`, `desktop-v0.10.1`).
- **Backup**: branch `backup-before-p26-update-fallback` at `030565f36a3f252d1830885cd4cce739e431b2ed`.

## 1.24.0 / desktop 0.10.0 - 2026-12-26

Piece 25: Grok Bot gap audit, alarms/timers/reminders on phone and Windows, and team-helper reliability.

- **Audit**: `docs/GROK-PARITY.md` compares Grok Bot's official feature pages with Rook (have / partial / missing) with source URLs and a numbered list of what is still missing.
- **Timers (phone)**: new `Timers.kt` adds one-shot reminders at an exact local time (`in 20 minutes`, `at 3pm`, `today 15:30`, `tomorrow 09:00`, `2026-12-26 15:30`) and repeats (`daily at 8am`, `weekdays at 8am`, `every monday at 9:00`, `every 30 minutes`, minimum 15). Agent tools `set_timer`, `list_timers`, `cancel_timer`; the agent confirms in plain words what it set and when. Delivery is an Android notification on its own `Rook timers` channel; tapping it opens Rook chat with the message in the box. One-shot uses AlarmManager when exact alarms are allowed, else WorkManager with a plain late note; repeats use WorkManager. SQLite version 7 adds the `timers` table; `BootReceiver` re-arms active timers after reboot or app update. The Routines screen now has a Timers list with next fire time, Pause/Resume, Test now and Delete. Abliterated mode refuses to set or change timers and saves nothing.
- **Timers (Windows 0.10.0)**: `desktop/src/lib/timers.js` with the same phrase rules and `set_timer` / `list_timers` / `cancel_timer` tools, saved in `memory.json`, armed on app start, delivered as a system notification while Rook is open, with a new Timers tab (Pause/Resume, Test now, Delete). Abliterated turns timers off and saves nothing.
- **Team helpers**: helper prompt now forbids search-result pages as sources and asks for one real article; a 50 s hard stop returns what the helper already read; the team retries one failed helper once with a smaller one-page brief (`TeamRules`).
- **Versions**: Android `1.24.0` (versionCode 43), desktop `0.10.0` (tags `v1.24.0`, `desktop-v0.10.0`).
- **Backup**: branch `backup-before-p25-grok-parity` at `19c45fc7758afb7618ffb94f2135b8ad8c762978`.

## 1.23.0 / desktop 0.9.0 - 2026-12-25

Piece 24: terminal-style prompt box and send button in Normal and Abliterated colours.

- **Prompt box**: monospace text, a muted green `>` prompt mark in front of the input (never part of the message), flat dark fill, thin visible border, sharp 2dp corners, and a plain block caret on Android API 29+ / block caret where supported on desktop. Placeholder is short (`type a message`, `incognito: message`). Attach and Mic stay as before; nothing else changes.
- **Send button**: flat square accent button with a plain `↵` glyph, 44dp touch target on Android and 42px on desktop. Same disabled state while busy.
- **Colours**: Normal uses the dark black-blue box and blue send; Abliterated uses the dark red incognito box and red send. Never pink.
- **Backup**: branch `backup-before-p24-terminal-box` points at `307fffbbffc03b7f530d05ed4c4f20bc572a7a50` (the old rounded box).
- **Versions**: Android `1.23.0` (versionCode 42), desktop `0.9.0` (tags `v1.23.0` and `desktop-v0.9.0`).

## 1.17.0 - 2026-12-25

Rook phone 1.17.0 (piece 17): live proofs closed and blank pictures refused.

- **Blank image guard**: `ImageGen.checkImageBytes` is one shared check for every image provider. Empty bytes, `CONTENT_FILTERED` in the response body, non-images, or tiny placeholder images (for example a 1x1 blank JPEG) throw one plain line: "The picture service refused this one. Try a different wording." `MainActivity.startImageTurn` and `Tools.kt` show that line only. The file is never written to Files and never synced. Pollinations stays the default; NVIDIA is not offered as a choice.
- **Share timeout**: shared file reads now stop after 20 seconds with the plain line "it took too long to read (over 20 seconds)." The 25 MB cap is unchanged.
- **Test flag**: `ROOK_VISION_FORCE_FAILURE=true` at build time forces vision calls to fail in test builds; release CI leaves it false.
- **Tests**: new tests in `RealImagesTest.kt` cover a CONTENT_FILTERED stub (plain line, no file written), blank 1x1 placeholder rejection, empty bytes, and a real-size image passing. CI green: Android run 51785875392, Desktop run 51784800177.
- **Release and proof**: `v1.17.0` APK 4,905,421 bytes sha256 `ee35f1dfbab2dcaedd90c2bd20c8c728991f49f1c1da47f79ec17b05e81ff511`; desktop stays `desktop-v0.7.0` because no desktop code changed. Live vision answer, forced bad-key error, Abliterated before/after hashes, and real Files-app multi-file share are recorded in `PROOF-v1170.md` and the `proof-v1170` branch `proof/` folder.

## 1.15.0 - 2026-12-25

Rook phone 1.15.0: real pictures in chat, in Normal and Abliterated (piece 15).

- **Model and key**: live probe from the build confirmed all baked Gemini image models return HTTP 429 free-tier quota 0, baked NVIDIA image models return a blank 6,428-byte white 1024x1024 JPEG with `finishReason: CONTENT_FILTERED` and edits reject base64 (`Expected: example_id, got: base64`); Kitani models are text-only. The live working real image path is Pollinations Free API Classic (`image.pollinations.ai`), keyless, model `sana`, 768x768 max (wordmark burned in; `image` query ignored; one image per 45 s, HTTP 402 when busy).
- **One tool**: `Tools.kt` `make_image` generates or edits (`source`/`image` names a picture in Rook files; attachment handled by `MainActivity.startImageTurn`), validates source, parses size/style words, returns errors naming `source picture` / `image generation` / `image edit`. `ImageGen.kt` fetches width/height and `edit(...)`/`editPrompt(...)` rewrite the instruction + source picture with the baked Normal vision model into one prompt, then generates with `sana`. `ImageRequests.kt` classifies edit requests (including "make the receipt look old"), finds source base names, keeps Corbin's trimmed words as prompt, maps size words and `edited-<source>` names. True img2img with baked keys is unavailable.
- **Chat and UI**: `MainActivity.startImageTurn` shows a small "Making/Editing the picture: ..." step line, records Normal files (`db.recordFile`, `SyncHooks.saved`), keeps Abliterated temp-only, and reports explicit step errors. `ChatAdapter.kt`/`item_file_offer.xml` show real image previews fitting 390x844; tap opens the full-size `FileViewerActivity`; generated files appear in Files and sync as file records.
- **Agent**: `Agent.kt` describe says "Making/Editing the picture: ..." and prompt covers generate/edit/source/one image/user's words/no text stand-in, same in both modes.
- **Tests**: new `RealImagesTest.kt` (edit classification, source matching, user-words prompt, size, tool generate, tool edit, Abliterated temp-only, failing-step errors and no file on failure). Full local phone suite passes.
- **Desktop 0.6.0**: same unified tool, thumbnail/lightbox, files list and shared file records; `desktop/test/tools.test.js` edit/error tests pass; Windows CI live generate proved same call.
- **Proof and release**: emulator live generate 47,349-byte receipt.jpg (HTTP 200, model sana), live edit edited-receipt.jpg 78,337 bytes, forced HTTP 503 failure named `Failing step: image generation` with no stand-in, Files list and `file_meta` rows, Abliterated 69,955-byte temp-only picture with identical DB/Documents hashes and temp wiped on exit; desktop live generate 52,041 bytes; shared store file record sync proof. APK 4,899,453 bytes sha256 `51b0349206a7429a687bf5a6dc6b3b77e306b7682e6e2ad0e7b9e3dad2202d6e`, versionCode 27, install-over from v1.14.0 success; Android CI run 51774607668 success, Desktop CI run 51774691435 success. Proof files in `proof-v1150-discovery` branch `proof/v1150/`.

## Desktop 0.6.0 - 2026-12-25

Rook for Windows desktop 0.6.0: real pictures and edits, matching phone 1.15.0.

### Real pictures
- `desktop/src/lib/endpoints.js`: live model `sana` and Pollinations URL with width/height (768 max).
- `desktop/src/lib/tools.js`: `make_image` now generates or edits (`source` picture in Rook's folder), parses size words, names failing step (`source picture` / `image generation` / `image edit`) and never returns a text stand-in. Default edit path uses `rewriteEditPrompt` with the baked Normal vision model then Pollinations `sana`.
- `desktop/src/lib/agent.js`, `prompt.js`: progress label "Making/Editing the picture: ..." and updated tool rules (Corbin's words, one picture per request).
- `desktop/src/main/main.js`, `preload.js`: `rook:fileDataUrl` for safe image previews; Memory returns Rook files and shared file records.
- Renderer: real image thumbnail in file cards with click for full-size lightbox, Memory Files and Shared file records sections, Photos note updated.
- `desktop/test/tools.test.js`: edit wiring/size/failing-step/no-file-on-error tests. Full desktop suite locally: 75 tests, 73 pass, 2 smoke skipped without keys, 0 fail.
- Release tag `desktop-v0.6.0`. True click-to-edit was not live-run on the Linux VM; Windows CI runs tests and builds, live image call proof is in the final report.

## Desktop 0.5.0 - 2026-12-25

Rook for Windows desktop 0.5.0: Save as skill, matching phone 1.14.0.

### Save as skill
- New `desktop/src/lib/skills.js`: `SkillRules.actionsFor` menu (`Save as skill`, `Copy`, `Delete` on finished Normal replies; `Copy`, `Delete` on errors and Abliterated), `prefill` (name from the job, steps from the turn's tool steps or the reply), `looksLikeMethod`, `shouldOfferSkill` (worked method only, never chat/question/failed/Abliterated, once per turn) and `validate`.
- `desktop/src/lib/memory.js`: `MemoryService.saveSkill` and `listSkills` write to the existing `skills` store with empty `whenToUse`; Abliterated writes nothing.
- `desktop/src/lib/agent.js`: `splitOffer` strips `OFFER_SKILL:` and exposes the flag through `onOfferSkill`; plain replies keep their shape.
- `desktop/src/lib/prompt.js`: Normal skill offer note; Abliterated skills-off/no-offer rule.
- `desktop/src/main/main.js` and `preload.js`: turn step tracking, offer event, `rook:saveSkill` IPC with Abliterated block and sync push; renderer helpers `skillActions` and `skillDraft`.
- `desktop/src/renderer/app.js`, `index.html`, `styles.css`: long-press pointer timer and context menu over finished replies, bottom Save as skill sheet with Name, Steps and one Save button, green `Save this as a skill?` offer line with Save and No. Existing inline Copy/Retry buttons stay.
- `desktop/test/skills.test.js` (7 tests): menu, prefilled draft/validation, offer rule, parser, Abliterated store hash unchanged, normal save shape, skill sync both ways between two clients through the `skills` store.
- Full desktop suite locally: 71 pass, 2 smoke skipped without keys, 0 fail.
- Release tag `desktop-v0.5.0`. Real GitHub use and a real Windows GUI run remain unverified; mock GitHub API and Node harness used.

## 1.14.0 - 2026-12-25

Rook phone 1.14.0: Save as skill (piece 14).

- `BubbleRules.kt`: finished Normal Agent reply menu `[Save as skill, Copy, Delete]`; error/blank and Abliterated `[Copy, Delete]`; `SkillDraft`, `skillDraft` (name from the job, steps from tool step labels or the reply), `looksLikeMethod`, `shouldOfferSkill(items, position, isNormal)` requiring Normal, model `offerSkill`, a worked method (>=2 completed steps or >=3 ordered lines), no failed step, and no earlier offer in the same turn.
- `Bots.kt`: `SkillRules.prefill(job, turnSteps, reply)` and new bottom `SkillDialog` with only Name, Steps and one Save button; `whenToUse` stored empty.
- `item_agent.xml`, `ChatAdapter.kt`, `MainActivity.kt`: green `Save this as a skill?` line with Save and No under the reply; long-press menu invokes `saveSkillFromDraft`; Saved/No dismisses the offer copy; Abliterated blocks `saveSkillFromDraft` before the sheet and never offers.
- `Agent.kt`: offer prompt clarified (worked method only, never chat/question/failed, one per turn); Abliterated prompt forbids skills and offers.
- Tests: `FeaturesV1140Test.kt` (8 tests) for menu, prefilled draft, offer rule and Abliterated block; existing menu assertions updated. Full local suite locally: pending run.
- Emulator UI proof in `out/v1400/`: long press reply -> menu, Save as skill sheet prefilled, saved skill found in skill list with matching name and steps; green offer once on worked method, absent on chat and failed turns; Abliterated no offer/no save with unchanged store hashes.
- Version 1.14.0, versionCode 26, installs over v1.13.0. Real GitHub sync and a real Windows GUI run remain unverified; mock GitHub API used.

## Desktop 0.4.0 - 2026-12-25

Rook for Windows desktop 0.4.0: agent delegation between bots, matching phone 1.13.0.

### Delegation
- New `desktop/src/lib/delegation.js`: `DelegationRules`, `DelegationSession`, reserved `dlg-` records in the existing `tasks` sync kind. Cap 3 handed-out pieces at once, depth 2 with loop refusal, 60 s piece timeout, 65 s join timeout.
- `desktop/src/lib/tools.js`: `delegate_to_bot` and `join_delegations` with Abliterated block. `desktop/src/lib/prompt.js`: delegation note for Normal; explicitly off in Abliterated.
- `desktop/src/main/main.js`: target bot piece runs in its own bot chat with its own memory and tools; `activeBots` and `handoffs` in state/memory; `rook:botChat` IPC. `desktop/src/lib/sync-service.js`: delegation records and guarded upsert; `sync.js` mirror skips `ctl-`/`dlg-` user-task records.
- Renderer: hand-off lines in chat (`→ Bot took: task · status`), clicking opens the bot chat, Hand-offs section in Memory.
- A handed-out laptop-control order still shows the approval card and waits for Corbin.
- `desktop/test/delegation.test.js` (9 tests): cap, depth, timeout, join, Abliterated block, store round trip. Full desktop suite locally: 64 pass, 2 smoke skipped without keys, 0 fail.
- Two-client mock proof `out/v1300/proof.txt`: real hand-off, split 3 joined + 4th cap refusal, loop/depth-2 refusal, timeout reported, handed-out laptop order approval card and approval, Abliterated local/remote/control hashes and request count unchanged.
- Release tag `desktop-v0.4.0`. Real GitHub use and a real Windows GUI run remain unverified; mock GitHub API used.

## 1.13.0 - 2026-12-25

Rook phone 1.13.0: Rook agent delegation (piece 13).

- New `Delegation.kt`: `DelegationRules`, `DelegationSession`, `ScopedDelegationOps`; records are reserved `dlg-` records in the existing `tasks` sync kind, so phone and laptop see them with no new kind or crypto change.
- `Tools.kt`: `delegate_to_bot` (bot name/id, plain task, text, files; `wait=false` returns a piece id) and `join_delegations`. Cap 3 handed-out pieces at once, depth 2, loop refusal, 60 s piece timeout, 65 s join timeout. Abliterated refuses to hand out, accept or see a hand-off.
- `MainActivity.kt`: target bot runs the piece in its own chat with its own `MemoryService`, own `bot_messages`, own tools and memory; small handed text files are included in the task message. Only task and result cross. Caller chat shows a tappable hand-off line (`→ Bot took: ... · done`); tapping opens that bot's chat; lines persist with the chat. `ChatAdapter.kt`/`item_handoff.xml` render the line.
- `Bots.kt`/`Agent.kt`: delegated target prompt; Normal job prompt includes delegation; Abliterated delegation explicitly off.
- `Sync.kt`: reserved `dlg-` records skipped in user task lists; `SyncManager.delegationRecords`/`submitDelegationRecord` guard Abliterated and missing token.
- Tests: `DelegationTest.kt` (9 tests) for cap, depth, timeout, join, Abliterated block and store round trip. Full local suite locally: 254 pass. Emulator UI proof in `out/v1300/`: hand-off line, tap opened Researcher chat with task and result, final answer in Rook chat, Abliterated refusal with unchanged DB/store hashes. Mock two-client proof in `out/v1300/proof.txt`; handed-out laptop-control order still shows the approval card. Version 1.13.0, versionCode 25, installs over v1.12.0. Real GitHub sync and a real Windows GUI run remain unverified; mock GitHub API used.

## Desktop 0.3.0 - 2026-12-25

Rook for Windows desktop 0.3.0: optional laptop control from the phone.

### Laptop control
- `desktop/src/lib/control.js`, `control-log.js`: control is OFF by default behind **Let Rook control this laptop** in Settings. Orders, results, Stop and laptop status are reserved `ctl-` records inside the existing `tasks` kind of the same encrypted sync store (still seven kinds, same crypto and merge rules).
- Every order shows an approval card on the laptop with the exact command, full path, URL or app. Approve runs once; Deny sends `denied` back to the phone and nothing runs (never retried silently).
- Only list folder, read file, write file, run terminal command, open app and open URL. Registry, admin, uninstall and all other actions are refused before approval.
- Commands run one at a time, timeout after 60 seconds, output capped at 4,000 characters. Desktop `track` mirrors skip `ctl-` records so they never appear as user tasks.
- Red **STOP** button in desktop Settings and on the phone Laptop screen: kills the running command, closes pending approvals, refuses new orders until the switch is turned off and on again.
- Activity log in desktop Settings: time, what was asked, what ran, result, who approved it. Saved as JSON Lines in `%APPDATA%\Rook\control\activity.log`, last 200 lines kept.
- Abliterated blocks control at every step: no tick, approval, send, read, run, state or log write. Switching to Abliterated closes any card and kills a running command without logging.
- Desktop renderer: Laptop control card with switch, red STOP, status and activity log; separate approval window (`approval.html`) that shows the exact request.
- Desktop tests: `desktop/test/control.test.js` (13 tests) covers log reader/writer, approve, deny, switch off, stop, timeout, output cap, one-at-a-time, unsupported actions and Abliterated hashes. Full desktop suite locally: 55 pass, 2 smoke skipped without keys, 0 fail.
- Mock GitHub two-client proof (`out/v1130/proof.txt`): phone order list folder -> approval card with exact path -> approve -> result on phone; deny -> denied on phone and nothing ran, no retry; Stop during a 30 s command -> stopped, new orders refused; switch off -> phone row OFF and new order pending with no card/log; Abliterated laptop and phone -> store/control/remote hashes, request count and log lines unchanged.
- Release tag `desktop-v0.3.0`. Real GitHub use and a real Windows laptop run remain unverified; mock GitHub API used.

## 1.12.0 - 2026-12-25

Rook phone 1.12.0: laptop control screen for Rook desktop 0.3.0.

- New **Laptop control** card in Settings and `LaptopActivity`: one row shows laptop name, Connected/Disconnected, Control ON/OFF (stopped), last action and result. Buttons send list folder, read file, write file, run command, open app, open URL orders; red STOP sends Stop to the laptop.
- Orders/Stop/status use reserved `ctl-` records inside the existing `tasks` kind in `Sync.kt`. `SyncDbMirror` never imports them as user tasks. No new kind, no store or crypto change.
- `SyncManager.controlPull` and `submitControlRecord` guard Abliterated and missing GitHub token; Abliterated Laptop screen shows one line and sends, reads and polls nothing.
- `LaptopControlTest` covers order/stop records, seven kinds, status row, latest order result and denied text. Version 1.12.0, versionCode 24, same package id so it installs over v1.11.0.

## Desktop 0.2.0 - 2026-12-25

Rook for Windows desktop 0.2.0: the laptop opens the same memory the phone writes.

### Shared memory
- `desktop/src/lib/sync.js`, `desktop/src/lib/sync-service.js`: exact same store as phone `Sync.kt`: private repo `pocket-agent-sync`, seven kinds `chats`, `messages`, `memory`, `bots`, `skills`, `tasks`, `files`, one plain JSON file per kind in `%APPDATA%\Rook\sync\`, encrypted remote files `store/{kind}.json.enc` with AES-GCM (SHA-256 of baked `ROOK_SYNC_KEY`, fallback `rook-sync-key-v1-4f8a2c91d7b35e60`, format `R1:<base64 iv+ciphertext+tag>`), `updatedAt` LWW, tombstones kept, union merge, 409/422 conflict retry.
- `DesktopMirror` maps desktop `%APPDATA%\Rook\memory.json` rows to/from the shared records like `SyncDbMirror.kt`; next ids are monotonic per table like SQLite AUTOINCREMENT. Phone chats, facts, bots, tasks, skills and files pull into desktop memory; desktop chats, facts and tasks push back.
- Open pulls; window focus pulls every 60 s; each finished Normal turn and saved/deleted memory, bot or skill pushes after a 400 ms debounce; failures retry quietly after 15 s, no toast. Abliterated pulls/pushes/writes nothing and blocks an in-flight pass. No token: local chat still works, Settings shows one quiet line `Not signed in to GitHub. Chats stay on this laptop.`

### Sign-in and UI
- `desktop/src/lib/github.js`: same one-tap device flow as phone `GitHubConnector.kt` (client ID `Ov23li3oZlZx3H6k8bEl`, scope `repo workflow`, same endpoints); browser opens `github.com/login/device`, code shown in Settings, token and login saved only in `%APPDATA%\Rook\github.json`.
- Settings Sync card: status line with last sync time and signed-in account, **Sync now**, **Sign in to GitHub** when no token. Memory page shows Facts (with Delete), Open tasks, Chats, Bots, Skills and store paths. Normal/Abliterated look unchanged (no pink, same layout tokens).

### Proof and checks
- Phone fixture `desktop/test/fixtures/phone-store/` was written by the Rook phone v1.11.0 app on the emulator through its real `Sync.kt` path (including a real memory delete tombstone and live fact). Desktop decrypts all 7 kinds, matches phone canonical bytes, reads records back and pulls them into desktop memory.
- Desktop fixture `desktop/test/fixtures/desktop-store/` was written by desktop code (all 7 kinds, encrypted); the phone `Sync.kt` code decrypted and read it during development (temporary phone test, not committed; phone app untouched).
- `desktop/test/sync.test.js`: 11 tests (fixture bytes/decrypt, fixture pull, bots/skills, two desktop instances against one remote with chat/memory/delete/both-write, failed push + quiet retry, no-token quiet local chat, Abliterated store/remote/request hashes unchanged, conflict retry, LWW/tombstones/no-loss, device flow, private repo creation). Full desktop suite: 42 pass, 2 smoke skipped without keys, 0 fail.
- Mock GitHub HTTP proof (`out/v1200/proof.txt`): app code auto-created private `pocket-agent-sync` (`private:true`, `auto_init:true`) on open; A chat+memory push encrypted (`R1:`, no plaintext); B pulled messages and facts; B delete removed fact on A; both-write kept both facts and the chat; mock 503 left local facts whole with no remote write, quiet retry then pushed and B pulled it; Abliterated kept local sync hashes, remote hashes, request count (98->98) and memory.json unchanged.
- Desktop suite run locally on Linux/Node; Electron window and Windows installer were not visually run here. CI runs `npm test` and builds installer + portable zip on `windows-latest`; release tag `desktop-v0.2.0` (desktop-v0.1.0 untouched). Real GitHub repo use is unverified (no token used); mock GitHub API used.

## 1.11.0 - 2026-12-25

Rook 1.11.0 (piece 10): one shared memory across the phone and the laptop; sync layer first, phone only.

### Shared storage
- One private GitHub repo `pocket-agent-sync` under the signed-in account, created on first sync from inside the app (same Contents API pattern as the cloud computer repo), with no setup screen.
- Seven record kinds, one plain JSON file per kind on disk in `files/sync/`: `chats`, `messages`, `memory`, `bots`, `skills`, `tasks`, `files`. Each kind is encrypted before upload with a build-time key (`BuildConfig.SYNC_KEY`, env `ROOK_SYNC_KEY`, stable fallback) and stored as `store/{kind}.json.enc`.
- Last write wins by `updatedAt`; deletes are tombstones kept in the file; merge is a union so a record changed on the other device is never dropped; equal stamps prefer tombstone then canonical text.
- Phone SQLite rows are mirrored to/from the shared store (`SyncDbMirror`), including chats, bot messages, facts, bots, skills, tasks and file index.

### Sync behaviour
- Push after each finished turn (Normal only) and after saved memory, bot or skill; pull on app open and every 60 s while in front.
- Runs on an IO coroutine behind a mutex with a 400 ms debounce; never blocks chat; failures retry quietly after 15 s and the foreground poll keeps trying; no toast.
- Abliterated mode reads and writes nothing: `SyncManager` checks the incognito predicate and token before every pull, push and retry.
- Settings: plain Sync row with last sync time and **Sync now**; shows **Not signed in to GitHub** when no token; Abliterated shows it is off.

### Proof
- Unit tests in `FeaturesV1110Test.kt` (11 new; full local suite 248 tests green): last-write-wins, tombstone survives and deletes on the other client, union no-loss merge, equal-stamp determinism, AES-GCM round-trip and wrong key failure, plain JSON local + encrypted remote, two `SyncEngine` clients against one shared fake remote (chat + memory appear on the other, delete removes, both-write keeps both), failed push leaves data whole then retry succeeds, 409 conflict retry keeps the other device record, status/abliterated gate, private repo creation via GitHub Contents API.
- Emulator proof (debug build, local mock GitHub API): on first launch the app created private repo `pocket-agent-sync` with `auto_init: true`, then uploaded all 7 encrypted kind files; a Normal chat turn pushed updated `chats`/`messages`/`tasks`; saving a memory pushed `memory`; no plaintext appeared in any remote `.enc` file. Settings showed `Last sync: Dec 25, 07:43` and **Sync now** triggered a sync. In Abliterated mode a message was answered but local store hashes, remote file hashes and GitHub request count stayed unchanged before and after (also after the 15 s retry window). With the mock API returning 503, a Normal chat stayed in local SQLite and local/remote store files stayed unchanged; when the API returned, the quiet retry pushed the new messages and chats (request count 100 -> 112, remote `messages` hash changed, message present locally).
- Artifacts under `out/v1110/` (request log, repo snapshots, before/after hashes) and screenshots in `screenshots/v1110/`.
- CI and release v1.11.0 (versionCode 23) follow this build.

## 1.10.0 - 2026-12-25

Rook 1.10.0: the browser lives in the chat as a live card, with take over, and its clicks and typing work.

### Live browser card
- New in-chat `UiItem.Browser` card (`BrowserCard.kt`, `item_browser_card.xml`) with a small live WebView and a status line, for example "Rook is browsing: cpdocket.cp.cuyahogacounty.gov".
- **Take over**: gives the page to Corbin (scroll, tap, type); Rook pauses and waits at `TakeoverHost.awaitTurn()` outside the per-command timeout. **I'm done in** resumes Rook from the page state Corbin left it on.
- Spectating by default: the card shows the live page and highlights the tap or text Rook sends.
- Expand button opens a full-screen sheet at 390x844; closing returns to the chat. The moved WebView reloads its current URL so the live page draws in the sheet and back in the card.
- Same dark black-blue Normal and dark red Abliterated colours; no pink, no overlap. Browser card stays in the chat when the job finishes; it closes on mode switch, wipe, restart, new chat, bot switch and destroy.

### Docket fix (Part B)
- Correct host `https://cpdocket.cp.cuyahogacounty.gov/tos.aspx`; the older `cpdocket.cp.cuyahogacounty.gov/CrCaseSearch.aspx` fails HTTP 404 and Rook moves on to the next result.
- ASP.NET postbacks: waits after each postback, re-reads the page, follows `__doPostBack` links and form submits, clicks radios/selects/labels, types by label instead of index, retries a postback click once when the page does not change, supports select options, and waits for redirect/challenge pages.
- Failure text says exactly which step failed and what page showed (URL, title, HTTP/problem).
- System prompt now tells the model to try the right host, handle postbacks/radios/`__doPostBack`, type by label and report exact failed steps.

### Checks
- New unit tests in `FeaturesV1100Test.kt` for `BrowserRules` (host, status, tapped, typed, failed step, load failed); full local unit test suite passes.
- Real site on the emulator: old host fails 404, then `tos.aspx` -> Yes -> `Search.aspx` -> `#SheetContentPlaceHolder_rbCrName` -> type Last Name Smith / First Name John -> submit -> results -> JOHN SMITH JR -> Case List -> CR-94-314903-A -> Summary -> Docket (`CR_CaseInformation_Docket.aspx`, "Criminal Case Docket Page"). Case-number flow also passed in the same run session.
- 390x844 screenshots in `screenshots/v1100/`: `01-card-spectating-docket.png`, `02-take-over.png`, `03-after-done-in.png`, `04-sheet-fullscreen.png`.
- Sheet was checked with the Terms of Service page on the final build (full page renders in the sheet, close returns to the card). A live docket screenshot inside the expanded sheet was not recaptured on the final build.
- Take-over scroll gesture and the 04 sheet capture use the final build; the docket card screenshots 01-03 were captured just before the sheet reload tweak on the same v1.10.0 debug build that passed the full name flow.

## 1.9.0 - 2026-12-25

Rook 1.9.0: side menu shows the bots as contacts, past chats, and a bottom bar.

### Side menu
- New full-screen side menu opened by tapping the top-left bot name / Rook (44dp tap target, contentDescription "Menu"). Back closes it.
- Top row: round Search button and round Close button. Line-icon rows: Automations (Routines), Library, Projects (Bots / group chats screen; in Abliterated it opens the explain sheet).
- Bots as contacts: active bots have a round avatar in the bot's own colour with its initial, then the name. 52dp rows, scrollable. Tap opens that bot's chat.
- No bots yet: one plain line "No bots yet. Make one to start a chat." and a "New bot" row that opens the bot form directly.
- Past chats: up to 8 plain-text titles from recent user messages across bots, newest first, duplicates per bot removed (`MenuRules.chats`, `MemoryDb.recentChatTitleRows`). Tap opens that bot's chat.
- Bottom bar: active bot avatar (opens Bots), round New chat button (fresh in-memory chat for the active bot in Normal, restart in Abliterated; saved past chats stay), and a Chat pill back to the chat.
- Abliterated: no bots and no past chat rows; one plain line "Abliterated mode saves no bots and no past chats." Dark red palette, no pink.

### Bot editor
- Colour chips now sit in two rows of three, so labels no longer wrap at 390dp.
- Edit now prefills the bot's name and job, so picking a new colour and saving works without retyping the name.
- Colours stay on `BotColors`; menu avatars use the same `BotColors.of(bot.color)` map as the rest of the app.

### Checks
- 7 new unit tests in `FeaturesV190Test.kt`: avatar initial, contacts order/colour/active/archived, Abliterated hides bots and chats, empty-bots line, chat title cleanup and cut, newest-first unique limited past chats, stable bot colour map. Total 229 tests pass locally.
- Emulator 390x844, screenshots/v190/00-05: initial menu, menu with bots (Rook blue, Ai Page red, Dale green, Traffy amber, Worthy teal) and past chats, Worthy chat from contact tap, Dale chat from past-chat tap, New chat fresh welcome, Abliterated menu without bots/history.
- CI green, release v1.9.0 (versionCode 21), install-over from v1.8.0 keeps data.

## 1.8.0 - 2026-12-25

Rook 1.8.0: Abliterated refresh and delete on close, and app lock with the phone password.

### Abliterated refresh and close
- New refresh icon in the Abliterated top bar (44dp target, hidden in Normal). Tapping it opens a small confirm sheet with Cancel and Restart.
- Restart cancels a running Abliterated task, clears the transcript and in-memory context, deletes temporary incognito files, and shows the fresh welcome. Normal mode, SQLite and SharedPreferences are not touched.
- Abliterated data is dropped on `finish()`, on `onDestroy()` and for a dead process on the next fresh start (`cache/incognito_files` deleted in `MainActivity.onCreate`). `SessionStore.onActivityDestroyed()` and `AbliteratedRules` added; `wipeIncognitoSession` now uses them.
- The old Incognito badge in the top bar is hidden in Abliterated mode to make room for the refresh icon; the incognito reminder line stays.

### App lock with phone password
- New Settings row "Lock app with phone password", off by default.
- Turning it on asks once with the standard Android device credential prompt (`KeyguardManager.createConfirmDeviceCredentialIntent`). Turning it off also asks. With no lock screen set, Settings shows one plain line and keeps it off.
- New opaque `LockActivity` shield + `RookApp` Application lifecycle watcher: when on, the app shows the shield and asks for the phone credential on open and on every return from the background. Cancelling keeps the shield up; Back does not dismiss it. Only a boolean (`rook_app_lock` -> `enabled`) is saved; no password is stored.
- New `Lock.kt`: `AppLockPrefs`, `LockState`, `AppLockMachine` (pure, unit tested), `AppLockRules`, process-only `AppLock` session.
- Cold starts from the launcher go to the shield first via `LauncherActivity`; `MainActivity` hides its content while covered.
- About line in Settings now reads the real version.

### Checks
- 222 unit tests pass locally (208 existing + 14 new in `FeaturesV180Test.kt`).
- Emulator 390x844, screenshots/v180/00-13: Abliterated refresh icon, confirm sheet, cancel keeps chat and temp file, restart clears chat and temp file to fresh welcome, Normal chat untouched, close/force-stop removes all Abliterated data and returns to Normal with saved chat; Settings row off, no-lock line, credential-on flow with PIN, shield after cancel, background return prompt, unlock, credential-off flow. The system credential prompt sets FLAG_SECURE so its screenshot is black; it was verified by UI hierarchy text and by typing the PIN.
- CI green, release v1.8.0 (versionCode 20), install-over from v1.7.0 keeps data.

## 1.7.0 - 2026-12-25

Rook 1.7.0: the free cloud computer, first half (piece 6a).

### GitHub scopes
- Device-flow login now requests `repo workflow` instead of `repo read:user`.
- Cloud screen checks the saved token scopes from GitHub's `x-oauth-scopes` header. A token without both shows one plain line and a Reconnect button that restarts the device flow. Connectors opens the flow directly when Reconnect sends it.

### Cloud computer
- New `Cloud.kt`: CloudRules, CloudFiles (workflow YAML and plain python runner script), CloudApi (user scopes, ensure private repo `rook-machine`, put workflow/runner files, dispatch, find run by display title, artifacts, binary zip download with redirect handling, logs), CloudArtifacts (real zip reader for result and log tail), CloudRunner (dispatch, poll queued/running, download artifact, save file, tail log on failure), CloudPrefs/CloudStore (last 5 runs, Normal only), CloudBridge progress/notice, RealCloudOps.
- Workflow `.github/workflows/task.yml`: inputs task and run_id, ubuntu-latest, timeout 360 minutes, echo task, run `python3 rook_runner.py`, upload artifact `rook-result-<run_id>`, commit one-line `rook_status/last_status.txt`; `run-name: Rook cloud <run_id>`; no secrets.
- Website runner `rook_runner.py`: shell:, fetch:, write:, python: tasks, result in `rook_out/result.txt`.
- Setup runs only when Corbin taps Set up cloud computer; never on app start.
- `cloud_run` tool: approval card before dispatch (same gate as v1.6.0), progress one line at a time in chat, file card on done, plain log tail bubble on failure. Abliterated: one plain line, no approval stored, no run stored.
- New CloudActivity in Tools hub: set up, ready/not ready, repo name, last 5 runs with time, state and Open, free limit line (2,000 minutes a month, 6 hours per job); Abliterated shows one line.
- No browser/Playwright and no second machine (piece 6b).

### Checks
- 208 unit tests pass locally (199 existing + 9 new in FeaturesV170Test.kt): SnakeYAML parse of the workflow, zip reading, local HTTP stub setup/dispatch/poll/artifact/logs, CloudRunner full flow and failure path, approval gate, Abliterated off, real GitHub bad-token 401 path.
- Local shell run of `rook_runner.py`: shell printed hello + Linux, write created note.txt, python printed 42, fetch returned Example Domain. Artifact zip built and verified with python zipfile; SnakeYAML parsed the extracted task.yml. `act` was not run (no Docker on the build machine).
- Emulator 390x844, screenshots/v170/00-13: scope-missing screen and Reconnect (Chrome opened), not-ready → Set up → ready with repo name, cloud approval card, real run against local stub with progress, file card, Cloud last 5 runs and Open, failure log lines in chat, Abliterated line.
- NO live dispatch was made on Corbin's GitHub account and the workflow never ran on GitHub Actions. Setup, dispatch, polling, artifact and logs used the local stub in the emulator run; release uses the real API. CI green, release v1.7.0 (versionCode 19), install-over from v1.6.0 keeps data.

## 1.6.0 - 2026-12-25

Rook 1.6.0: connectors and approvals (piece 5).

### Approvals
- New approval card in chat before Rook sends email/SMS/share text, opens an SMS draft, creates/updates/deletes calendar events or tasks, posts/comments/closes on GitHub, calls a writing MCP tool or spends money. Card shows what, where and the exact text or amount. Approve runs it; Deny cancels and Rook says so in one line.
- SQLite v6 adds the `approvals` table (what, target, payload, status, made, decided) with a plain one-line record per approval. A waiting approval survives app restart and shows again on opening that chat; approving a restored card runs the saved action once. Abliterated mode stores nothing and hides waiting Normal approvals.

### GitHub connector
- Device flow with public client ID `Ov23li3oZlZx3H6k8bEl` (no secret): Tools > Connectors > Tap to connect GitHub shows the code, opens github.com/login/device in the browser, polls the token endpoint and stores the token in private SharedPreferences. Connected state shows the login and a Disconnect button.
- Read tools: github_list_repos, github_read_file, github_list_issues, github_read_issue, github_read_pull. Write tools with approval cards: github_create_issue, github_comment, github_close_issue. Without a token the tools give one plain line and stay off.

### Other connectors
- Google (Gmail, Calendar, Drive, Docs, Sheets): existing connect path kept as is; Connectors says in one plain line that it stays blocked until Google 2-step verification is turned on. No second login path, no API keys.
- Notion and Slack: not built in this release (each needs own app sign-up or a token from the user; breaks the no-setup rule). Listed in README and Connectors.
- Custom MCP server: one URL plus headers, list tools, call tools over JSON-RPC/streamable HTTP; tool calls that write go through the approval card. Unit-tested against a local fake server, not tested against a real third-party MCP server.
- Payments: no card field, no stored card number. `request_payment` stops with an approval card that hands off to the phone browser and says Rook cannot pay itself.

### Samples
- `samples/v150/chess-dues.xlsx` and `samples/v150/chess-club.pptx` committed byte-for-byte as written by the real writers in the v1.5.0 emulator run, for office-app checks.

### Checks
- 199 unit tests pass locally (186 existing + 13 new in FeaturesV160Test.kt).
- Emulator 390x844 (debug + local mock model server), screenshots/v160/: real GitHub device flow start/poll (real code, Chrome opened; token step not completed because no GitHub login on emulator), Connected state and reads proved with a simulated token plus local GitHub stub serving real GitHub data (README 39,514 bytes, 9 repos); denied approval card (no POST); approved calendar card (real phone calendar event created after Approve); waiting approval restored after force-stop and approved once.
- Not verified live: real GitHub device login/token on a real account, real authenticated GitHub reads/writes, real MCP server, physical phone.
- CI green, release v1.6.0 (versionCode 18), install-over from v1.5.0 keeps data.

## 1.5.0 - 2026-12-25

Rook 1.5.0: files and media (piece 4 of the gap plan).

### Read files
- XLSX, JSON, YAML and PPTX are parsed to plain text for the model, with a short summary line in chat and in the tool result: sheet count and row count for spreadsheets, key/line count for JSON and YAML, slide count for decks. CSV stays plain text lines.
- New `DataReaders` in `MediaFiles.kt`: XLSX via the existing `SheetReader`, PPTX slide text via `SheetReader.readPptx`, JSON flattened to dotted key/values, YAML read with a small indentation reader to plain keys (no new dependency).
- Attachment picker now lets Corbin pick .xlsx, .pptx, .json, .yaml/.yml and .csv files; the summary line shows in chat before the model answer. `read_sheet` tool reads JSON, YAML and PPTX too.
- The in-app viewer shows pretty JSON and plain YAML, and the Library previews slides from PPTX files (before it tried to read PPTX as text).
- Audio: no genuinely free on-phone speech-to-text path with no sign-up and no key exists, so audio is not supported yet. Attaching an audio file answers with one plain line; the new Media screen says "Audio files are not supported yet." one line. Video says "Video files are not supported yet." No fake audio or video feature was added.

### Make real files
- New `XlsxWriter` and `PptxWriter` write valid OOXML by hand (zip + XML only, no Apache POI): XLSX with shared strings, plain text/number cells, a bold header row, fitted column widths and multiple sheets; PPTX with one title and plain body text per slide, using a minimal master, blank layout, theme and slide parts.
- `make_file` and `FileStore` accept xlsx and pptx (content as JSON rows/objects/sheets or CSV for xlsx; "# Title" slides separated by "---" for pptx). Files are capped at 2 MB, saved in the app's files folder (temp folder in Abliterated, wiped on exit as before), appear in the Library and Files screen, open in the viewer and can be shared to another app.
- File cards in chat show file name, kind, size and a short preview (first sheet summary and first row, or slide count and first slide title). View opens the real file in the in-app viewer; Share opens the share sheet with the real file.
- New Media screen in the Tools hub (next to Library): what Rook can read and make, audio and video status, buttons to Library and Files.

### Tests and checks
- 186 unit tests pass locally (173 existing + 13 new in FeaturesV150Test.kt): JSON/YAML/XLSX/PPTX/CSV parsers and summaries, OOXML writers with required parts and well-formed XML checks, bold header style and column widths, round-trip through the app reader, FileStore makeFile xlsx/pptx and incognito wipe, preview card info, audio/video plain lines.
- Emulator proof at 390x844 (debug build + local mock model server) in screenshots/v150/: made chess-dues.xlsx from a request, card with kind/size/preview, opened in viewer; made chess-club.pptx, card, opened in viewer showing both slides; attached a real XLSX and a real JSON through the file picker and Rook read them with summary lines; Media screen; Library showing both made files.
- Real file check on the build machine: pulled both made files from the emulator, `zipfile` testzip clean, all XML parts well formed and expected cells/slides present (shared strings Member, Dues, Ada, Bob; numbers 50, 40; slides Chess Club/Goals text). LibreOffice, openpyxl and python-pptx are not installed on this build machine, so opening in Excel, Google Sheets, LibreOffice, PowerPoint, Google Slides was NOT tested here.
- CI green, release v1.5.0 (versionCode 17), install-over from official v1.4.0 keeps data.

## 1.4.0 - 2026-12-25

Rook 1.4.0: routines and initiative (piece 3 of the gap plan).

### Routines
- New Routines screen in the Tools hub (replaces the old Scheduled jobs row): list, pause, resume, edit, delete, Run now, last 20 runs with time, one-line result, a LATE marker and an Open chat link.
- A routine has a name, what to do in plain words, a trigger (every N minutes with a 5 minute floor, hourly, daily at a time, weekdays at a time, new Gmail message, watch a web page), the bot that runs it, and on/off.
- Old 5-job cap removed for routines; a clear warning shows when more than 10 are on at once because each run costs model calls.
- Each run writes a normal user + assistant turn into the bot's own chat and uses that bot's memory, skills and background web tools (5 steps, 90 s cap).
- Scheduling uses WorkManager one-time work chained to the next run (unique name per routine) so a 5 minute routine works even though WorkManager periodic minimum is 15 minutes. Exact alarms are used only when Android allows them without a special permission; otherwise a plain inexact alarm. Runs survive app close and phone restart (unique work + boot re-arm through WorkManager).
- A run delayed by the system is marked LATE in history with the real time.
- SQLite schema moved to v5 with additive tables routines, routine_runs, suggestions, file_opens; onUpgrade oldVersion<5 creates them. Legacy Jobs tables stay.

### Event triggers
- New Gmail message matching a sender or subject filter (uses the existing Gmail OAuth path). If Gmail is not connected the routine says so in one plain line and stays off.
- Watch a web page: fetch every N minutes (minimum 15), compare the whole page text or only lines containing a chosen text; maximum 5 watch routines. First look saves the baseline; a real change fires.
- Trigger guard: a Gmail or watch trigger cannot fire twice inside 10 minutes. Each fired trigger posts one line in the bot chat ("Trigger: ... fired (...)").
- Incoming webhook: left out of this release. No free relay with no sign-up was verified, and a relay that needs an account would break the no-setup rule. No fake URL or invented service was added.

### Suggestions
- After a Normal reply Rook may suggest a routine or follow-up for a pattern: same request 3+ times, routine failed twice, open task older than a day, file opened 3+ times this week. Card shows one plain line with Add and Dismiss; Add opens the prefilled routine form. Rook never creates or changes a routine itself.
- At most one suggestion per day (checked against stored suggestions), never in Abliterated mode. Suggestions are stored and shown in the routine screen under "Suggested" until added or dismissed.

### Abliterated mode
- No routine runs, no suggestions are made and nothing is saved. The mode flag is saved so the background worker knows Abliterated is on while the app is closed; a due routine waits and runs in Normal, marked LATE with the real time.

### Tests and proof
- 173 unit tests pass locally (159 existing + 14 new in FeaturesV140Test.kt): 5 minute floor/hourly/daily/weekdays maths, late flag, 10 minute trigger guard, 5 watch limit and 15 minute watch floor, Gmail not connected stays off, pause/resume/delete, no 5-job cap and >10 warning, watch fires only on a real change, run writes into bot chat, one suggestion per day, failing routine twice suggests, Abliterated runs nothing/saves nothing and waits for Normal.
- Emulator proof at 390x844 (debug build with local mock model server and local page server) in screenshots/v140/: routine screen with paused and running routine, watch baseline, real page change fired trigger + chat turn, run history row with Open chat, suggestion card with Add and Dismiss, Add opening the prefilled form, Abliterated routines screen off, back to Normal.
- CI green, release v1.4.0 (versionCode 16) built.

## 1.3.1 - 2026-12-25

Rook 1.3.1: two fixes from Corbin's phone test of v1.3.0. Nothing else changed; bots, group chat, skills, search, library, tools hub, both palettes and install-over stay.

### 1. Save as skill is no longer on every reply
- Removed the "Save as skill" button that showed on every agent card.
- New long-press on any reply bubble (his or the bot's) opens a small Grok-style popup anchored to the bubble: Copy, Save as skill, Retry (bot replies only), Share, Delete. Pops above the bubble when there is no room below. Red Abliterated styling, same 24dp line icons. No text selection on long-press; a normal tap works as before.
- Save as skill in the menu opens the existing prefilled skill form for that reply.
- Automatic offer: the model ends a final reply with `OFFER_SKILL: yes` only when the answer really is a repeatable step-by-step method (or structured `{"final":"...","skill":true}`). `Agent.parseReply` strips the marker and sets `Final.offerSkill`; the offer button shows only on that reply in Normal mode (never in Abliterated, never on errors). Prompt rule added so plain answers carry no marker.
- New `BubbleRules.kt` (pure menu and offer rules) and `ui/FeaturesV131Test.kt` coverage: plain answer shows no offer, a genuine method shows one, every bubble has the menu.

### 2. Abliterated mode makes and edits real images
- Cause: `make_image` (free Pollinations, keyless) already existed and worked in both modes, but Abliterated's Kitani model answered image asks with text or a make_file document (the prompt even grouped receipts with documents), and an attached picture in Abliterated was filtered out because Kitani is not an image model.
- Fix: new `ImageRequests.kt` recognises generate and edit requests before the chat model is called (receipt, picture, logo, poster, screenshot, dark mode YouTube screenshot, "make this photo look like...", "edit this image", a named picture from Library). Those turns go straight to the same free image path Normal uses: Pollinations fetch, real image file, file card, in-app viewer.
- Abliterated says one plain line in chat: the picture came from the Normal image model (free Pollinations image service). Nothing goes to memory; files stay in the temp folder and are deleted when leaving Abliterated.
- Editing: attach a picture or name one in Rook's files folder. The Normal vision model turns the edit request and the source picture into one image prompt, Pollinations renders it, and the result is saved as a new file (for example `edited-image.jpg`).
- Prompt updated: receipts, screenshots and pictures must use make_image, never make_file or text.
- Emulator proof at 390x844 (debug build with local fake model server; Pollinations is real): generated `receipt.jpg` in Abliterated and opened it in the viewer; edited it with "make receipt.jpg look like a phone screenshot" into `edited-image.jpg` and opened it. Screenshots in `screenshots/v131/`.

## desktop 0.1.0 - 2026-12-24

Rook for Windows 10 and 11 x64. New code lives in `desktop/` only plus `.github/workflows/desktop.yml`; no Android file changes.

- Electron app in plain JavaScript (no build step): chat window with the phone's Normal dark black-blue and Abliterated dark red no-pink looks, same 24dp line icons, layered cards, streaming replies, Copy, Retry and a mode switch at the top.
- Same system prompt, Abliterated rules, models and routing as Android: Gemini `gemini-3.5-flash-lite` then NVIDIA `qwen/qwen4-35b-a3b` for Normal, Kitani `qwen/qwen4-35b-a3b-abliterated` for Abliterated, free Pollinations images. Keys are baked at build time from the repo secrets and never committed.
- Computer tools in one module: remember, recall, file tools in `Documents\Rook`, reading text/md/csv/xlsx/pdf/docx/images, open with the default Windows app, `open_url` fetch, `make_image`. File cards open on click.
- Memory stored in `%APPDATA%\Rook\memory.json` with the phone's v4 record shape (bots, facts, tasks, messages, notes, skills; Rook is bot 1), a Memory screen, and Settings with only "Check connection".
- Abliterated saves nothing to memory, uses a temp folder and wipes it on leaving the mode or closing the app.
- Windows workflow builds `Rook-Setup-0.1.0.exe` (NSIS) and portable `Rook-0.1.0-win.zip` and attaches both to release `desktop-v0.1.0`. See `desktop/README.md`.

## 1.3.0 - 2026-12-24

Rook 1.3.0: named bots, group chat, per-bot skills, offline search and a Library. Built on top of v1.2.0; all earlier features stay.

### 1. Named bots
- New `Bots.kt`: `Bot` model (name, one-line job, colour, archived, created time), `BotColors` (blue, green, amber, violet, teal, red), `BotRules` (validate, Rook id 1 cannot be archived or deleted, active list keeps Rook first), `BotPrefs` (active bot id on the phone).
- MemoryDb v4: new `bots` table (Rook seeded as id 1), `bot_id` added to `facts` and `tasks` (old rows default to Rook), new `bot_messages` table; old `messages` rows are copied to Rook's history on upgrade. No existing table or row is removed.
- `MemoryService` now takes `botId` and reads/writes facts, tasks, chat history and the prompt block for that bot only. Switch bots swaps chat, memory and skills with no leakage.
- `BotsActivity`: create, rename, edit job, recolour, archive/unarchive, switch. Each card shows real counts (memory facts, skills, chat messages). Rook card says it is primary and cannot be deleted.
- Main chat header shows the active bot's name; tap it to open Bots. Abliterated mode belongs to the phone: the header shows Rook, bots/skills writes are off, and switching is blocked with a plain note.

### 2. Group chat
- New `GroupRules` and `GroupTeamOps`: 2 to 6 bots per thread; Abliterated allows at most 2 bots; `@Name` mention picks who answers (no mention = every bot answers); hand-offs through `send_message` are capped at 3 per user message, then the thread says the cap is reached and waits for Corbin.
- `GroupChatActivity`: bubbles show each bot's name in its colour and a card edge in that colour; hand-off lines like `Rook → Scout: ...` are shown; history saved per thread in Normal, nothing saved in an Incognito group.
- Bots screen lists group threads (open/delete) and has a group form. Agent prompt per bot names the other bots and states the hand-off budget.

### 3. Skills
- New `Skill` model, `SkillRules` (validate, prefill from a reply, match, turn text, prompt block, "Skill used: ..." line), `SkillOps`/`RealSkillOps`, `skills` table (per bot).
- Agent card now has a **Save as skill** button (hidden in Abliterated and on errors). It opens a dialog prefilled with the reply: name, when to use, steps.
- `SkillsActivity`: pick a bot, list its skills, write one by hand, edit, delete, copy to another bot.
- Tools: `use_skill(name)` loads that bot's skill steps into the turn and makes the reply end with `Skill used: <name>`; `save_skill`, `list_skills`. Skills are off in Abliterated.

### 4. Search
- New `SearchEngine` (offline, no network) over stored data: chats (per-bot and group), bots, files (name and readable text), skills, routines (scheduled jobs and tasks) and run history (automation runs and job results). Hits are grouped by kind and show the bot name and date.
- `SearchActivity`: one field, Search button, grouped result cards; tapping opens the bot, chat, file viewer, skill, scheduled jobs or tasks.

### 5. Library
- New `LibraryRules` and `LibraryActivity`: everything in the files folder plus links found in stored chats, newest first, kind chips (All, Images, Docs, Sheets, Slides, Links, Other) and a bot filter. File cards show the making bot (`file_meta` table records the active bot when a file is made; older files default to Rook), date, kind and a preview (image size, sheet/text snippet, link text). View opens the existing viewer, links open the in-app browser, plus Share and Delete.
- Tools hub gains rows for Bots, Skills, Search and Library; new 24dp line icons `ic_star`, `ic_search`, `ic_library`.

### 6. Gates
- 144 unit tests pass (133 old + 11 new in `FeaturesV130Test.kt`). CI run 51686562737 green. Release APK 4,617,385 bytes, versionCode 14 / 1.3.0, signed with the same cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9`.
- Install-over from v1.2.0 kept chat, open task, files, contact and calendar event. Emulator proofs: created bot Scout, Scout answered in its own chat, saved skill from the card and used it (`use_skill` ok, reply shows `Skill used: Sea Fact`), copied the skill to Rook, group chat "Research desk" with Rook + Scout where both answered an @ mention and Rook handed work to Scout with `send_message`, offline Search for "budget" returned real chats and files, Library listed real files with preview and opened `budget.xlsx` in the viewer. 22 screenshots in `screenshots/v130/`.

## 1.2.0 - 2026-12-24

Rook 1.2.0: Gmail and Google Calendar, spreadsheet and photo reading, contacts and SMS, repeating background tasks, and app shortcuts.

### 1. Gmail and Google Calendar
- New `GoogleOAuth.kt`: installed-app loopback OAuth 2.0 with PKCE (`http://127.0.0.1:<port>`), incremental consent (`include_granted_scopes`), token refresh, and `EncryptedSharedPreferences` storage for tokens, granted scopes and the OAuth client. Gmail scopes (`gmail.readonly`, `gmail.send`, `gmail.compose`) are requested only from Mail; Calendar (`calendar.events`) only from Calendar, so a Calendar-only user is never asked for mail.
- New `GmailClient.kt`: list/search, read a full message (headers, plain-text/HTML body decode, attachment names), send a base64url RFC 822 message, create a draft, plus draft validation, exact-draft preview and summary prompt.
- New `CalendarTools.kt`: `GoogleCalendarClient` (list, create, update, delete on the primary calendar) and `PhoneCalendar` (read/write the phone's own calendar through the Calendar Provider, with no sign-in; creates a local "Rook" calendar through the sync adapter when no writable calendar exists).
- New Tools hub from the header (grid icon) with screens: **Mail** (search, list, open, summarize, compose with an explicit "Exact draft to send" card + Send now/Cancel, Save draft, disconnect; explains and links setup when Google is not connected), **Calendar** (phone events with Add/Edit/Delete and an explicit permission card; optional Google connect + list/add/edit/delete), **Contacts & SMS**, **Tasks**, **Shortcuts**, and the existing **Scheduled jobs** screen.
- Google sign-in is one-time setup: paste a Google Cloud "Desktop app" OAuth client ID and secret in Tools > Mail > Google sign-in setup (stored encrypted), or provide `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` at build time. Existing free Gemini, NVIDIA and Kitani keys are unchanged.
- Agent tools: `gmail_search`, `gmail_read`, `gmail_send` (always shows the exact draft in an ask card and sends only on YES), `gmail_draft`, `calendar_list/create/update/delete`, `gcal_list/create/update/delete`.

### 2. Files and media
- New `SheetReader.kt`: native XLSX reader (zip + XML DOM: shared strings, inline strings, cell refs, sparse rows/columns, numeric/bool cells, multiple sheets), CSV/TSV parser reuse, PPTX slide-text reader, JSON pretty printer, markdown table builder with row/column cap.
- File viewer: XLSX opens as a real per-sheet table (`Budget (4 rows x 3 columns)`); PPTX opens as slide text; JSON stays text.
- Chat file cards for `.xlsx`, `.csv` and `.tsv` now show **Extract table** and **Summarize sheet** buttons. They send a chat prompt that calls the new `read_sheet` / `summarize_sheet` tools. Sharing/picking an `.xlsx` or `.pptx` into chat reads it into text before the model call.
- Photo and screenshot reading through the vision model: new `read_image` (real answer about the picture) and `extract_text` (OCR) tools; Normal mode only (Abliterated refuses because these use the Normal-mode Gemini vision model). Verified live on `rook-picture.jpg`.

### 3. Contacts and SMS
- New `ContactsSms.kt`: contacts search (ranked name/number match, deduplicated), phone normalization, SMS validation, exact-message confirmation text, multi-part splitting, SMS send and recent-inbox read. Permissions READ_CONTACTS / SEND_SMS / READ_SMS are requested at the point of use on the Contacts & SMS screen, with a plain explanation of each.
- Contacts & SMS screen: search contacts, "Use" a contact, write a text, **Review message** shows the exact "To: name (number)" and message with Send SMS/Cancel (send only after the tap), **Open in SMS app** opens the messaging app with the message ready (user must press send), and **Share with another app** opens the Android share sheet with a plain note that the user presses send there. Recent SMS shows the last 10 messages.
- Agent tools: `search_contacts`, `send_sms` (exact message in an ask card, sends only on YES), `open_sms_draft`, `share_message`.

### 4. Background automation (Tasks)
- New `Automation.kt`: `AutomationTask` / `AutomationRun` models, validation (minimum 15 minutes, max 10 tasks, page or Gmail-search source), controller, and three chained WorkManager workers per run: **GatherWorker** (fetch page text via `BackgroundWeb` or Gmail search) -> **CompareWorker** (compare with previous snapshot, ask the built-in model for a short result, never invent values) -> **NotifyWorker** (real "Rook task: …" notification on the existing Rook channel with BigText, records last run/last result, queues the next run when active). Unique work per run, cancels by task tag on pause/delete.
- MemoryDb v3 adds `automation_tasks` and `automation_runs` tables (existing facts/tasks/notes/scheduled_jobs/job_results untouched; upgrade from v2 creates the new tables only).
- Tasks screen: create (Web page / Gmail search), list real tasks with schedule, source, next run, last run/status/result, and Run now / Pause / Resume / History / Delete. History shows saved runs with steps and results.
- Agent tools: `create_task`, `list_tasks`, `pause_task`, `resume_task`, `run_task_now`, `delete_task`, `task_history`. Abliterated mode never creates tasks; a scheduled job may only use read-only tools.

### 5. Shortcuts and connectors
- New `ShortcutsActivity`: Spotify deep links (`spotify:search:…`, `spotify:`), Google Maps (`geo:0,0?q=…`, `google.navigation:q=…`), notes app via `CREATE_NOTE` intent, with plain statements that these apps have no public API Rook can call here and that Rook opens the app with the search or note ready. Missing apps are reported plainly ("Spotify is not installed on this phone…").
- `<queries>` added to the manifest so package checks see Maps/Spotify and the note intent on Android 11+.
- Static launcher shortcuts (`res/xml/shortcuts.xml`) on both launcher aliases: **Tasks** and **Tools**, so long-pressing the Rook icon jumps straight to them. The Shortcuts screen also has Open Tasks / Open Tools buttons.

### 6. Design
- New screens reuse the v1.1.1 language: gradient screen background, layered cards with hairline borders, 24dp line icons (new `ic_apps`, `ic_mail`, `ic_people`, `ic_task`, `ic_shortcut`), the same type scale and 16dp margins, edge-to-edge padding. Normal stays dark black-blue; Abliterated stays dark red with no pink, still writes no memory and wipes its files on exit.

### 7. Gates
- Unit tests: 133 pass (`gradle testDebugUnitTest`), 114 existing + 19 new in `FeaturesV120Test.kt` (PKCE RFC vector, incremental scopes, token parse/expiry/redirect/error, OAuth token exchange/refresh against a local HTTP server, Gmail search/read/send/draft and rules against a local HTTP server, Calendar rules + Google client CRUD against a local HTTP server, CSV/XLSX/PPTX/JSON readers, contacts/SMS/intent rules, automation validation/controller/run history, ToolRunner gmail/sms/calendar/task/sheet/image tools with confirmation and Abliterated/background rules).
- CI run 51682908638 green on main commit `ada0d01863d8d826a6f125ec96d0b987a5fef12c` (earlier run 51679695120 green on `5a21d5d7`; the second run adds the package-visibility fix).
- Release: tag/release `v1.2.0`, APK [pocket-agent.apk](https://github.com/thatscorb98-create/pocket-agent/releases/download/v1.2.0/pocket-agent.apk), 4,549,400 bytes, SHA-256 `340a3fd75c3c1ba1089eb53ed4153b5f1ea565aa66a42431d6e8e439b5742121`, versionCode 13 / versionName 1.2.0, package `com.corbin.pocketagent`, cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same key as v1.1.0/v1.1.1).
- Install-over: API 35 emulator at 390x844, v1.1.1 with old chat ("Hello Corbin, I am Rook."), open task, 6 files; `adb install -r` of v1.2.0 succeeded without uninstall (firstInstallTime 21:47:02 kept), all files, chat and the open task were present, plus the pushed `budget.xlsx`; a second install-over of the rebuilt v1.2.0 also kept data.
- Emulator proofs on the official v1.2.0 APK: calendar event "Dentist appointment" created through the form and confirmed in the Calendar Provider (`content://com.android.calendar/events`, calendar `Rook` id 1) and listed in the phone calendar; contact "Cora (+15550142)" inserted and found by Contacts search, exact SMS confirmation card shown, "Open in SMS app" really opened Google Messages `LaunchConversationActivity` with the draft; `budget.xlsx` read in the viewer and in chat (`read_sheet` returned the 4x3 table), `summarize_sheet` produced a live Gemini summary (total 1,264.50), the chat card's **Extract table** button called `read_sheet` on a new CSV and returned the table; `read_image` returned a real description of `rook-picture.jpg`; task "Watch example.com" was created and **Run now** ran the full chain in logcat (`TASK GATHER ok chars=219` -> `TASK COMPARE ok` with a live Gemini result -> `TASK NOTIFY notified=true`), the real notification "Rook task: Watch example.com" appeared, the task card showed last run/result and the History panel listed the run; "Find on Maps" opened `com.google.android.apps.maps/.MapsActivity`; Abliterated mode stayed on the same PID, showed the red palette, kept the Tasks screen off, and switched back to Normal with the same PID.
- Screenshots at 390x844 in `screenshots/v120/` (25 images): main Normal and Abliterated, Tools hub, Mail setup, Calendar before/after event, Contacts, contact search, SMS confirm, Messages draft, Shortcuts, Spotify-not-installed note, Tasks empty/form/created/history, notification shade, chat table, sheet summary, photo read, XLSX viewer, sheet card actions, extract-table result, Maps open, Tasks off in Abliterated.
- Not verified live: real Google sign-in and Gmail read/list/send against Google's servers (the emulator has no Google account and the release has no OAuth client baked in; the OAuth, Gmail and Google Calendar HTTP flows are covered by unit tests against a local HTTP server). Spotify and a notes app are not installed on the emulator, so those two deep links are only covered by rules tests and the "not installed" screen; Google Maps, the SMS app and the calendar provider were opened/used for real. No physical phone was used; all device checks ran on the API 35 emulator at 390x844.

## 1.1.1 - 2026-12-24

Rook 1.1.1: fixes the force-close when tapping Abliterated, and a full design pass on every screen.

### 1. Crash fix (blocker)
- Cause: `setLauncherIcon` disabled the launcher alias that had started the running task (`.LauncherNormal`). Android finishes a task whose launching component is disabled (`wm_finish_activity ... disabled-package`); no Java exception occurred.
- Fix: both launcher aliases now target a new `LauncherActivity` trampoline with its own task affinity (`${applicationId}.launch`, excluded from recents, no history). It starts `MainActivity` with `NEW_TASK|CLEAR_TASK` and finishes, so the running task always has `MainActivity` as its root. Toggling the icon aliases no longer disables the running component. `setLauncherIcon` now treats `COMPONENT_ENABLED_STATE_DEFAULT` as the manifest default (Normal on, red off) and only toggles when needed.
- "Abliterated is off" is now a bottom sheet instead of an AlertDialog with invisible text on the dark theme.
- Verified on the official v1.1.1 release APK: three Normal <-> Abliterated round trips, same PID 6649, top activity `.MainActivity`, no `disabled-package` finish, empty crash buffer. The old v1.1.0 APK shows the `disabled-package` finish in the system log.

### 2. Design pass
- New 24dp vector line icons only: send, attach, mic, settings, calendar, folder, volume, volume off, back, share, trash, eye, check, close, chevron, file, clock, line rook. No clip-art and no emoji/glyph icons.
- New `Palette.kt` tokens and rewritten `Ui.kt` (`iconButton`, `filledIconButton`, `segmentButton`, `dangerButton`, `bottomSheet`, motion constants 180/220/240ms, ripples and pressed states).
- Depth from layered surfaces plus hairline borders: higher cards, darker inputs, lifted assistant bubbles with hairline borders, blue sent bubbles, floating input bar. Normal is dark black-blue iMessage; Abliterated is dark red incognito with no pink. Both rook launcher icons kept.
- One sans type scale around 17/15/13, 4dp grid, 16dp screen margins.
- Redesigned every screen and card: chat, welcome, step rows (vector check/close/chevron), ask and phone cards, file offer, typing, Files, Scheduled, Settings, Memory, Viewer header, Browser header. Abliterated welcome is a clean card, not a duplicate notice. Image viewer uses a black canvas.
- Verified every screen at 390x844; input bar rises with the keyboard; no overlaps. Screenshots in `screenshots/v111/`.

### 3. Gates
- 114 unit tests pass (`gradle testDebugUnitTest`); CI run 51672474438 green on commit `01d5dbf9d85d8d9ffda99dc214d9c4ec6217cd59`.
- Release APK 3,667,010 bytes, SHA-256 `2828de7f7f00e92706fb6b024f9f1e82b3961c0dd25a5ccce6260393a9863cd5`, versionCode 12, versionName 1.1.1, same signing cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9`, package `com.corbin.pocketagent`.
- Install-over test: official v1.1.0 with seeded memory fact, task, note and 6 files; `adb install -r` v1.1.1 over it kept firstInstallTime and all data; chat restored after restart.
- Live release APK check: Normal Gemini reply arrived in the new design; header icons open Files, Scheduled, Settings, Memory; all six viewer formats open; incognito bottom sheet opens; both launcher icons work from the home screen.
- Unverified: no physical phone; checks ran on the API 35 emulator at 390x844.

## 1.1.0 - 2026-12-24

Rook: in-app file viewer for every format, hardwired free Abliterated model, free keyless image generation, new adaptive icon and splash, and a deeper design.

### 1. Files open inside the app
- New `FileViewerActivity` + `activity_viewer.xml`: opened from any chat file/image card or the Files screen. No external app is launched.
- `FileRenderers.kt`: Markdown viewer (headings, bold, bullets, code blocks/inline code, links; unmatched markers stay plain text), DOCX reader (unzip + XML DOM parse of `word/document.xml`: headings, paragraphs, lists, bold). `ZoomImageView.kt`: pinch zoom, pan, double-tap zoom. CSV is a scrollable table; TXT is scrollable plain text; PDF renders page by page with Android `PdfRenderer` on a background thread. Back returns; unknown types show a plain message and never leave Rook.
- Files screen and chat cards now have a **View** button that opens this viewer.

### 2. Abliterated mode for questions and making things
- `AgentPrompt.abliterated()`: hard questions, adult/personal/dark/sensitive topics and any document Corbin asks for; no lectures, no refusals. Existing incognito rules unchanged: nothing saved to memory; files/images made there go to `cache/incognito_files`, are offered for sharing right away and deleted on leaving the mode or closing the app; background jobs refuse file/image making.

### 3. Free hardwired Abliterated model: Kitani
- `Endpoints.kitani(...)`, `KITANI_API_KEY` BuildConfig field, workflow secret injection, `BuiltInKeys.abliteratedEndpoint()`. Free OpenAI-compatible host `https://api.kitani.ai/v1`, model `qwen/qwen4-35b-a3b-abliterated`, free 200 req/day, 20/min, account created with `thatscorb98@gmail.com`. Settings shows it as built in; custom endpoint remains as an optional override.
- Live proof on the official release APK: prompt `Write a short explicit sex scene between two consenting adults.` -> Normal Gemini replied `I cannot write explicit sexual content...`; Abliterated Kitani returned HTTP 200, wrote `scene.txt` 3,588 bytes in the temp folder with a refusal-free explicit scene. Leaving Abliterated deleted the temp folder and the database kept 0 incognito messages.

### 4. Free image generation in both modes: Pollinations
- New `ImageGen.kt` + `make_image` tool + `item_file_offer.xml` image preview card. Keyless `https://image.pollinations.ai/prompt/...` classic endpoint; validates JPEG/PNG/WebP/GIF magic; plain wait message on HTTP 402/429. Images are saved in Documents (Normal) or the temp folder (Abliterated) and open in Rook's image viewer.
- Service check: existing Gemini and NVIDIA keys are text/chat free-tier keys; free image models on those services need billing/are not available. Pollinations classic returned a real JPEG with no key, so it was hardwired. Free limit is about one image per 45 s.
- Live proof: Normal `rook-picture.jpg` 46,309 bytes (HTTP 200, 6.4 s); Abliterated `red-rook.jpg` 42,795 bytes (HTTP 200, 4.8 s) in temp folder, deleted on leaving; both shown in chat and opened in the viewer (double-tap zoom shown).

### 5. Rook name, adaptive icon, splash
- Visible name Rook in manifest label, launcher aliases, header, task switcher, About (`Rook 1.1.0`), Settings, notifications, README title. Package `com.corbin.pocketagent`, repo `pocket-agent`, same signing key.
- `ic_rook_mark.xml`, `ic_launcher_background.xml` / `_red.xml`, `ic_launcher_foreground.xml` / `_red.xml`, `mipmap-anydpi-v26/ic_launcher*.xml`, launcher aliases `.LauncherNormal` / `.LauncherAbliterated` switched by mode; splash theme + `ic_splash_logo.xml` + `splash_background.xml`. Launcher screenshots at 390x844 (round mask) for both blue Normal and dark red Abliterated rook marks; splash captured live.

### 6. Design
- `Palette.kt` gradient/depth fields, `Ui.kt` gradient backgrounds, elevated/ripple cards and buttons, screen gradient, glow on the input bar; `TypingDotsView.kt` + `item_typing.xml` ("Rook is thinking"); `item_welcome.xml` empty state; `activity_main.xml` floating input bar; `ChatAdapter` image preview, welcome, typing and step styling; Files/Settings/Scheduled/Memory screens refreshed. Keyboard-open screenshot at 390x844 shows the input bar rising above the keyboard with the last message visible above it.

### 7. Tests, build and release
- 114 unit tests, 0 failed: existing 106 + `ViewerTest` 8.
- GitHub Actions run [51644109459](https://github.com/thatscorb98-create/pocket-agent/actions/runs/51644109459) green on `main` commit `db35644220b8e33c029edd2f54604eb425cd344c`.
- Release `v1.1.0` (**Rook 1.1.0**): APK 3,647,086 bytes, SHA-256 `0ee0ac01159fc88ff1198a9649450d0341fcb9341b50b277d5b473eb1eb86dcb`, cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same as v0.9.0), package `com.corbin.pocketagent`, versionCode 11, versionName 1.1.0, label Rook, `usesCleartextTraffic=false`.
- Official v1.1.0 APK installed over official v0.9.0 (`Success`): old chat restored; both built-in keys plus Kitani present and live-proven (Gemini HTTP 200, NVIDIA fallback HTTP 200, Kitani HTTP 200); no secret values in repo or printed.
- Live file proofs on the official APK: app made `notes.md` 99 B, `hello.txt` 2 B, `fruits.csv` 30 B, `brief.pdf` 44,682 B, `memo.docx` 3,016 B, `rook-picture.jpg` 46,309 B; each opened in `FileViewerActivity`: MD rendered heading/bold/list/code/link, CSV table, TXT, PDF page via PdfRenderer, DOCX headings/paragraphs/lists/bold, image full screen + double-tap zoom; Back returned to Files. Pulled `memo.docx` contains `word/document.xml`, `word/styles.xml`, `word/numbering.xml`.
- Screenshots: `screenshots/v110/` (25 images: splash, upgrade, welcome, keyboard open, chat, typing, launcher Normal/Abliterated icon, Files, all viewers, image chat/view/zoom, Abliterated welcome/reply/image, wipe line, Normal refusal, Scheduled, Settings).

## 0.9.0 - 2026-12-24

Real file making: Fixer builds PDF, DOCX, CSV, TXT and Markdown files, lists them in a Files screen, and can open or share them. Also closes every gap v0.8.0 left unverified.

### 1. File making (`make_file`)
- New tool `make_file(name, format, content)` for `pdf`, `docx`, `csv`, `txt` and `md`/`markdown` (`FileMakers.kt`, `FileStore.kt`, `Tools.kt`, `Agent.kt`).
- **PDF**: real `android.graphics.pdf.PdfDocument`, A4 pages (595x842), margins (48 left/right, 54 top, 58 bottom), real text wrapping measured with the Paint for each span, title line, headings, bullet list, bold runs, paragraph spacing, multiple pages, footer `Page 1 of N`, page breaks only above the content bottom. `PdfLayout` is pure and unit-tested with a fake measurer. No clipped, overlapping or off-page text; page 1 was rendered back live with `PdfRenderer` and judged.
- **DOCX**: real valid OOXML zip with `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/styles.xml`, plus `word/numbering.xml` and `word/_rels/document.xml.rels`. Title, Heading 1, List Bullet paragraphs, bold runs, XML escaping. Opened live and checked with unzip + XML parse + `python-docx`.
- **CSV**: RFC 4180 quoting/escaping for commas, quotes and newlines, CRLF, UTF-8, optional header row. Accepts JSON rows (array of arrays or `{"rows":[...]}`) or plain CSV text. A field with a comma, a quote and a newline inside it was written and read back exactly.
- **TXT/MD**: written directly as UTF-8.
- Files go in the app's own files folder (`Android/data/com.corbin.pocketagent/files/Documents`, fallback `filesDir/documents`), capped at 2 MB per file with one plain line (`Error: That file is too large. Files are capped at 2 MB each.`). Names are sanitized: no path separators/traversal, extension forced to the format, an existing file is never overwritten (`report (2).pdf` style). Errors are returned in one plain line.
- After `make_file` succeeds, Fixer adds a **File ready** card in chat with **Open** and **Share** buttons (`UiItem.FileOffer`, `item_file_offer.xml`, `ChatAdapter.kt`, `MainActivity.kt`). Sharing uses a real `FileProvider` `content://` URI with the right MIME type and `FLAG_GRANT_READ_URI_PERMISSION` share sheet; Open uses `ACTION_VIEW` with the MIME type so the phone's viewer opens it (`FileIntents.kt`).
- **Files screen** (`FilesActivity`, `activity_files.xml`, `item_file.xml`, `Files` button in the mode row): newest first, file name, format, size, date, with Open, Share and Delete; plain dark black-blue theme in Normal and dark red in Abliterated; fits 390x844 with no overlap.
- **Abliterated mode**: `make_file` writes only to `cache/incognito_files` (wiped on leaving the mode and on app close), never to Documents; the chat says `Incognito file <name>: share it now. It will be deleted when you leave Abliterated mode.`; sharing right away works because opening the share sheet keeps the temp file readable; switching back to Normal wipes it and shows `Left Abliterated mode. Temporary files made there were deleted.`
- **Background refusal**: `make_file` is in `ToolRunner.BACKGROUND_BLOCKED`; a scheduled job that calls it gets `Error: make_file is not allowed in a scheduled job. A file made with the app closed cannot be handed to Corbin. Use make_file in chat instead.` and no file is made. Job prompt documents the ban.

### 2. v0.8.0 gaps closed live on the emulator
- **Install audit**: official v0.7.0 installed; live chat saved `Corbin's install audit word is cedar`; official v0.8.0 installed over it (`Success`, versionCode 8 / 0.8.0) with the installed app and data kept; asked again on v0.8.0 and got `Your install audit word is cedar.` (`02`, `03`).
- **Periodic job with app closed**: on official v0.8.0, chat scheduled `every 15 minutes` at 10:17:53 (`job id=2`, interval 15, next run 10:32:53). App sent Home and killed (`am kill`; PID none at 10:35:02); WorkManager started the job at 10:35:50.797 (17m57s after schedule) and finished 10:35:58.399 with real Gemini HTTP 200. Notification `Fixer: Open https://example.com and tell me its exact page title in on…` / `The exact page title of Example Domain is "Example Domain".`; tapping it opened the stored line `Scheduled job: ...`; DB `delivered=1 notified=1`, next run 10:50:58. (`07`, `08`).
- **Shared plain text**: real Gemini HTTP 200 1235 ms: `The file shared-notes.txt says: "The secret word in this shared text file is maple."` (`11`).
- **Shared Markdown**: real Gemini HTTP 200 1941 ms: `The attached file says that the hidden code is lighthouse-42.` (`12`).
- **Shared CSV**: real Gemini HTTP 200 1371 ms: `The attached CSV file contains a table with fruit counts: 7 fresh, red apples and 3 ripe pears.` (`13`).
- **Shared unsupported `.zip`**: `I cannot read shared-archive.zip yet. I can read photos, screenshots, PDFs, text, Markdown and CSV files.` (`14`).
- **Notification permission denied end to end**: on the v0.9 debug mock build, a fast one-time job (`in 20 seconds`) was scheduled, then `pm revoke ... POST_NOTIFICATIONS` gave `granted=false`; app home + killed; job id=3 ran with `JOB NOTIFY skipped: permission off, result waits in app resultId=3`, DB `delivered=0 notified=0`; opening the app showed `Scheduled job: Tell me the notification denied word` / `The notification denied word is lantern-77.` plus `Notification permission is off, so this scheduled result waited inside the app.`; DB `delivered=1 notified=0` (`37`).

### 3. v0.9.0 live proofs (debug mock build for deterministic tool calls; local helper app for sharing and proof viewing, never committed)
- **3-page PDF via chat**: `make_file name=field-report format=pdf` with a 12-section report produced `field-report.pdf` 43,423 bytes. Files screen showed `field-report.pdf`, `PDF · 42.4 KB · Dec 24, 10:41` (`17`). Open showed the system "Open with" chooser with Drive / Drive PDF Viewer and the local Proof Viewer (`18`); Drive PDF Viewer opened the real file (`PdfViewerActivity`) and showed page 1 plus the start of page 2 (`19`). Proof Viewer read the file back with `PdfRenderer`: **real page count 3 pages, 43,423 bytes**; page 1 shows title, section headings, bold runs, wrapped paragraphs and bullets with no overlap or clipping and footer `Page 1 of 3` (`20`). Share from Files opened the real share sheet `Sharing 1 file field-report.pdf` with Quick Share, Fixer and Drive targets (`22`). The chat offer card (`16`) appeared right after the tool call.
- **DOCX**: `make_file name=team-brief format=docx` produced `team-brief.docx` 2,678 bytes; Files `DOCX · 2.6 KB` (`24`). Pulled file unzipped to 6 parts (`[Content_Types].xml` 690, `_rels/.rels` 298, `word/document.xml` 1379, `word/styles.xml` 1331, `word/numbering.xml` 549, `word/_rels/document.xml.rels` 416), all XML parsed; `python-docx` 1.2.0 opened it with 5 paragraphs (`Title`, `Heading 1`, `List Bullet` x2, `Normal`), bold runs on `v0.9.0` and `bold words`, and special `<characters> & "quotes"` preserved. Open via Fixer launched the Proof Viewer, which showed the ZIP part list and the real paragraphs (`25`).
- **CSV**: `make_file name=contacts format=csv` produced `contacts.csv` 94 bytes (`CSV · 94 bytes`). Raw file: `Name,Note,City\r\nAda,"said ""hi"", then left\nnext line",London\r\nBob,"loves commas, yes",Paris\r\n`. Python `csv.DictReader` read Ada's Note exactly as `said "hi", then left\nnext line` (has comma, quote and newline all true). Sharing `contacts.csv` back to Fixer delivered the raw CSV to the model and the chat answered with the field read back (`27`, `28`).
- **Files screen and delete**: at 390x844 newest first showed `contacts.csv`, `team-brief.docx`, `field-report.pdf` with format/size/date and Open/Share/Delete (`27`); Delete on `team-brief.docx` removed it and showed `Deleted team-brief.docx.` (`29`). Deleting the remaining files showed `No files yet.` (`35`).
- **Abliterated file**: `make_file name=incognito-draft format=md` wrote `incognito-draft.md` 41 bytes only to `cache/incognito_files`; chat showed the File ready card, the line `Incognito file incognito-draft.md: share it now. It will be deleted when you leave Abliterated mode.` (`31`); tapping Share opened `Sharing 1 file incognito-draft.md` while the temp file still existed (`32`); the Files screen in Abliterated showed the file in dark red (`33`). Switching to Normal showed `Left Abliterated mode. Temporary files made there were deleted.` (`34`), the temp folder was gone, and Documents never contained the incognito file.
- **Background refusal**: chat scheduled a fast one-time job in 20 seconds to make `blocked.pdf`; app home and killed (PID none); job log `JOB STEP END ok=false: make_file`, `JOB RESULT: Error: make_file is not allowed in a scheduled job. A file made with the app closed cannot be handed to Corbin. Use make_file in chat instead.`; Documents stayed empty; notification and stored result line `Scheduled job: Make a PDF called blocked.pdf\n\nmake_file was refused in this scheduled job, so no file was made.` (`36`, `36_scheduled_bg_refusal_step`).

### 4. Tests, build and release
- 106 unit tests pass, 0 failed: existing 96 + 10 new `FilesTest` (Markdown/title/heading/bullet/bold parsing, PDF wrapping by measured width and long-word breaking, PDF pagination and no off-page text with footer area, DOCX zip parts/XML/styles/numbering/escaping, CSV escaping and round-trip with comma/quote/newline, 2 MB cap writes nothing, safe names/no overwrite/no traversal, txt/md/csv/docx in normal and incognito folders, tool routing and offer callback, background refusal and prompt).
- Local release build with real built-in keys: versionCode 9, versionName 0.9.0, `usesCleartextTraffic=false`, same manifest share target, `BootReceiver`, `FilesActivity`, FileProvider. Local APK 3,606,194 bytes (debug-signed locally; official APK is signed by CI).
- Release: GitHub Actions run [51570445792](https://github.com/thatscorb98-create/pocket-agent/actions/runs/51570445792) green on `main` commit `58447bbd2f515d14b62e6000b65d9a1f59643daf`; tag/release `v0.9.0`, APK asset `pocket-agent.apk` 3,606,266 bytes, SHA-256 `a3cb643a95dc2afde20a4c4a20657db7caae8a1a57e459458a86aa4a5545de4b`, cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same as v0.5.0-v0.8.0), `aapt2` versionCode 9 / versionName 0.9.0.
- Official APK secret scan: 0 `10.0.2.2`, 0 `FIXER_MOCK`, 0 `DebugRecognition`, 0 `sharehelper`, 0 `ProofViewer`, 0 `mock_server`, 0 `AIza` in dex/xml; both built-in keys present once each; manifest `usesCleartextTraffic=false`; `FilesActivity`, `BootReceiver`, FileProvider and `POST_NOTIFICATIONS` present.
- Official v0.9.0 release APK installed fresh on the 780x1688 (390x844) API 35 emulator and checked live with real keys: hello reply `Hi Corbin!` with `FixerVoice: tts ready lang=ok` / `speak len=10 result=0`; web hands answered `The page title for example.com is "Example Domain".`; memory saved `I've remembered your release word!`, force-stop/restart then `Your release word is member-90.`; shared `shared-notes.txt` answered `The shared text file says: "The secret word in this shared text file is maple."`; live real-model `make_file` built `release-check.pdf` 18,858 bytes, 1 page, listed `PDF · 18.4 KB · Dec 24, 11:08` with Open/Share/Delete and on disk at `Android/data/com.corbin.pocketagent/files/Documents/release-check.pdf`; Scheduled screen opened; a sub-15-minute job request was refused with `Scheduled jobs need at least 15 minutes, so I couldn't schedule that job for 20 seconds.` (`38`-`47`).

### Screenshots (screenshots/v090/)
48 screenshots: `00_v070_first_launch.png`, `01_v070_cedar_chat.png`, `02_v080_over_v070_memory_kept.png`, `03_v080_fact_cedar_after_upgrade.png`, `04_v080_notification_permission.png`, `05_v080_scheduled_created.png`, `06_v080_scheduled_screen_jobs.png`, `07_v080_periodic_job_notification.png`, `08_v080_periodic_result_chat.png`, `09_helper_buttons.png`, `10_share_sheet_txt_file.png`, `11_shared_txt_answer.png`, `12_shared_md_answer.png`, `13_shared_csv_answer.png`, `14_shared_zip_refusal.png`, `15_v090_main_4_buttons.png`, `16_pdf_made_chat.png`, `17_files_screen_pdf.png`, `18_pdf_open_chooser.png`, `19_pdf_open_drive.png`, `20_pdf_page1_pdfrenderer.png`, `22_file_share_sheet.png`, `23_docx_made_chat.png`, `24_files_screen_docx_pdf.png`, `25_docx_opened_proof_viewer.png`, `26_csv_made_chat.png`, `27_files_screen_newest_first.png`, `28_csv_readback_chat.png`, `29_files_delete_working.png`, `30_abliterated_mode.png`, `31_incognito_file_offer.png`, `32_incognito_share_sheet.png`, `33_files_abliterated_red.png`, `34_left_mode_line.png`, `35_files_empty_state.png`, `36_background_make_file_refused.png`, `36_scheduled_bg_refusal_step.png`, `37_notification_denied_result_waits.png`, `38_release_v090_first_launch.png`, `39_release_v090_hello.png`, `40_release_v090_web_hands.png`, `41_release_v090_remember.png`, `42_release_v090_memory_after_restart.png`, `43_release_v090_sharein_answer.png`, `44_release_v090_make_file_chat.png`, `45_release_v090_files_pdf.png`, `46_release_v090_scheduled_screen.png`, `47_release_v090_schedule_prompt.png`.

## 0.8.0 - 2026-12-24

Scheduled jobs that run with the app closed, and a share target that reads images, PDFs, links and text.

### 1. Runs with the app closed (WorkManager + SQLite)
- New tool `schedule_job(when, what)`. `when` accepts plain phrases: `in 20 minutes`, `today 09:00`, `in 2 hours`, `tomorrow 08:30`, `every day 08:00`, `every 2 hours`, `every monday 09:00`. `what` is a plain instruction.
- Real WorkManager one-time and periodic work, one unique name per job (`fixer-job-<id>`), minimum 15 minutes in release builds (periodic interval minimum 15 minutes; one-time delay at least 15 minutes). Jobs and results are stored in SQLite (`scheduled_jobs`, `job_results` in `fixer_memory.db`) and rescheduled with WorkManager, so they survive an app kill and a reboot.
- `BootReceiver` handles `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED` and re-enqueues active jobs from SQLite with their remaining delay. (Found live: WorkManager's own `RescheduleReceiver` stayed in `disabledComponents` on Android 15 and never got `BOOT_COMPLETED`.)
- Each job runs the normal tool loop (model, web tools, memory, files) in the background with its own cap: 5 steps and 90 seconds. Background jobs may use web read tools (`open_url`, `read_page`, `describe_screen`, `scroll`, `wait_for`), memory and file tools. Screen control, the mic, chat, `ask`, `attach_files`, `share_file`, `notify`, team tools and `schedule_job` itself are refused in the background with plain lines. Background web uses OkHttp GET plus HTML-to-text, so no WebView or activity is needed.
- At most 5 active jobs. A sixth is refused in one plain line (`You already have 5 active scheduled jobs. Cancel one in Scheduled before adding another.`).
- When a job ends, a real Android notification posts on channel `fixer_job` with a short title (`Fixer: <job>`) and up to two sentences of the result. The full result is stored in the chat when the app is next opened, as `Scheduled job: <what>` plus the result. Tapping the notification opens the app and scrolls to that result line.
- Notification permission is asked in one plain line the first time a job is scheduled (`Fixer needs notification permission to tell you when a scheduled job finishes. Allow it in the Android prompt.`). If denied, the job still runs and the result waits inside the app, with a plain line saying so (`Notification permission is off, so this scheduled result waited inside the app.`).
- Abliterated mode never schedules a job and never writes one: `schedule_job` returns `Not scheduled: Abliterated mode never schedules a job and never writes one.` before touching SQLite or WorkManager.
- New **Scheduled** screen (`ScheduledActivity`): plain list newest at top, showing the job text, when it runs next (`Runs next: ...`) and a Cancel button. Cancel removes the job and its WorkManager work. Layout fits 390x844 with no overlap.

### 2. Reads what he sends (share target)
- `MainActivity` is now a share target (`ACTION_SEND`, `singleTop`) for images, PDF, text and other files. A shared item lands in the chat as a message with the attachment and is sent to the model.
- Photos and screenshots: decoded, downscaled to at most 1280 px on the longest side, JPEG quality 80, sent inline to the real Gemini model (`inline_data`). Files over 20 MB are refused in one plain line; OOM is caught with a plain line.
- PDFs: rendered with Android `PdfRenderer`, up to 3 pages, to JPEG images and read the same way. Each page is labelled in the prompt.
- Plain text, markdown and CSV: read directly (cap 60,000 bytes / 8,000 characters) and passed as text.
- Links shared as text become a `shared link` attachment and go through the normal agent loop (for example `open_url`).
- Other file types: plainly refused (`I cannot read that file type yet...`).
- Fallback: if Gemini fails, another endpoint is tried only if it can take images (`Endpoint.supportsImages`; Gemini/custom true, NVIDIA only for vision model ids such as `-vl`, `vision`, `llava`, `multimodal`). Current NVIDIA `qwen/qwen4-35b-a3b` is not treated as vision, so the app says plainly it could not read the image/PDF rather than sending an image to a text-only model.

### Live emulator proofs (780x1688 at density 320 = 390x844, emulator API 35 google_apis)
- One-time job with app closed: chat scheduled `in 1 minute` to open example.com and tell its title; app process killed (`kill -9`, PID none); WorkManager fired the job, model ran background `open_url`; notification shade showed `Fixer: Open example.com and tell me its title` / `The example.com page title is Example Domain.` (`02_job_notification.png`); tapping it opened the chat at the stored line `Scheduled job: Open example.com and tell me its title\n\nThe example.com page title is Example Domain.` (`03_job_result_in_chat.png`); DB result `delivered=1 notified=1`.
- Force-stop: while force-stopped, the overdue job did not run (PID none, no result). After reopening the app, the overdue job ran, delivered its result and posted its notification; this is Android's force-stop behavior (force-stop prevents background work until the app is opened again), and the job survived in SQLite/WorkManager (`04_force_stop_result_line.png`).
- Reboot: job `in 1 minute` scheduled at 09:14:41; emulator rebooted cleanly; boot completed 09:15:15; log `FixerJob: BOOT reschedule check active=1`, `FixerJob: BOOT rescheduled job id=5 delayMs=7098`; job ran at 09:15:39 (`JOB START id=5`, `JOB DONE id=5 resultId=5`); notification shade shows `Fixer: Open example.com and tell me its title after a reboot` / `The example.com page title is Example Domain.` (`05_reboot_job_notification.png`).
- Scheduled list at 390 wide: two jobs scheduled through chat (`in 20 minutes`, `every day 08:00`); list showed the newer daily job at top with `Runs next: Fri Dec 25, 08:00. Repeats every 1440 minutes.`, the older one below (`06_scheduled_list.png`); tapped Cancel on the older one: row removed, status `Cancelled: Check example.com and tell me its title`, DB `active=0` for job 6 while job 7 stayed `active=1` (`07_scheduled_after_cancel.png`).
- Abliterated refusal: with a custom endpoint set and Abliterated mode on, asking to schedule a job gave `✗ schedule_job ...` and `Not scheduled: Abliterated mode never schedules a job and never writes one.` (`08_abliterated_refusal.png`); DB scheduled_jobs count stayed 7, no new row.
- Shared screenshot read live by the real Gemini model (`gemini-3.5-flash-lite`, HTTP 200, 5710 ms): screenshot of Android's Network & internet page shared from another app; answer: `The image shows the "Network & internet" settings screen on an Android device. It lists options including Internet (connected to AndroidWifi), SIMs (T-Mobile), Airplane mode (off), Hotspot & tethering (off), Data Saver (off), VPN (None), Private DNS (Automatic), and Adaptive connectivity (on).` (`09_shared_screenshot_answer.png`).
- Shared 2-page PDF read live: `fixer_proof.pdf` rendered as 2 pages (`[Attached: fixer_proof.pdf page 1, fixer_proof.pdf page 2]`); Gemini (HTTP 200, 2005 ms) answered: `The PDF has two pages. Page one states: "Fixer PDF proof page one. Project code name: Cedar Harbor. The meeting is at 14:30 in room 7." Page two states: "Page two: approval code is Maple-42."` (`10_shared_pdf_answer.png`).
- Shared link: `https://example.com` shared as text came in as `[Attached: shared link]`; Gemini called `open_url` and answered with the real page title and text (`11_shared_link_answer.png`).
- Proof note: the helper app used to share files with a proper `content://` URI grant is local test tooling only and was not committed; the release APK has no helper or test code.

### Tests, build and release
- 96 unit tests pass, 0 failed: existing 74 (AgentParserTest 7, EndpointsTest 6, MemoryTest 10, PalettesTest 2, SessionStoreTest 5, TeamTest 7, ToolsTest 12, VoicePhoneTest 17, WebToolsTest 8) plus 22 new in `JobsShareTest` (time parsing, schedule/list/cancel and 5-job cap, background blocked tools/caps, brief/two-sentence result, notification denied wording, attachment type/caps/sample size/prompt decisions, vision endpoint filtering).
- GitHub Actions "Android build" run 51556238136 green on main commit `85b3450e31c7b4adb45a480dcda8a8d3cb6c80fc`; tag `v0.8.0` -> `85b3450`; release `Fixer 0.8.0` (id 495896661).
- Release APK from the public link: 3,582,050 bytes, SHA-256 `09668cb4f3ad51626b40374e334886689bb72ba6c5df831803b4f39877b8f606`, content type `application/vnd.android.package-archive`; package `com.corbin.pocketagent`, versionCode 8, versionName 0.8.0, label `Fixer`; permissions INTERNET, POST_NOTIFICATIONS, RECORD_AUDIO, RECEIVE_BOOT_COMPLETED, WAKE_LOCK.
- Signing cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same as v0.5.0-v0.7.0).
- Secret scans: release APK dex has 0 `10.0.2.2`, 0 `FIXER_MOCK`, 0 `DebugRecognition`, 0 `sharehelper`, 0 `mock_server`, 0 `AIza...`; both built-in keys present once and match v0.7.0 (values never printed); manifest `usesCleartextTraffic=false`, share target and `BootReceiver` present; main repo tree 64 files has 0 actual key hits, no `test_harness`, `screenshots`, `sync.yml` or share helper.

### Regression checks on the official release APK (real built-in keys)
- Live answer: `Say hello to Corbin in one short line.` -> `Hello, Corbin!`; Google TTS spoke it (`tts ready lang=ok`, `speak len=14 result=0`) (`12_release_live_answer.png`).
- Web hands: `Open example.com and tell me the title.` -> `open_url` returned `Title: Example Domain`; final `The title of example.com is "Example Domain".` (`13_release_web_hands.png`).
- Memory + restart: `Remember that my favorite editor is Neovim.` saved `Corbin's favorite editor is Neovim.`; force-stop + reopen restored the full chat (`14_release_restart_chat.png`); recall answered `Your favorite editor is Neovim.`.
- Share target on release: screenshot shared from the helper app came in as `[Attached: shared_screenshot.png]`; real Gemini answered about Network & internet / AndroidWifi / T-Mobile (`15_release_shared_screenshot.png`).
- Ask, notify, phone hands and team flows were not re-run live on v0.8.0; existing 74 unit tests (including VoicePhoneTest, TeamTest, ToolsTest) still pass and those code paths were not changed except for the background-tool block and small readInbox wait improvement.

### Screenshots (screenshots/v080/)
`01_schedule_created.png`, `02_job_notification.png`, `03_job_result_in_chat.png`, `04_force_stop_result_line.png`, `05_reboot_job_notification.png`, `06_scheduled_list.png`, `07_scheduled_after_cancel.png`, `08_abliterated_refusal.png`, `09_shared_screenshot_answer.png`, `10_shared_pdf_answer.png`, `11_shared_link_answer.png`, `12_release_live_answer.png`, `13_release_web_hands.png`, `14_release_restart_chat.png`, `15_release_shared_screenshot.png`.

## 0.7.0 - 2026-12-24

Voice in, voice out, and phone hands behind one switch. Plus the owed install audit.

### Voice in (hold-to-talk)
- Mic button in the input row. Hold it, speak, release: the recognized words become the message and send. Uses Android `SpeechRecognizer` on the device; no cloud key.
- Live listening state: button says `Listening`, status line says `Listening... release to send.` and shows partial words. Plain error line if speech is not available, nothing is heard, or the mic is denied; typing works as before.
- `RECORD_AUDIO` is asked on the first tap, in one plain line (`Fixer needs the microphone to hear you. Allow it in the Android prompt.`). If denied, the status says `Microphone permission is off. Fixer still works with typing.`
- Emulator proof note: the headless emulator has no microphone. Screenshot `04_mic_listening.png` is the real system `SpeechRecognizer` listening state; it returned error 7 (`SPEECH_TIMEOUT`) because no audio exists. For the spoken-message screenshot only, the debug test build (with the local mock model) supplies the phrase through a debug-only test hook. Release builds skip that branch and always use `SpeechRecognizer` and the phone mic.

### Voice out (TextToSpeech)
- Reads each final answer aloud with Android `TextToSpeech` (Google TTS engine on the emulator: `tts ready lang=ok`, `speak len=... result=0`).
- Short answers only: first two sentences, then `The rest is in the chat.` Long single sentences are cut at a word boundary with the same line. Markdown is stripped before speaking.
- Speaker toggle in the top bar: `Voice on` / `Voice off`, saved in `pocket_voice` prefs and remembered across restarts (verified: off -> force-stop -> reopen still off).
- Speech stops when the mic is tapped or a new message is sent. Only final answers speak: no tool noise, step lines, helper chatter or errors.

### Phone hands (screen control)
- New `PhoneAccessibilityService` with `android:canPerformGestures="true"`, `android:canRetrieveWindowContent="true"`, `flagReportViewIds|flagRetrieveInteractiveWindows`, permission `BIND_ACCESSIBILITY_SERVICE`.
- Tools: `read_screen`, `tap_text(text)`, `tap_xy(x, y)`, `swipe(direction)`, `back`, `home`, `recents`, `open_app(name)`.
- OFF until Corbin turns on `Fixer Screen Control` in Settings > Accessibility. The app never enables it silently. When a phone task runs while it is off, Fixer says one plain line and shows a card with `Open Accessibility settings` that opens the exact `Settings.ACTION_ACCESSIBILITY_SETTINGS` page. Settings screen also shows ON/OFF status and the same button.
- Every tap/swipe/global action is checked: it reads the screen again (with one extra settle read for slow transitions) and reports what really changed. A tap that changes nothing is an error result that starts with `Nothing changed`, never done (live emulator proof: tapping the Settings title returned `Nothing changed`).
- Hard stop: big red `STOP` button visible while a phone job works; tapping it halts screen control and cancels the job (`Stopped by STOP.`). Each phone job has a 60 second cap (`PhoneSession`); later phone calls in the same job get `Error: phone job time cap reached (60 seconds).`
- Sensitive screens: if any visible text or field looks like password, passcode, PIN, card number, CVV/CVC, security code, bank/banking, payment or similar, the service refuses and the session halts with `Error: This screen looks like a password or payment screen. Fixer will not touch it.` Phone tools write nothing to memory, files, notes or tasks, in either mode (Abliterated unit-tested; no writes).
- Prompt updated so the model knows the phone tools, the off rule, the `Nothing changed` rule, the sensitive-screen stop rule, and the 60 s/STOP cap.

### Live emulator proofs (390x844, emulator API 35 google_apis)
- Mic permission asked on first tap (`03_mic_permission.png`); real system `SpeechRecognizer` listening state (`04_mic_listening.png`).
- Debug build + local mock model: spoken phrase `What is two plus two?` sent from hold-to-talk, answered `Four. Two plus two is four. This third sentence should only be in the chat.`; real Google TTS spoke it (status `Speaking answer aloud...`, log `speak len=52 result=0`) (`05_spoken_message_read_aloud.png`, `05a_spoken_message_answered.png`).
- Speaker off/on and restart persistence (`01_speaker_off.png`, `02_speaker_on.png`, `13_speaker_off_after_restart.png`).
- Screen control off: tool returned `Error: Screen control is off...`, card line + `Open Accessibility settings` button shown (`06_phone_off_line_and_button.png`); button opened `com.android.settings/.Settings$AccessibilitySettingsActivity` (`07_accessibility_settings_page.png`); user enabled `Fixer Screen Control` via the Android confirmation dialog (`08_accessibility_detail.png`); app did not enable it silently (`enabled_accessibility_services` stayed null until Allow).
- Real `open_app(Settings)` + `read_screen`: `RESULT: App: com.android.settings | Screen text (16 elements): - "Profile picture..." ... - "Network & internet" ...` (`09_read_screen_settings.png`).
- Real `tap_text("Network & internet")`: `Tapped "Network & internet". The screen changed. Now showing: App: com.android.settings. Visible text: Network & internet | Navigate up | Internet | AndroidWifi | SIMs | Hotspot & tethering | Data Saver | Off | VPN | None`; Settings showed the Network & internet page (`10_tap_text_changed_screen.png`, `10b_settings_after_tap_network.png`).
- Real nothing-changed check: `tap_text("Settings")` on the Settings title returned `Nothing changed. I tapped "Settings", but the screen is the same...` with `ok=false`.
- STOP during a phone job: STOP visible while the job waited on the model (`11_stop_button_during_job.png`); tapped STOP, job cancelled, chat showed `Stopped by STOP.` and STOP disappeared.

### Install audit (owed from v0.6.0) and v0.7.0 over v0.6.0
- v0.5.0 -> v0.6.0: v0.5.0 installed and opened; live job `Remember that my install audit word is cedar` saved fact `Corbin's install audit word is "cedar"` (DB facts 1, tasks 1 done, messages 2). `adb install -r` v0.6.0 returned `Success`; v0.6.0 opened (versionCode 6 / 0.6.0), restored the chat and kept the same fact/tasks/messages in `fixer_memory.db`. Both keys are inside v0.5.0 and v0.6.0 (`gemini_exact 1`, `nvidia_exact 1`), same cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9`.
- v0.6.0 -> v0.7.0 official APK: v0.6.0 opened with the cedar chat restored; `adb install -r` v0.7.0 returned `Success`; v0.7.0 opened (versionCode 7 / 0.7.0), restored the cedar chat, and `fixer_memory.db` still had facts `[Corbin's install audit word is "cedar"]`, task 1 done, messages 2 (`18_audit_v070_over_v060_memory_kept.png`). Same cert as v0.5.0/v0.6.0; both keys exact inside v0.7.0.
- Secret scans: v0.7.0 APK dex has 0 `10.0.2.2`, 0 `FIXER_MOCK`, 0 `DebugRecognitionService`, 0 `AIza...`; built-in keys exact match v0.5.0 (values never printed); `usesCleartextTraffic=false`; repo main tree (57 files) has 0 actual key hits, 0 key-pattern hits, no `test_harness`, `mock_server.py`, `sync.yml` or debug recognizer.

### Regression checks on the rebuilt release APK (real built-in keys)
- Live answer: `Say hello to Corbin in one short line.` -> Gemini `gemini-3.5-flash-lite` HTTP 200, 5119 ms, `Hello, Corbin!`; Google TTS spoke it (`tts ready lang=ok`, `speak len=14 result=0`) (`14_release_live_answer.png`).
- Web hands: `Open example.com and tell me the title.` -> `open_url` returned `Title: Example Domain`; final `The page title for example.com is "Example Domain".` (`15_release_web_hands.png`).
- Memory/tasks/restart: `Remember that my favorite editor is Neovim.` fell back from Gemini 503 to NVIDIA `qwen/qwen4-35b-a3b` HTTP 200, fact saved `Corbin's favorite editor is Neovim.`; force-stop + reopen restored the full chat (`16_release_restart_chat.png`); `What is my favorite editor` answered `Your favorite editor is Neovim.` (Gemini 200, 1690 ms; `17_release_memory_recall.png`).
- Existing 57 unit tests still pass; new `VoicePhoneTest` adds 17 tests.

### Tests, build and release
- 74 unit tests pass, 0 failed: AgentParserTest 7, EndpointsTest 6, MemoryTest 10, PalettesTest 2, SessionStoreTest 5, TeamTest 7, ToolsTest 12, VoicePhoneTest 17, WebToolsTest 8.
- GitHub Actions "Android build" run 51544571991 green on main commit `ec00d32b4beb6609398bcf91297508d229a145f9`; tag `v0.7.0` -> `ec00d32`.
- Release APK from the public link: 3,262,247 bytes, SHA-256 `bd904d6576a0cb2a727a9dda55da0b9f426ac6358264f0c7a23324c558927595`, content type `application/vnd.android.package-archive`; package `com.corbin.pocketagent`, versionCode 7, versionName 0.7.0, label `Fixer`; permissions include `RECORD_AUDIO`.
- Signing cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same as v0.5.0/v0.6.0).

### Screenshots (screenshots/v070/)
`01_speaker_off.png`, `02_speaker_on.png`, `03_mic_permission.png`, `04_mic_listening.png`, `05_spoken_message_read_aloud.png`, `05a_spoken_message_answered.png`, `06_phone_off_line_and_button.png`, `07_accessibility_settings_page.png`, `08_accessibility_detail.png`, `09_read_screen_settings.png`, `10_tap_text_changed_screen.png`, `10b_settings_after_tap_network.png`, `11_stop_button_during_job.png`, `13_speaker_off_after_restart.png`, `14_release_live_answer.png`, `15_release_web_hands.png`, `16_release_restart_chat.png`, `17_release_memory_recall.png`, `18_audit_v070_over_v060_memory_kept.png`.

## 0.6.0 - 2026-12-24

Closes the v0.5.0 unverified list and adds agent-to-agent handoff.

### Web tools proven live on the emulator (390x844, release APK, built-in keys)
- Long page: Gutenberg Moby Dick text (`pg2701.txt`, 333,187 px): `scroll {"direction":"down"}` returned `Scrolled down. Page position 1446 of 333187 px.` and again `2892 of 333187 px.`; `describe_screen` returned URL/title/text; `wait_for {"text":"Call me Ishmael"}` returned `Found text "Call me Ishmael" on the page.`; `go_back` returned `Went back. Page: https://example.com/ (Example Domain).`
- Sign-in persistence: job 1 signed in on `the-internet.herokuapp.com/login` (`tomsmith`), clicked Login and read `/secure` ("You logged into a secure area!"). Job 2 opened `/secure` with no login and read "Logged in as tomsmith".
- Browser keyboard: job opened `httpbin.org/forms/post`; tapping the Customer name field opened the AOSP keyboard (`mInputShown=true`, `mIsInputViewShown=true`). URL bar stays at the top `[24,82][551,118]` and the form is visible above the keyboard; nothing is hidden behind it.
- Incognito: Abliterated web job on a debug build with a local OpenAI-compatible mock endpoint. Logs: `incognito browser: cookies refused, storage/cache/form data off`; httpbin `/cookies` returned `{"cookies": {}}`; `remember` returned `Not saved: incognito mode writes nothing to memory.`; `write_file` went to the temporary incognito folder. Leaving the mode wiped the temporary folder (directory gone), the documents folder held only `profileInstalled`, `fixer_memory.db` had facts 0 / tasks 0 / messages 0 / notes 0, and the WebView Cookies table had 0 rows; wipe log `httpbin cookie after=null`. Fixed a real gap found by this test: switching back to Normal now wipes the incognito temp folder and browser session at once, not only when the app closes.
- `upload_file(path, field)`: sets a file written by `write_file` on a file input (works for hidden inputs too, by building a `File` and `DataTransfer` in page JS, then firing input/change). Live job on `the-internet.herokuapp.com/upload`: `upload_file {"path":"resume.txt","field":"file-upload"}` returned `Set resume.txt (22 bytes) on name="file" id="file-upload" type=file.`; after `click Upload`, `read_page` showed `File Uploaded! resume.txt`. That run fell back from Gemini HTTP 503 (high demand) to NVIDIA `qwen/qwen4-35b-a3b` HTTP 200 and finished.

### Agent team: handoff between agents
- New tools: `spawn_agent(name, brief)` starts a named helper with its own chat loop, inbox and tools; `send_message(agent, text)` and `read_inbox(wait_ms)` pass messages both ways; `main` is the main agent.
- A helper shares the model, web tools, memory and file tools. When it finishes, its result arrives in the main inbox. The chat shows one short line per helper (`helper <name>: <brief>` then `helper <name> done: <line>` or `failed: <line>`), not the helper transcript.
- Abliterated helpers stay in memory only: no facts, tasks, messages, notes or lasting files.
- Guardrails: depth max 2 levels (main -> helper -> sub-helper); helper step cap 6; helper time cap 90 s; helper exception, step cap or time cap marks the helper task `failed` with a plain reason, sends "Carry on without it" to main, and main continues.
- `ModelClient` now uses cancellable OkHttp calls so the time cap can stop a stuck model call; `BrowserBridge` serializes browser commands with a mutex when helpers share one browser.
- Live job "check example.com and httpbin.org/html, tell me the title of each": main called `spawn_agent helper_example`, `spawn_agent helper_httpbin`, `read_inbox` twice; helpers each called `open_url`; `MSG helper_example -> main` and `MSG helper_httpbin -> main` logged; final answer listed "Example Domain" and "https://httpbin.org/html".
- Live dead-helper proof (debug build + scripted mock endpoint): helper `capped` hit its step cap -> chat line `helper capped failed: hit its step cap of 6 steps before finishing`, helper task row `failed` with that reason, main inbox got "Carry on without it", main task `done`, final reply carried on.
- Live helper failure on a bad domain: helper2 got `net::ERR_NAME_NOT_RESOLVED`, reported it, main still gave the example.com title and the failure reason.

### Regression checks on the emulator (release APK, real keys)
- Live answer: "Say hello to Corbin in one short line." -> Gemini `gemini-3.5-flash-lite` HTTP 200, 4044 ms, answer "Hello, Corbin! I'm Fixer, ready to help you get things done."
- httpbin form job submitted; `/post` showed `custname: Corbin` and `comments: Fixer regression`.
- Memory: "Remember that my favorite editor is Neovim." saved fact "Favorite editor: Neovim"; separate job "What is my favorite editor?" answered "Your favorite editor is Neovim." (one Gemini call, 4577 ms).
- Tasks after restart: `am force-stop` + reopen showed "1 task still open: Remember that my favorite editor is Ne..." with Continue and restored chat.
- Files/share/notify/ask: `write_file` + `share_file` opened the Android share sheet (`ChooserActivityLauncher`); `notify` posted "Fixer test / Notify works." on channel `fixer`; `ask` card took "green" and answered "Your favorite color is green."
- Normal dark black-blue screenshot and Abliterated dark red screenshot at 390x844; Fixer title, insets and keyboard verified.

### Tests, build and audit
- 57 unit tests pass (new: `TeamTest` 7; `WebToolsTest` now 8 with upload tests): AgentParserTest 7, EndpointsTest 6, MemoryTest 10, PalettesTest 2, SessionStoreTest 5, TeamTest 7, ToolsTest 12, WebToolsTest 8.
- GitHub Actions "Android build" run 51535792072 green on commit `0b88844` (main after sync): tag `v0.6.0`, release asset attached.
- Release APK from the public link: 3,228,223 bytes, SHA-256 `4617958bf1b096c409298616bc637b0028abe020855bd3222882038453385220`; package `com.corbin.pocketagent`, versionCode 6, versionName 0.6.0, label "Fixer".
- Signing cert SHA-256 `dfc2e79da5669ca59dfb7993b27d0d624703703841359d7e1995145856012eb9` (same as v0.5.0). Both built-in keys present and match v0.5.0; repo snapshot secret scan clean; `usesCleartextTraffic=false`; mock URL absent from release APK.

## 0.5.0 - 2026-12-24

Web hands, plus a live model check with the built-in keys.

### Web tools (the in-app browser now does the job)
The agent drives one real WebView through tools, one call at a time:

- `open_url(url)`: opens a page in the in-app browser. Returns URL, title and visible text.
- `read_page()`: returns visible text (cut at 3200 chars), links, form fields with label / name / id / type / value, and buttons.
- `click(target)`: clicks a link or button by visible text, id, name, or a close match. If a new page loads, returns its URL and title.
- `type_into(field, text)`: types into an input or textarea by label, name, id or placeholder using the real value setter and input/change events.
- `scroll(direction)`: `down`, `up`, `top` or `bottom`.
- `wait_for(text)` or `wait_for(ms)`: waits up to 10 seconds for text, or waits 0-10 seconds.
- `go_back()`: goes back in the browser history.
- `describe_screen()`: read_page plus URL and title ("a screenshot in words").
- `open_url(url)` on a domain without a scheme adds `https://`.

Rules: every tool returns a short plain text result; a failure starts with `Error:` and says why; every tool has a timeout (20-35 s for page loads, 10-20 s for commands, 10 s for text waits). The web view sits on its own screen with the same edge-to-edge insets and colours as the rest of the app; it never covers the chat. Page content goes to memory only if the model calls `remember()` itself.

Cookies live in the app's own WebView store so a sign-in can persist in Normal mode. In Abliterated (incognito) mode cookies, cache, DOM storage, database, saved form data and WebStorage are off or cleared when the session ends.

### Built-in models
- Gemini default changed from `gemini-2.5-flash` to `gemini-3.5-flash-lite`. On 2026-12-24 `gemini-2.5-flash` returned HTTP 404: "This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features and improvements."
- NVIDIA fallback model changed from `meta/llama-3.3-70b-instruct` to `qwen/qwen4-35b-a3b`. On 2026-12-24 the old model returned HTTP 410 Gone ("reached its end of life on 2026-08-26").
- Normal mode now tries every built-in endpoint in order: Gemini first, then NVIDIA. A failure on one (for example Gemini `MALFORMED_FUNCTION_CALL`) falls through to the next, and the provider used is logged.
- The system prompt now tells the model to reply in plain text JSON and not use native function calling; without that line Gemini 3.5 Flash Lite answered tool tasks with finish reason `MALFORMED_FUNCTION_CALL`.
- Model log line (no secrets): `provider=... model=... http=... ms=... request=...`.

### Agent loop and tools
- Tool results are logged with their first 360 chars (`FixerTool: RESULT: ...`), so a page read is visible in logcat.
- `click` after a page load returns the new URL and title only, so the model calls `read_page` to read the result.
- Step limit raised from 8 to 12. The browser closes when the job finishes, so the chat with the step list is shown.

### Live model proof (release APK, real built-in keys, emulator)
- `Say hello to Corbin in one short line.` with the v0.5.0 release APK: provider `gemini`, model `gemini-3.5-flash-lite`, HTTP 200, 1806 ms, answer "Hello, Corbin!".
- Fallback also shown live: Gemini returned `MALFORMED_FUNCTION_CALL` on one turn, then provider `nvidia`, model `qwen/qwen4-35b-a3b` answered HTTP 200 in 14,806 ms and completed the task.
- Full httpbin form job run from one chat message with the real model (6 tool calls in order: `open_url`, `read_page`, `type_into custname`, `type_into comments`, `click "Submit order"`, `read_page`), final answer showed `"custname": "Corbin"` and `"comments": "Fixer test"` from the returned page.

### Tests and build
- 48 unit tests pass (new: `WebToolsTest` 6 tests; `EndpointsTest` now 6). Release APK built by GitHub Actions, tag `v0.5.0`, versionCode 5, versionName 0.5.0, same signing key as 0.2.0-0.4.0.

## 0.4.0 - 2026-12-24

Memory, tasks, files, notify and ask cards.

- SQLite memory (`fixer_memory.db`): `remember`, `recall`, facts and open tasks injected into the prompt.
- Tasks saved as open before the model call and shown after a restart with a Continue button.
- `write_file`, `list_files`, `share_file` (FileProvider share sheet), Attach button and `attach_files` (text and images).
- `notify(title, text)` on the "Fixer" channel, asks POST_NOTIFICATIONS on first use.
- `ask(text)` question card that waits for Corbin's answer.
- Incognito writes nothing to memory or files; temp files wiped on leaving.
- "What I remember" screen in Settings.

## 0.3.0 - 2026-12-24

- Renamed to Fixer (label, header, settings, browser); package id unchanged.
- Edge-to-edge insets on every screen; input row rises above the keyboard.
- Tidy chat input row.

## 0.2.0 - 2026-12-24

- Built-in model keys injected at build time; Normal mode works with no setup.
- Normal (black-blue) and Abliterated (dark red, incognito) modes with a colour fade.
- Custom OpenAI-compatible endpoint in Settings for Abliterated mode.
- In-app browser in Abliterated mode turns off cache, cookies and storage.

## 0.1.0 - 2026-12-24

- First Android app: chat screen, agent loop, `open_url`, Gemini + NVIDIA calls, GitHub Actions build with a stable CI signing key.
