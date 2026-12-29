'use strict';
// "What's new" after an update (piece 26). Notes are bundled with the app, so the card
// works with no network. It is shown once per version, Normal mode only.

const fs = require('node:fs');
const path = require('node:path');

const NOTES = {
  '0.66.0': [
    "Teach by recording is here. Click Record in chat, do a job once with Rook watching, then click Stop and save. Rook writes each action as a step with the tool, its inputs, what it gave back and one plain line in Rook's words. Save it with a name and one-line description in the bot and channel where you recorded it.",
    "Routines shows every saved routine for the current bot and channel. Read every step, edit inputs such as a file name, address or number, delete a step, reorder steps, or mark an input as asked-for at run time. The screen says plainly that a recorded routine is a fixed list of steps with fixed inputs and does not understand the job. A routine made in one channel is not offered in another. Replay runs the steps in order with plain lines like step 2 of 5: opening the file. Payments, sends, deletes, posts, uploads, writes, commands and anything that changes the world always stop and need a fresh approval on replay; a failed step or missing asked-for value stops with a plain line.",
    "Routines use the same storage and sync as memory, with a new routines sync kind. memory.json schema 20 adds taughtRoutines. Desktop 0.66.0, phone 1.82.0 (versionCode 107)."
  ],
  '0.65.0': [
    "Channels are here: named places for one subject such as Rook build, Court case or Finances. Each channel has its own chats, its own memory, its own about text and its own drafted cards, follow-ups, alarms and scheduled runs. Nothing from one channel shows in another.",
    "Click the channel name in the top bar to open the list, or find any channel in the command palette. Recent channels come first. Create a channel and add a short about text; the bot always sees that text in this channel, and the screen says plainly that a bot sees only this channel's chats and memory.",
    "The same bots work in every channel, but one bot in Court case cannot see Finances memory. Existing chats move into the default channel Main with their ids and history kept. Abliterated mode keeps channels off, reads and writes nothing, and deletes its temp files as before. Channels stay on this device; sync carries only Main for now. memory.json schema 19 adds channels and channelId on scoped rows. Desktop 0.65.0, phone 1.81.0 (versionCode 106)."
  ],
  '0.62.0': [
    "Rook knows every machine it runs on: this laptop, this phone and paired copies. Each entry shows the name you set, the platform, the app version, when it was last seen and whether it can run a long job. A machine appears only after a real heartbeat; a machine that is away shows Not reachable and is not offered for work.",
    "Every job now carries its machine: this device, a chosen machine, or auto. Auto sends work that needs local files or a long run to a reachable laptop and keeps quick work here, and says the real reason in one plain line. The job card shows which machine is doing it small and plain.",
    "If the chosen machine goes away during a job, the job stops with a plain line and Retry here or Retry there. It never runs twice on two machines. You can ask which machine this is on and Rook answers from the real job record in one line.",
    "Rename or remove a machine in Settings > Machines. Renames and removals sync newest-wins and a removed machine does not come back. Removing only removes the entry; files and data on that machine stay where they are. Passwords and keys never leave the machine they were entered on. memory.json schema 17 adds machines and keeps old fields; old jobs get this laptop as their machine. Desktop 0.62.0, phone 1.78.0 (versionCode 103)."
  ],
  '0.61.0': [
    "Draft cards you can read and send arrive in the chat. When Rook writes an email, a Slack message or a calendar event, it shows a cream card with a navy outline in the message flow: the kind, the real recipient, channel or time, the subject when there is one, and the full body in a readable box. Edit, Send and Discard sit on the card; Edit changes the body in place and those words are what get sent.",
    "Nothing goes out without a tap. A direct send tool call from the model becomes a waiting draft card and says plainly that it waits for your tap. Send makes the real call and turns the card into a plain receipt line like sent to someone at 5:12; a real error shows in plain words with Retry. Discard greys the card and never sends. Always allow still works for other actions and never auto-confirms a draft card.",
    "A key or password request opens a locked secret card with a masked field. The value is never written to chat, history or logs; it goes in the Vault and only a masked hint like ends in 4f2a is kept. Cards survive reload and restart with the same text, and waiting, sent and discarded cards sync newest-wins without sending from the other device. memory.json schema 16 adds draftCards and keeps every old field. Desktop 0.61.0, phone 1.77.0 (versionCode 102)."
  ],
  '0.60.0': [
    "Each bot can have its own model allowlist and provider allowlist. Options > Bots shows checkboxes for every model and provider on this device, with Select all, None and Use global list. An empty list uses the global default list and the screen says so plainly. A bot with no models allowed warns plainly and stops before any model call.",
    "Rook checks the allowlist before every model call. A blocked model is never called: the bot uses the first allowed model and says one plain line in chat, for example Two is not allowed to use that model, so I used the fast one. If nothing is allowed it stops with a plain message and claims no work. Providers can be locked down the same way. A saved model that is no longer on this device is dropped with a plain note instead of a crash.",
    "Coworkers, group chats, team runs, handed-out pieces and the reviewer all run inside the bot's own allowlist, never a shared helper with more reach. Trigger, alarm and other unattended runs record a block in the job result instead of putting it on screen. Abliterated wins first: no allowlist opens a model Abliterated blocks. memory.json schema 15 gives every existing bot the empty list (global list) and keeps every old field. Desktop 0.60.0, phone 1.76.0 (versionCode 101)."
  ],
  '0.59.0': [
    "Connectors can hold more than one account now. Each connector keeps a list with a label, address or handle, when it was added, which account is default and whether this device is signed in. Slack, Microsoft Teams, X and GitHub each have their own list and default. Adding a second account never replaces or re-authorizes the first.",
    "When a task needs a connector with two or more accounts, Rook asks one short plain line first, such as Which GitHub account: work (work@example.com) or personal (me@example.com)? Say it up front with a phrase like use work or my work github and Rook does not ask again. The answer is remembered for that chat only. With one account Rook never asks. Results say their source account in plain words.",
    "Settings > Connections shows each connector with its accounts, Default marker, signed-in state, and Add account, Remove, Make default and Sign in buttons. Removing one account leaves the others signed in; removing the last turns that connector off. Account lists sync between devices, newest change wins, and a removed account stays removed. A signed-in session stays on the device that signed in, so the other device shows Not signed in with a one-tap Sign in.",
    "Abliterated mode hides account lists and remembers no choice. memory.json schema 14 migrates the old single account into a one-item list marked default and keeps every old field. A connector holds at most 8 accounts. Desktop 0.59.0, phone 1.75.0 (versionCode 100)."
  ],
  '0.58.0': [
    "Approval cards now have a third choice next to Approve and Deny: Always allow this. Tapping it approves this one and remembers that narrow kind of step for that bot, so harmless things you already said yes to stop asking.",
    "A rule is one bot, one tool and one scope when the tool has one, such as one folder or one calendar. The card shows the plain line before you tap: always allow Two to read files in Documents. Sending email or messages, posting, deleting, paying, spending, installing, changing settings, running commands and anything high risk are never remembered and always ask.",
    "Options has an Always allowed list for each bot, with Remove on each rule and Clear all. Removing a rule makes the bot ask again from the next step. Rules survive an app update and sync like other bot settings. Abliterated keeps no rules and shows none. The chat says what happened in plain words: Two can read Documents without asking now. Change that in Options. Desktop 0.58.0, phone 1.74.0 (versionCode 99)."
  ],
  '0.57.0': [
    "Bots are coworkers now. A bot can list the other bots Corbin owns with each one's state (Idle, Working, Waiting for you) and a short line of what it is doing, then read the last part of another bot's current or last run: its goal, what it found so far and its final answer. Read only: it never changes another bot's run and never starts a run in another bot's name.",
    "Privacy stays with Corbin. Only his bots are visible, hidden bots stay hidden, Abliterated mode never reads or writes, and each bot has a Coworkers switch in Options (on by default) that keeps it out of reach of the others. If the other bot is busy, asking once returns its current state right away with no waiting; if it is waiting for Corbin, the reply says so and does not answer for him.",
    "The chat talks like a person: Two is still checking the shop hours, it is on step 4; Three finished and found 12 shops, here is the short version. Never a raw tool name, a file path or JSON. Desktop 0.57.0, phone 1.73.0 (versionCode 98)."
  ],
  '0.56.0': [
    "Proactive follow-ups from real events only: a failed run or step limit, an approval still waiting after an hour, a draft you said yes to that was never sent, a missed reminder, or a task the bot said it could not finish. Never invented from nothing, never the same follow-up twice, and at most two open per bot.",
    "Each follow-up shows the bot's message, why it is there, when it started and the next step, with Do it, Not now and Drop. Not now snoozes for 15 minutes, 1 hour or tomorrow; Drop is permanent. Quiet hours are off by default, the daily limit is 3 across all bots, and Abliterated writes and shows nothing.",
    "A per-bot Follow-ups screen sits in each bot's settings and a combined list sits in Approvals. Do it closes the follow-up and the real result lands in chat as normal. Desktop 0.56.0, phone 1.72.0 (versionCode 97)."
  ],
  '0.55.0': [
    "Real phone proof now runs on a real Android 15 emulator in GitHub Actions. The manual phone-proof workflow installs the release APK, walks every screen with a scripted local model and saves one screenshot per screen at 1080x2340 (density 440). It fails if the emulator does not boot or a screen is missing.",
    "The real screen walk fixed small-phone layout problems in the What's new card, the composer above the keyboard, tap target sizes and low-contrast labels. Normal stays black-blue, Abliterated stays dark red and writes no sessions. Desktop 0.55.0, phone 1.71.0 (versionCode 96)."
  ],
  '0.54.0': [
    "Chat organization is here. Every chat has a title suggested from your first real message, and you can rename it from the header or long press. New chat starts a fresh session while the bot keeps its memory.",
    "Chats are grouped into Today, Yesterday, This week and Older, with bot avatar, title, last line, time and unread dot. Long press or the row menu to rename, pin, hide or delete; delete says plainly the bot's memory stays. Find in chat jumps to real matches, highlights them and shows the count.",
    "Bots live in sidebar sections (Daily, Work, Team, Bots) with pin, hide and order controls, live Working, Waiting for you or Idle lines, and app-level unread totals. Normal stays black-blue, Abliterated stays dark red and writes no sessions. Desktop 0.54.0, phone 1.70.0 (versionCode 95)."
  ],
  '0.53.0': [
    "A calmer messenger look. Chat bubbles read like messages with sender avatars, quiet timestamps, layered soft shadows and a clear working state. Image and file cards have real corners and shadow, the composer is a rounded bar with a shadow, and a jump-to-latest button appears when you scroll up.",
    "Bots open as a grouped contact list with search (Lead, Bots, Paused and Archived). Each bot has one options screen with section chips and plain one-line help for Model, Apps, Skills, Routines, Memory, Permissions, Vault and Advanced. Normal stays black-blue, Abliterated stays dark red, no pink. Desktop 0.53.0, phone 1.69.0 (versionCode 94)."
  ],
  '0.52.0': [
    "Teams are real now. Bots > Teams keeps saved teams of 2 to 6 bots with one lead, each bot's role, run rules and last runs. Create, rename, add or remove a bot, change the lead and delete a team; deleting a team never deletes the bots and the confirm card says so plainly. The lead takes the task first, breaks the goal into steps and hands them to the others.",
    "Team run rules: model per bot, apps each bot may touch, step limit per run, and send, pay and delete switches that always need an approval card in the Approval Inbox. A run shows short first-person progress lines, a failed bot is retried once then skipped with a plain line, and the run ends with one answer and a short who-did-what table. History keeps goal, result, table and cost or tokens when known. Team .rookpack files now carry lead and rules, secrets are refused the same way, and Abliterated keeps Teams off and writes nothing. Desktop 0.52.0, phone 1.68.0 (versionCode 93)."
  ],
  '0.51.0': [
    "The update prompt no longer keeps coming back. Rook waits for this copy to exit, installs into the same folder, and checks the result on the next launch. A failed install shows one plain reason and a Try again button, then stops asking on every launch. Skip, the 10 minute check throttle and the last checked time survive a restart. Settings > About shows your version, latest version, last checked and a manual Check for updates button. What's new shows once for each version. Desktop 0.51.0, phone 1.67.0 (versionCode 92)."
  ],
  '0.50.0': [
    "Marketplace is here. Open it from Bots or Settings to add any of eight ready bots (Researcher, Writer, Money tracker, Lead finder, Meeting notes, Code helper, Errand runner, Trip planner), share a bot as one pack file, or share a team of 2 to 6 bots with its name and handoff line. Packs carry only name, purpose, colour, prompt, skills, allowed tools, model choice and routine list; secrets, memory, chats, files and Vault entries are never included, and a key, token or password-shaped string refuses the pack and names the field. Import shows a preview card and adds nothing until Add; a name clash gets Rook 2. Abliterated mode keeps Marketplace off. No share link service is built, so the pack file is the handoff. Desktop 0.50.0, phone 1.66.0 (versionCode 91)."
  ],
  '0.49.0': [
    "Connect your own Slack workspace, Microsoft Teams and X account in Settings > Connections, then ask in plain words. Rook reads channels, threads, chats, home timelines and search results, and every send, reply, DM or post shows an approval card with the exact text (and character count for X) and waits for your tap. Slack triggers can start a bot run on a new message or a mention of you, not timed or automatic. Tokens stay encrypted; Abliterated mode keeps all three off and saves nothing. Desktop 0.49.0, phone 1.65.0 (versionCode 90)."
  ],
  '0.48.0': [
    "Rook no longer prints raw control markers or tool-call text in chat. OFFER_SKILL and other internal markers are stripped at the parse layer, and raw calls like make_image({...}) or run_command(...) are turned into real tool calls or removed. Step notes and thinking lines are cleaned the same way.",
    "Image requests now show a real image card with one plain line in Rook's voice, and a failed image shows one plain line saying it did not work. When a reply is a reusable step-by-step method, Rook offers a tappable Save as skill chip and long-press Save as skill action that opens the prefilled save dialog; never after normal chat and never in Abliterated mode. Desktop 0.48.0, phone 1.64.0 (versionCode 89)."
  ],
  '0.47.0': [
    "The What's new card always fits the window now. The title and Close stay pinned at the top, the release notes scroll inside the card with a visible scrollbar, and Full release stays pinned at the bottom. Long links and commit hashes wrap inside the card instead of widening it off screen. Close is at least a 44px tap target.",
    'The same shared constrained wrapper now bounds the update and update-failure card, the desktop approval window and the skill sheet, so a long message shrinks and scrolls its body while the action row stays reachable. The look and copy are unchanged, including Abliterated dark red. Desktop 0.47.0, phone 1.63.0 (versionCode 88).'
  ],
  '0.46.0': [
    'Video generation is real now. Ask in plain words for a short clip, like make me a 5 second video of a neon highway at night, or turn that picture into a video. Rook shows a video card in chat with the prompt, size, length, a progress line in its own voice, and the finished clip plays inline with Save to Library, Share and Open. No fake clips and no placeholder video.',
    'Video lives in Settings > Video. Paste a provider key and pick Google Gemini / Veo (predictLongRunning long-running operation) or an OpenAI-compatible video provider (POST /videos then poll GET /videos/{id}, Sora shape). Both shapes are real documented API calls. If no key is set, the card says no video provider set up with a button that opens Settings > Video. A key with no video access gets a plain refusal line, the card shows the provider max length, any real cost line, and one clip at a time per bot unless you raise the limit.',
    'Long clips use the durable run queue, so closing Rook does not lose the job: the clip finishes, lands in that bot\'s Library with prompt, length, date, provider and size, and can play, share or delete. Abliterated mode never calls a video provider and says so in plain words. Desktop memory.json schema 7 to 8 adds video job fields to the run queue; provider keys stay encrypted in video-settings.json. Desktop 0.46.0, phone 1.62.0 (versionCode 87).'
  ],
  '0.45.0': [
    'Bookings are real now. Rook fills a real booking or reservation form with your name, email, phone, date, time and party size from one My details set you fill in once in Settings. It stops at the final book or confirm step. The approval card shows the place, page address, date and time or item, every value Rook typed, and the exact price or deposit found on the page. If the page shows no price it says price not shown on this page; if it says no charge it says no charge. Deny cancels and Rook says plainly that it did not book.',
    'Payments stay in your hands. Save one Payment card in Settings; only the last 4 digits are shown back, and the number, expiry and CVC are encrypted like the Vault and never shown again. Rook fills a payment form only after a payment approval card that names the merchant, item, amount as the page shows it, and total with tax and fees when shown. The Approve payment button needs a fresh tap for every payment, never remembered or auto-approved. With no card saved the card says no payment card saved and leaves the page open for you. Card values never appear in chat, run notes, approval text, action logs, screenshots or exports; the log reads filled payment details (hidden). Refund, subscription, renew or recurring wording adds a plain warning line. Abliterated mode never reads, fills or stores a card.',
    'Bookings lists what Rook booked with place, date and time, what, status booked or cancelled, and a page link, plus Cancel this booking which opens the page and lets Rook cancel it or hands over to you. Payments lists merchant, amount, date, last 4 digits of the card used and status, with real data only and a plain empty state. Desktop 0.45.0, phone 1.61.0 (versionCode 86).',
  ],
  '0.44.0': [
    'The Vault is finished. Each bot has its own saved logins and keys, added by hand or offered after you sign in on a page. The list stays masked: name, site, username and last used, never the secret. Copying a secret to the clipboard needs your confirm and clears after 30 seconds. Secrets never appear in chat, run notes, action logs, logs or proof screenshots.',
    'The Vault is locked by default and unlocks with a PIN of 6 or more digits that you set. Rook stores only a salted PBKDF2 hash, never the PIN. After 5 wrong tries the Vault locks for one minute. Lock now locks it at once, and it locks again when the app is hidden or closes. Abliterated mode never unlocks or stores anything.',
    'A bot with Vault permission fills a login form on a real page from a saved entry and presses sign in. The step reads like a person says it: signing in to Namecheap as corbin@example.com. The Approval inbox shows a Vault use: saved login on a page line before any secret is used, and the permission gate covers Vault use. If no entry exists Rook says so plainly and offers the sign-in handoff.',
    'The 1Password handoff card is honest: paste a 1Password secret reference or a service account token and Rook calls 1Password\'s own API to read that one item at use time. The item\'s secret is never stored. With no credential the card says so plainly and does nothing else. Export writes an encrypted file with your PIN and import reads it back; plain JSON export is refused with a clear line. Desktop 0.44.0, phone 1.60.0 (versionCode 85).',
  ],
  '0.43.0': [
    'Rook can use a real web page for you and stops before anything goes out. On the browser card it clicks a link or button, types into a field, chooses a dropdown option, ticks a checkbox, scrolls, goes back, reads what is on screen now including after a click, waits for something to appear, and takes a fresh screenshot it can look at when the model has vision.',
    'Elements are found honestly by visible label text, aria label, placeholder, name, id, or CSS selector, in that order. When a label matches nothing or more than one thing, Rook says plainly it could not find the box or found more than one and reads the page again. It never clicks a guessed spot on the page.',
    'The stop line holds: submitting a form, sending a message or email, buying anything, entering a payment page, deleting data, signing in with a saved login, and any button whose text suggests one of those (pay, buy, submit, send, order, book, confirm, delete, unsubscribe, post) wait for your yes in the Approval inbox. The card lists the page title, address, the button and every value Rook typed. Deny cancels it and Rook says so. If a page asks for a sign-in, Rook asks you to take over on the browser card (i need you to sign in, i\'ll wait), keeps it open and carries on after you are done. Rook never solves a CAPTCHA, respects the browser permission gate, and keeps the exact action log for every run. Phone 1.59.0 (versionCode 84) has the same actions and the same words.'
  ],
  '0.42.0': [
    'Rook reads what you send it, and keeps what it makes. Send a picture, PDF, Word doc, text file, voice note or video in chat on phone or desktop. Each file shows as a small card with a picture thumbnail or a name and size, never a path or JSON.',
    'Pictures go to a vision model and Rook answers from what it sees. Phone camera photos are downscaled to a 1280 long edge before upload. If this bot uses a model with no vision, Rook says plainly this bot\'s model can\'t look at pictures and offers a one-tap switch to a vision model. PDFs and documents are read locally from their real text layer: PDF, docx, txt, md, csv, json and html. A scanned PDF renders its first pages to pictures when the model has vision, and otherwise says which pages could not be read. Rook shows the page count and how much it read, and never invents content.',
    'Voice notes and video are honest: no transcription provider is wired yet, so Rook says i can\'t hear voice notes yet, names the saved key for a transcription provider that would enable it, and keeps the file in the bot\'s Library. Video is never watched. Every sent and made file lands in that bot\'s Library with name, size, date, chat and turn, preview for images, text and PDFs, open, save or share, and delete with a plain confirm. The shared Library view and each bot\'s own list both work. Phone 1.58.0 (versionCode 83) has the same words.'
  ],
  '0.41.0': [
    'Alarms, reminders, timers and bot wake-ups really ring now. Tell Rook in plain words: wake me at 7, wake me at 6:30 tomorrow, remind me to call Mike at 3, in 20 minutes remind me the oven is on, every weekday at 8, every Monday at 9 tell me the week\'s leads, or set a 20 minute timer. If a bare hour is ambiguous, Rook asks one short question: did you mean 7:00 am or 7:00 pm?',
    'A real ring: desktop shows a full-window alarm card on top of everything with sound, the label in big plain text, Snooze 5, Snooze 10 and Dismiss, even when the window is hidden or in the tray. Phone uses AlarmManager with a ringing notification and a full-screen card over the lock screen, asks for notification and exact-alarm permission plainly when needed, and says honestly when exact alarms are blocked.',
    'One Alarms screen in Automations on phone and desktop shows every alarm with label, time, repeat, on/off, next fire, last rang, Delete and Snooze. Repeats are every day, weekdays or a chosen weekday, next fire is in your own time zone and recomputes after a time zone change. At fire time a chosen bot runs your prompt and leaves its answer in the chat; if the run fails the alarm still rings with one plain line. Alarms re-arm after a phone restart or app update; desktop reloads saved alarms on launch and catches up a missed one with this was due at 7:00 am while rook was closed. Phone 1.57.0 (versionCode 82) has the same alarms and words.',
  ],
  '0.40.0': [
    'Automations now start on their own from real events: a new GitHub issue, pull request, comment or push, a Slack message in a channel with an optional keyword, a webhook call to a local link, a page whose visible text changed, or a file or folder you picked that changed. Every trigger starts a real job in the durable queue, so it keeps going while Rook is in the tray and survives a restart.',
    'Each trigger has on/off, which bot runs, its prompt, event settings, Run once now, last fired time, last result and a plain failure line when it could not check. One event never starts two runs. Slack stays off with a plain line until a real bot token is saved; public GitHub repositories work without a token and a private one says plainly that it needs a token.',
    'The webhook listener only runs while its trigger is on, on a stable local port with a random path token, and says plainly that it only works while the computer is on and reachable. Page changed and File changed set a baseline on the first check. Phone 1.56.0 (versionCode 81) has the same trigger system with a durable WorkManager poller and hides Webhook and File changed with a plain reason.',
  ],
  '0.39.0': [
    "Jobs and long runs keep going when the app is closed. Hiding the Rook window keeps the tray process alive, so a long research run or team run finishes in the tray and the chat says I kept going while Rook stayed in the tray. Here's where I got to.",
    'A durable run queue survives a restart. If Rook is quit or killed mid-run, the next start shows one plain card: that run stopped when Rook closed, tap to run it again, with a Run it again button. Never spins forever. Memory and sync files are written atomically, so a kill cannot leave half a file.',
    'Bots shows a small honest Background runs place: a live run says running in the background and an interrupted one says what happened. Phone 1.55.0 (versionCode 80) has the same queue, a foreground WorkManager run, one notification per finished job with the real result, and tapping it opens that chat. Nothing comes from Abliterated mode and there are no per-step notifications.',
  ],
  '0.38.0': [
    'Long research runs now end with a real answer. Cookie and consent overlays are stripped before reading a page, and if a consent wall remains Rook tries the print view and then skips the page with a plain could not read note. The model never gets only we value your privacy.',
    'Helpers that hit their step limit or a provider error return what they already found marked partial, and the main bot keeps going with it. The main bot plans helper count and step budget, ends early with final_answer, and at the step limit writes the answer from what it has with a plain list of what it could not check. Progress notes stay in the same person voice.',
    "Phone 1.54.0 (versionCode 79) has the same consent stripping, partial helper results, plan and finish tools, and step-limit answer."
  ],
  '0.37.0': [
    'Updates install themselves: Rook now checks the real thatscorb98-create/rook releases on open, on window focus and on return, at most once every 10 minutes. In Normal mode it downloads the newer Windows setup in the background, checks its sha256 against GitHub, then installs over the old version when you tap Update. Chats, memory, the database, the vault and documents stay outside the install folder.',
    'The update card shows one plain sentence with Retry when a check, download or install fails, never blocks the app, and Skip is remembered for that version. The full release link opens the release notes. The What\'s new card shows once after a restart.',
    'Phone 1.53.0 (versionCode 78) has the same Rook releases check, sha256 check and an Allow installs button that opens the exact unknown-apps page.'
  ],
  '0.36.0': [
    'Look pass: Bots is now a contact list with a name-and-colour avatar, one-line purpose and live status (Working, Waiting on you with a count, Paused, Idle), beside the selected bot detail on desktop and in the bot list on phone.',
    'Chat has a clear bot name and status header, tidy day separators, cleaner bubbles and quiet person-voice notes as small notes instead of user bubbles. The tiny ... raw-call icon is unchanged.',
    'One card style and one type scale are used across every screen, with real empty states that offer the useful next action. Normal stays dark black-blue and Abliterated stays dark red with no pink. Version 1.52.0 on phone, 0.36.0 on desktop.'
  ],
  '0.35.0': [
    'Client report: Computer → Local Reach Workshop → Client report sits next to Dashboard and This week. Pick one real client and one local calendar month with < and >, or This month. The header shows the month and year.',
    'The report follows the month in order: cover line with client name, month and real totals; the same money and work cards as This week; What we did for you from real events only; Results with a plain sentence and the counts behind every rate; Where the month ended with pipeline by stage, open deals and unpaid invoices with ages; What we did not get to only when real follow-ups or drafts exist; and the last 6 months newest first. An empty month says No activity recorded this month.',
    'Copy as text and Save as a file match the screen numbers exactly. The file is lrw-report-<client>-<YYYY-MM>.md in Rook documents, with unsafe client-name characters removed. The footer gives the honest source line, or one plain line naming any missing figures. Phone shows the same words and numbers.',
  ],
  '0.34.0': [
    "Rook now talks while it works, in its own first-person voice. Short notes appear under Rook's avatar like 'let me look up the shops around cleveland', 'found 10. now checking which ones have a weak site' and 'writing this up for you', with a quiet working marker and no bubble border. No tool names, paths or JSON appear in the chat by default.",
    "Rook merges calls: several searches in a row get one note, not one per call. Asking a helper sounds like a coworker: 'i'm asking helper 2 to check the opening hours' and later 'helper 2 says two of them are closed on sundays'. Never delegating or helper is not available. If a helper is missing, Rook says 'no helper for that, i'll do it' and does the work itself.",
    "The Show command link is replaced by a tiny ... at the end of a note that opens the real copyable raw call, closed by default and not reopened after reload. Failed steps read as one plain sentence plus what was found. Final answers start with a plain answer, then the table or cards. Phone uses the same words.",
  ],
  '0.33.0': [
    'Weekly money review: Computer → Local Reach Workshop → This week is next to Dashboard. It covers Monday 00:00 to Sunday 23:59 local time, with < and > to step one week and This week to jump back. A week with no events says No activity recorded this week.',
    'Five money cards show invoiced this week, paid this week, still unpaid across all open invoices, deals closed this week with total value, and average deal value. Five work cards show leads found, emails or drafts sent, replies, interested replies, and calls and visits logged, each with +2, -1 or same against last week. Rates show the counts behind each percentage and say Not enough data yet when the base is zero. The last 8 weeks sit in one table, newest first.',
    'What needs you this week lists real unpaid invoices past 14 days, open deals with no contact in 7 days, due follow-ups and drafts not sent, each with one button to that lead or invoice. Copy the week as text and Save as a file write the same numbers as readable text and markdown in Rook documents. Phone shows the same words and numbers.',
  ],
  '0.32.0': [
    'Tool steps now read as one short plain-English line, like Searching the web for small auto repair shops in Cleveland, Opening clevelandauto.com, Writing the file cleveland-auto-shops-dossier.md, Running check the websites, and Asking Helper 2 to check the websites. A short thinking line sits above. Show command opens the raw command JSON as plain copyable text and closes again; it starts closed for every step and on reload.',
    'A failed step shows the plain line plus a short reason in red, with Show command still there. JSON tool output shows a short plain summary line with Show raw for the full text instead of raw braces.',
    'Files appear as real cards with name, type, size and Open. Markdown files open formatted with headings, spacing, lists and tables, plus a Show raw switch. Markdown tables in replies draw as real tables with headers and wrapping cells, and scroll sideways inside the card on narrow windows. Files over 256 KB say so plainly and stay a card.',
  ],
  '0.31.0': [
    'A run never hangs on a stuck step: every model call, web search, page fetch and helper or handed-out bot call now has a real timeout. A stuck tool ends that step with a plain message and the run continues with the main bot or falls back to another model. Model timeouts and empty replies switch to the next provider.',
    'If a helper is missing or not available, the main bot does that part itself and says so. Runs no longer dead-end on helpers are not available here or no active bot named. A helper hand-off whose save hangs also times out instead of blocking the run.',
    'Step limits still return what was found so far: the stop message lists the last findings instead of only saying the run stopped. A repeated stuck step ends the run after its second timeout with the step name, reason and findings.',
  ],
  '0.30.0': [
    'Draft and follow-up performance: every draft card in Workshop → Outreach drafts shows sent, replies, interested replies, deals won, dollars paid, reply rate, close rate and dollars per send, counted from the real event log only. Copies of the same wording share one set of numbers.',
    'A plain label on each draft card: Best so far, Steady or Weak — replace it, with the thresholds written on the screen. Fewer than 5 sends says Not enough sends yet instead of a label. Follow-up step comparison shows First send, Step 1 and Step 2 side by side and says which step brings replies and which brings money.',
    'Keep this wording pins a draft so new leads use its wording first, adapted to the new lead name. Drop this wording stops it being used for new leads. Neither deletes history, drafts or events, so the numbers stay. Abliterated keeps it off and reads nothing.',
  ],
  '0.29.0': [
    'Lead pipeline and next-step board: one row per lead shows name, phone, address, stage, last event with its date, the next step with its date or Due now, and dollars when there is a deal. Rows sort by what is most due first, then oldest contact.',
    'Stages move by themselves from real events: Found, Demo built, Outreach sent, Replied, Call booked, Visit booked, Deal won, Paid, Lost, Cold. Set a stage by hand and it shows set by you. Paid is never set by hand; it comes only from Stripe.',
    'The next step is worked out, not typed, and taps through to the right place. Log call, visit, reply, meeting, deal won and deal lost in one tap with an optional short note. Filters show counts, and empty lists say No leads here yet. Abliterated keeps it off and logs nothing.',
  ],
  '0.28.0': [
    'Deal and Stripe invoice tracking: mark a demo won from the lead card or the Pipeline list, and one deal opens with lead, what was sold, price, date won, Stripe payment link and status. Lost deals are one tap too.',
    'Create a real Stripe payment link for a deal after your yes. Copy the link from the deal. Refresh from Stripe reads the real payment link and Checkout Session, so paid comes only from Stripe and logs the real amount once.',
    'Unpaid invoices are listed oldest first with how long they have been unpaid, each with one tap to send a follow-up draft through the follow-up route. Every deal and invoice event flows into the Dashboard. Abliterated keeps it off and reads no Stripe data.',
  ],
  '0.27.0': [
    'Approved outreach and follow-up loop: an approved LRW draft sends by its real email route, and a channel with no send route says so in plain words and leaves the draft waiting.',
    'A sent lead gets follow-ups at 3 days and then 7 days, then stops. Each lead shows last send, next follow-up time and count, with one tap to pause, resume or stop. Auto-send follow-ups is a per-bot setting, off by default, and the card shows whether it is on.',
    'Replies are sorted interested, not_now, no or unclear. Interested and no stop follow-ups; unclear keeps the loop and flags a person. Every send, schedule change and stop writes one LRW event that flows into the Dashboard. Abliterated keeps it off and sends nothing.',
  ],
  '0.26.0': [
    'Local Reach Workshop event log and dashboard: real LRW actions write one row with time, bot, lead or client, kind, outcome and dollar value when there is one.',
    'The Dashboard has Today, 7, 30 and 90 day periods, top numbers, rates, five trend graphs drawn in the app, and a plain what-changed line against the period before.',
    'Numbers come from the event log only. Empty state: No LRW activity yet. Run something and it will show here. Abliterated keeps it off.',
  ],
  '0.25.0': [
    "Per-bot Auto Review: each bot's Settings page now has Auto Review with Off (default) or Reviewer for this bot. Reviewer can approve only this bot's low-risk actions; medium and high risk actions still wait in the Approval Inbox and chat card.",
    'It fails closed: if the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you. Global Auto Review rules stay and still apply first.',
    'The run log and Approval Inbox history show plainly which one decided: Auto Review (global) or Auto Review (this bot). Abliterated keeps it off and approves nothing by itself.',
  ],
  '0.24.0': [
    'Bot templates: New bot starts from Blank, Researcher, Writer, Coder, Planner or Errand runner. Each one fills the job, instructions, colour, model and tool choices, and you can change anything before saving.',
    'Duplicate copies a bot\'s instructions, job, colour, model, permissions and notify setting, with a clear name like Scout copy. Chats, memory, library items and run history are not copied.',
    'Pause stops a bot\'s schedules, triggers, workflows and lead check-ins without deleting anything. Its chat says This bot is paused. with a Resume button, and Resume brings the automations back on.',
    'Export bot writes one .rookbot file with its settings, permissions and instructions, and Import bot reads it back on phone or desktop. No keys, no chats, no memory and no Vault values are in the file.',
  ],
  '0.23.0': [
    'Approval Inbox across bots: one waiting list for every bot\'s approval cards and questions. Each row shows what the bot wants to do, which bot and chat asked, when, and the risk in plain words.',
    'Approve, Deny, Snooze 15 min / 1 hour / Tomorrow, or Dismiss. Approve and Deny act on the real approval, snoozed items return when their time passes, and history stays after the card is gone.',
    'Count badges show in the Approvals hub, tab, chat top bar and approval card. Abliterated shows Approvals: off while the chat Approve path still works.',
  ],
  '0.22.0': [
    'Per-bot permissions: each bot\'s Settings page now has a Permissions section with Apps, Vault entries and Tools switches. Everything is allowed by default for existing bots; turn off anything a bot should not use.',
    'Chats, group chats, helpers, schedules, triggers and workflows follow these switches. A blocked call shows one clear line naming what was blocked and which bot, adds a row to the run log, and is not retried. Bots can read saved Vault login details through vault_get without ever seeing the password.',
  ],
  '0.21.0': [
    'Per-bot model: each bot\'s Settings page now has a Model choice. Use the shared chain (default), or pick one model or custom provider for that bot. The bot uses it for its chats, group chats, handed-out work, routines and workflows, and falls back to the shared chain with a plain line if every retry fails.',
    'Models now shows which bots use which model. Changing or deleting a custom provider sends any bot using it back to the shared chain. Abliterated shows Models: off.',
  ],
  '0.20.0': [
    'Settings hub and six clear area screens: Bots, AI, Computer, Apps, Automations and Approvals. Each area lists its own options, and every old screen is still one or two taps away.',
    'One settings page per bot: instructions, name, colour, lead, notify switch, and links to its model, memory, skills, library, pages, apps, vault and chat.',
    'The top bar now has Chat, Bots, AI, Computer, Apps, Automations, Approvals and Settings. Normal stays black-blue and Abliterated stays dark red; no pink.',
  ],
  '0.19.0': [
    'Groups tab: start a group chat with 2 to 6 bots, name it, and pick who answers to plain text. Each bot answers in order with its own bubble and name, at most 3 answers per round, 60 seconds per bot, and no handoff loops. @Name and @everyone work the same as the phone, and each bot keeps its own memory.',
    'Lead check-in: in Rules, the lead bot can open a check-in chat on a daily schedule or with Run check-in now, using the same wording as the phone. Abliterated shows Groups: off and hides check-ins.',
    'Sync: group definitions and check-in settings share a new groups kind with the phone. Last write wins per group, deleted groups stay deleted, and message bodies are never synced.',
    'Library auto-record: files, images, published pages and saved results made on the desktop are recorded in the Library with the same fields and per-bot privacy as the phone. Save result is in the answer menu. Abliterated records nothing.',
  ],
  '0.18.0': [
    'Vault tab: saved logins encrypted with Electron safeStorage in the desktop data folder, with add, edit, delete, search, Copy username and Copy password, a 30 second clipboard clear, lock and unlock, and auto-lock when the window hides or after 2 minutes idle. If encryption is unavailable, nothing is stored and one plain line says so.',
    'Models tab: same list and status as the phone (Working, Busy, Out of quota, Not checked), Test models, last calls, and Add provider for one OpenAI-compatible https provider with name, base URL, model and API key. Keys are encrypted with safeStorage, masked, replaceable and deletable with confirm. Same fallback chain and 45 second budget.',
    'Rules tab: the Auto Review rules screen with the same deny-wins order, restricted actions deny-only, and the same plain run log. Abliterated shows Vault, Models and Rules off and writes nothing.',
    'Sync now reads and writes the shared rules and providers kinds, so the phone and laptop do not fight. Provider API keys stay local to each device.',
  ],
  '0.12.0': [
    'Workflows tab: build and edit workflows from plain steps, with daily, every-N-hours, on-open or manual triggers. First money loop is the default and editable the same way.',
    'Visual mesh view: rounded nodes, curved links with arrows, live waiting/running/done/failed/skipped states, tap a node for its detail card and step link.',
    'Tray mode: closing the window hides Rook to the tray and the daily Local Reach Workshop run keeps going. New Start with Windows switch in Settings starts Rook hidden in the tray.',
    'Leads with no public email now carry the real contact route (contact form URL or listed phone) into the draft and approval card. Never invented.',
  ],
  '0.11.0': [
    'Local Reach Workshop tab: separate memory, plain money view (earned, pending, leads, demos, drafts), daily auto-start with Run now, and workflow steps stored as nodes and links.',
    'Real Tavily web search, Stripe payment links and refunds with an approval card first, and AgentMail inbox, drafts and approval-gated sends.',
    'Four baked keys (Stripe, AgentMail, Tavily) and masked error text. Abliterated mode turns Stripe, mail and Local Reach Workshop off.',
    'Model fallback from 0.10.1 still carries a run through when a provider fails.',
  ],
  '0.10.1': [
    'If a model does not answer, Rook retries once, then switches to another model (Gemini, then NVIDIA, then Kitani) and keeps going.',
    'Steps now show in plain words, with the model\'s own short thinking above them and a short result line after.',
    'Tap Details on a step to see the technical text for debugging. It stays closed by default.',
    'Rook checks for updates when you open the window or come back to it, and never during a job or a download.',
    'This What\'s new card shows once after an update.',
  ],
  '0.10.0': [
    'Timers and reminders on Windows: set one-shot or repeating timers in chat.',
    'New Timers tab with Pause, Resume, Test now and Delete.',
    'Rook shows a Windows notification when a timer fires.',
  ],
};

const DEFAULT_NOTES = ['Small fixes and improvements.'];

function notesFor(version) {
  const v = String(version || '').trim();
  const list = NOTES[v];
  return Array.isArray(list) && list.length ? list.slice() : DEFAULT_NOTES.slice();
}

/** Turns an old single seen version or a list into a clean list of seen versions. */
function seenList(seen) {
  const raw = Array.isArray(seen) ? seen : (typeof seen === 'string' && seen.trim() ? [seen] : []);
  const out = [];
  for (const item of raw) {
    const v = String(item || '').trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * Show once per version, only in Normal mode. Any previously seen version (including an old
 * single string version) suppresses the card, so a downgrade or restart cannot show it again.
 */
function shouldShow(seenVersion, currentVersion, mode) {
  const seen = seenList(seenVersion);
  const cur = String(currentVersion || '').trim();
  if (!cur) return false;
  if (seen.includes(cur)) return false;
  if (String(mode || '').toUpperCase() === 'ABLITERATED') return false;
  return true;
}

function card(seenVersion, currentVersion, mode) {
  const cur = String(currentVersion || '').trim();
  const show = shouldShow(seenVersion, cur, mode);
  return {
    show,
    version: cur,
    title: `What's new in Rook ${cur}`,
    notes: show ? notesFor(cur) : [],
  };
}

function readSeenList(file) {
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!o || typeof o !== 'object') return [];
    return seenList([...(Array.isArray(o.seen) ? o.seen : []), typeof o.version === 'string' ? o.version : '']);
  } catch (e) {
    return [];
  }
}

function readSeen(file) {
  const list = readSeenList(file);
  return list.length ? list[list.length - 1] : '';
}

function writeSeen(file, version) {
  try {
    const v = String(version || '').trim();
    if (!v) return;
    const list = readSeenList(file);
    if (!list.includes(v)) list.push(v);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: v, seen: list }) + '\n', 'utf8');
  } catch (e) {
    // The card still works for this run.
  }
}

module.exports = { NOTES, DEFAULT_NOTES, notesFor, seenList, shouldShow, card, readSeenList, readSeen, writeSeen };
