package com.corbin.pocketagent

/**
 * Offline release notes for the one-time What's new card (piece 26).
 * Kept in the app so the card works with no network. Same words as CHANGELOG.md.
 */
object ReleaseNotes {
    private val BUNDLED: Map<String, List<String>> = mapOf(
        "1.82.0" to listOf(
            "Teach by recording is here. Tap Record in chat, do a job once with Rook watching, then tap Stop and save. Rook writes each action as a step with the tool, its inputs, what it gave back and one plain line in Rook's words. Save it with a name and one-line description in the bot and channel where you recorded it.",
            "Routines shows every saved routine for the current bot and channel. Read every step, edit inputs such as a file name, address or number, delete a step, reorder steps, or mark an input as asked-for at run time. The screen says plainly that a recorded routine is a fixed list of steps with fixed inputs and does not understand the job. A routine made in one channel is not offered in another. Replay runs the steps in order with plain lines like step 2 of 5: opening the file. Payments, sends, deletes, posts, uploads, writes, commands and anything that changes the world always stop and need a fresh approval on replay; a failed step or missing asked-for value stops with a plain line.",
            "Routines use the same storage and sync as memory, with a new routines sync kind. Phone DB 38 adds the taught_routines table; desktop memory schema 20 adds taughtRoutines. Desktop 0.66.0, phone 1.82.0 (versionCode 107)."
        ),
        "1.81.0" to listOf(
            "Channels are here: named places for one subject such as Rook build, Court case or Finances. Each channel has its own chats, its own memory, its own about text and its own drafted cards, follow-ups, alarms and scheduled runs. Nothing from one channel shows in another.",
            "Tap the channel name in the top bar to open the list, or find any channel in the command palette. Recent channels come first. Create a channel and add a short about text; the bot always sees that text in this channel, and the screen says plainly that a bot sees only this channel's chats and memory.",
            "The same bots work in every channel, but one bot in Court case cannot see Finances memory. Existing chats move into the default channel Main with their ids and history kept. Abliterated mode keeps channels off, reads and writes nothing, and deletes its temp files as before. Channels stay on this device; sync carries only Main for now. Phone DB 37, desktop schema 19. Desktop 0.65.0, phone 1.81.0 (versionCode 106)."
        ),
        "1.78.0" to listOf(
            "Rook now knows every machine it runs on: this phone, your Windows laptop and other copies that have really sent a heartbeat. Each row shows the name you set, the platform, the app version, when it was last seen and whether it can run a long job now. A machine that is off or not seen for a while says Not reachable and is not offered for work.",
            "Any job can carry a machine choice: this device, another machine or auto. Auto picks a reachable laptop for local files or a long run, and keeps a quick job on the phone, and says the real reason in one plain line. Each job card shows which machine is doing it small in the card, and asking which machine this is on answers from the real record. If that machine goes away during a job, the job stops once with a plain line and Retry here or Retry there. No job runs on two machines at once.",
            "Rename or remove a machine in Settings > Machines. Renames and removals sync newest-wins and a removed machine does not come back. Removing only removes the entry, never files or memory on that machine. Passwords and keys stay on the machine where they were entered. Phone DB 35 adds machines and machine fields on jobs; old jobs move to this phone. Desktop 0.62.0, phone 1.78.0 (versionCode 103)."
        ),
        "1.77.0" to listOf(
            "Outbound drafts now arrive as real cards in chat. When Rook writes an email, a Slack message or a calendar event, the card shows the kind, the real recipient, channel or time, the subject when it has one, and the full body in a box you can read. It sits in the chat like any other message.",
            "Each draft card has Edit, Send and Discard. Edit makes the body editable in place with Save and Cancel and the edited words are what get sent. Send does the real thing and turns the card into a plain receipt line such as sent to michael@mareinandbradley.com at 5:12; if the real send fails the card shows the plain reason with a Retry button. Discard greys the card and leaves it there, and it never sends. No card ever sends itself.",
            "A card is the only way email, Slack or calendar content leaves Rook. If the model tries to send directly, Rook holds it as a waiting card and says in one line that it is waiting for your tap. Existing Always allow approvals keep working for everything else; a draft card is not an approval prompt. When Rook needs a password or key it shows a locked card with a masked field, stores the value in Vault where keys already go, and shows only a masked hint such as ends in 4f2a. The value never appears in chat, history or logs. Cards survive reload and restart, sync newest-wins like other chat items, and an unsent draft never sends from the other device. The small raw button stays the only place raw detail lives. Desktop 0.61.0, phone 1.77.0 (versionCode 102)."
        ),
        "1.76.0" to listOf(
            "Each bot can have its own model allowlist now. Options > Bots has checkboxes for the models and providers a bot may use, with Select all, None and the global fallback stated plainly. An empty list uses the global default list; a bot with no models allowed warns plainly and stops before any model call. A model that is no longer on the device is dropped from the list with a plain note.",
            "Rook enforces the list before every model call, including helpers, delegated work, group and team chats, scheduled jobs, triggers, routines and alarms. A blocked model is never called: Rook uses the first allowed model and says one plain line in chat, such as Two is not allowed to use that model, so I used the fast one. If nothing is allowed it stops with a plain message and claims no partial work. Unattended runs keep the blocked line in the job result. Abliterated mode keeps its own block first. The chat header shows the model used for the last step. Desktop 0.60.0, phone 1.76.0 (versionCode 101)."
        ),
        "1.75.0" to listOf(
            "Connectors can hold more than one account now, up to 8 per connector. Each account shows its label, address or handle, when it was added, which one is default and whether it is signed in on this device. Adding a second account does not break or re-authorize the first.",
            "When a task needs a connector with two or more accounts, Rook asks one short plain line before it acts, such as which email: thatscorb98 (thatscorb98@gmail.com) or corbinjs98 (corbinjs98@gmail.com). The answer is remembered for that chat only. If you say which account up front, such as use corbinjs98, the corbinjs98 one or my work github, Rook does not ask again. If the phrase matches nothing, it asks with the real list and never guesses. One account never asks.",
            "Options shows each connector with its accounts, marks the default, and has Add account, Remove, Make default and Sign in for an account that is not signed in on this device. Removing one account leaves the others and their sign-in intact. Removing the last account turns that connector off cleanly. Saved results say which account they came from in plain words. Account lists and defaults sync; sessions belong to the device that signed in. Abliterated mode hides account lists and remembers nothing. Desktop 0.59.0, phone 1.75.0 (versionCode 100)."
        ),
        "1.74.0" to listOf(
            "Approval cards now have a third choice next to Approve and Deny: Always allow this. Tapping it approves this one and remembers that narrow kind of step for that bot, so harmless things you already said yes to stop asking.",
            "A rule is one bot, one tool and one scope when the tool has one, such as one folder or one calendar. The card shows the plain line before you tap: always allow Two to read files in Documents. Sending email or messages, posting, deleting, paying, spending, installing, changing settings, running commands and anything high risk are never remembered and always ask.",
            "Options has an Always allowed list for each bot, with Remove on each rule and Clear all. Removing a rule makes the bot ask again from the next step. Rules survive an app update and sync like other bot settings. Abliterated keeps no rules and shows none. The chat says what happened in plain words: Two can read Documents without asking now. Change that in Options. Desktop 0.58.0, phone 1.74.0 (versionCode 99)."
        ),
        "1.73.0" to listOf(
            "Bots are coworkers now. A bot can list the other bots Corbin owns with each one's state (Idle, Working, Waiting for you) and a short line of what it is doing, then read the last part of another bot's current or last run: its goal, what it found so far and its final answer. Read only: it never changes another bot's run and never starts a run in another bot's name.",
            "Privacy stays with Corbin. Only his bots are visible, hidden bots stay hidden, Abliterated mode never reads or writes, and each bot has a Coworkers switch in Options (on by default) that keeps it out of reach of the others. If the other bot is busy, asking once returns its current state right away with no waiting; if it is waiting for Corbin, the reply says so and does not answer for him.",
            "The chat talks like a person: Two is still checking the shop hours, it is on step 4; Three finished and found 12 shops, here is the short version. Never a raw tool name, a file path or JSON. Desktop 0.57.0, phone 1.73.0 (versionCode 98)."
        ),
        "1.72.0" to listOf(
            "Proactive follow-ups from real events only: a failed run or step limit, an approval still waiting after an hour, a draft you said yes to that was never sent, a missed reminder, or a task the bot said it could not finish. Never invented from nothing, never the same follow-up twice, and at most two open per bot.",
            "Each follow-up shows the bot's message, why it is there, when it started and the next step, with Do it, Not now and Drop. Not now snoozes for 15 minutes, 1 hour or tomorrow; Drop is permanent. Quiet hours are off by default, the daily limit is 3 across all bots, and Abliterated writes and shows nothing.",
            "Each bot's settings has its own Follow-ups screen, and Settings > Approvals > Follow-ups has the combined list. Do it closes the follow-up and the real result lands in chat as normal. Desktop 0.56.0, phone 1.72.0 (versionCode 97)."
        ),
        "1.71.0" to listOf(
            "Real phone proof is here. A manual GitHub Actions workflow now boots a real Android 15 emulator, installs the release APK and walks every screen with a scripted local model, then saves one screenshot per screen at 1080x2340 (density 440). The workflow fails if the emulator cannot boot or any screen is missing from the shot set.",
            "The real screen walk found and fixed small-phone layout problems: the What's new card, the composer above the keyboard, small tap targets and low-contrast labels. Normal stays black-blue, Abliterated stays dark red and writes no sessions. Desktop 0.55.0, phone 1.71.0 (versionCode 96)."
        ),
        "1.70.0" to listOf(
            "Chat organization is here. Every chat has a title suggested from your first real message, and you can rename it by long pressing the title. New chat starts a fresh session for the bot while that bot keeps its memory.",
            "Chats are grouped into Today, Yesterday, This week and Older, with bot avatar, title, last line, time and unread dot. Long press a chat to rename, pin, hide or delete it. Delete asks once and says plainly the bot's memory stays.",
            "Find in chat highlights real matches with a count and Up/Next movement. Bots now live in sidebar sections (Daily, Work, Team, Bots) with pin, hide and order controls, live Working, Waiting for you or Idle lines, and app-level unread totals. Normal stays black-blue, Abliterated stays dark red and writes no sessions. Desktop 0.54.0, phone 1.70.0 (versionCode 95)."
        ),
        "1.69.0" to listOf(
            "A calmer messenger look on both platforms. Chat bubbles read like messages with sender avatars, quiet timestamps, layered soft shadows and a clear working state. Image and file cards have real corners and shadow, the composer is a rounded bar with a shadow, and a jump-to-latest button appears when you scroll up.",
            "Bots open as a grouped contact list with search (Lead, Bots, Paused, Archived). Each bot has one options screen with section chips and plain one-line help for Model, Apps, Skills, Routines, Memory, Permissions, Vault and Advanced. Normal stays black-blue, Abliterated stays dark red, no pink. Desktop 0.53.0, phone 1.69.0 (versionCode 94)."
        ),
        "1.68.0" to listOf(
            "Teams are now real team admin. Open Bots > Teams or Settings > Bots > Teams to make a saved team from 2 to 6 bots, rename it, add or remove a bot, change the lead bot, and delete the team. Deleting a team removes only the team, its chat and its run history; the bots themselves are never deleted, and the confirm card says so in plain words.",
            "Each team has run rules on its screen: the model each bot uses, the apps each bot may touch, the step limit per run, and switches that make send, pay and delete always wait for an approval card in the Approval Inbox. A team run starts with one goal in chat: the lead splits it into steps, hands them to the bots, each bot posts a short first-person line, and the run ends with one answer and a short who-did-what table. If a bot fails, the lead retries once, skips it with a plain line, and finishes with what it could not do.",
            "Team history keeps the last runs per team with goal, result, who did what and cost or token use when known. Team sharing still uses the .rookpack file; the team settings lead and rules travel in the same file and secrets are refused the same way. Abliterated mode keeps Teams off and writes nothing. Desktop 0.52.0, phone 1.68.0 (versionCode 93)."
        ),
        "1.67.0" to listOf(
            "The update prompt no longer keeps coming back. Rook now checks whether the update actually installed, remembers Skip, the 10 minute check throttle and the last checked time across restarts, and a failed install shows one plain reason and a Try again button instead of asking on every launch. Settings > About shows your version, latest version, last checked and a manual Check for updates button. What's new shows once for each version. Desktop 0.51.0, phone 1.67.0 (versionCode 92)."
        ),
        "1.66.0" to listOf(
            "Marketplace is here for bots and teams. Open Marketplace from Bots or Settings to add any of eight ready bots (Researcher, Writer, Money tracker, Lead finder, Meeting notes, Code helper, Errand runner, Trip planner), share a bot as one pack file, or share a team of 2 to 6 bots with its name and handoff line.",
            "Packs carry only name, purpose, colour, prompt, skills, allowed tools, model choice and routine list. Secrets, memory, chats, files and Vault entries are never included, and a pack with a key, token or password-shaped string in the prompt or skill text is refused and names the field. Import shows a preview card with name, purpose, tools and skills, uses Rook 2 on a name clash, and adds nothing until Add. Abliterated mode keeps Marketplace off. Desktop 0.50.0, phone 1.66.0 (versionCode 91)."
        ),
        "1.65.0" to listOf(
            "Connect your own Slack workspace, Microsoft Teams and X account in Settings > Connections, then ask in plain words. Rook reads channels, threads, chats, home timelines and search results, and every send, reply, DM or post shows an approval card with the exact text and the character count for X, then waits for your tap. Slack triggers can start a bot run on a new message or a mention of you, with no new queue.",
            "Tokens stay encrypted the same way as other keys. One plain line explains a missing, wrong or no-scope token. Microsoft Teams signs in with Microsoft's device-code card; X uses your own API key and secret with access token and secret. Abliterated mode keeps Slack, Teams and X off, saves no tokens and sends nothing. Version 1.65.0 (versionCode 90) on phone, 0.49.0 on desktop."
        ),
        "1.64.0" to listOf(
            "Rook no longer prints raw control markers or tool-call text in chat. OFFER_SKILL and other internal markers are stripped at the parse layer, and raw calls like make_image({...}) or run_command(...) are turned into real tool calls or removed. Step notes and thinking lines are cleaned the same way.",
            "Image requests now show a real image card with one plain line in Rook's voice, and a failed image shows one plain line saying it did not work. When a reply is a reusable step-by-step method, Rook offers a tappable Save as skill chip and long-press Save as skill action that opens the prefilled save dialog; never after normal chat and never in Abliterated mode. Version 1.64.0 (versionCode 89) on phone, 0.48.0 on desktop."
        ),
        "1.63.0" to listOf(
            "The What's new card always fits the screen now. The title and Close stay pinned at the top, the release notes scroll inside the card with a visible scrollbar, and Full release stays pinned at the bottom. Long links and commit hashes wrap inside the card instead of widening it off screen. Close is a 48dp tap target on phone and at least 44px on desktop.",
            "The same shared constrained wrapper now bounds the update and update-failure card, the desktop approval window and the shared bottom sheets, so a long message shrinks and scrolls its body while the action row stays reachable. The look and copy are unchanged, including Abliterated dark red. Version 1.63.0 (versionCode 88) on phone, 0.47.0 on desktop."
        ),
        "1.62.0" to listOf(
            "Video generation is real now. Ask in plain words for a short clip, like make me a 5 second video of a neon highway at night, or turn that picture into a video. Rook shows a video card in chat with the prompt, size, length, a progress line in its own voice, and the finished clip plays inline with Save to Library, Share and Open. No fake clips and no placeholder video.",
            "Video lives in Settings > Video. Paste a provider key and pick Google Gemini / Veo (predictLongRunning long-running operation) or an OpenAI-compatible video provider (POST /videos then poll GET /videos/{id}, Sora shape). Both shapes are real documented API calls. If no key is set, the card says no video provider set up with a button that opens Settings > Video. A key with no video access gets a plain refusal line, and the card shows the provider max length, any real cost line, and one clip at a time per bot unless you raise the limit.",
            "Long clips use the durable run queue, so closing the phone or Rook does not lose the job: the clip finishes, lands in that bot's Library with prompt, length, date, provider and size, and can play, share or delete. Abliterated mode never calls a video provider and says so in plain words. Phone DB user_version 25 to 26 and desktop memory.json schema 7 to 8 add video job fields to the run queue; provider keys stay encrypted outside shared memory. Version 1.62.0 (versionCode 87) on phone, 0.46.0 on desktop."
        ),
        "1.61.0" to listOf(
            "Bookings are real now. Rook fills a real booking or reservation form with your name, email, phone, date, time and party size from one My details set you fill in once in Settings. It stops at the final book or confirm step. The approval card shows the place, page address, date and time or item, every value Rook typed, and the exact price or deposit found on the page. If the page shows no price it says price not shown on this page; if it says no charge it says no charge. Deny cancels and Rook says plainly that it did not book.",
            "Payments stay in your hands. Save one Payment card in Settings; only the last 4 digits are shown back, and the number, expiry and CVC are encrypted like the Vault and never shown again. Rook fills a payment form only after a payment approval card that names the merchant, item, amount as the page shows it, and total with tax and fees when shown. The Approve payment button needs a fresh tap for every payment, never remembered or auto-approved. With no card saved the card says no payment card saved and leaves the page open for you. Card values never appear in chat, run notes, approval text, action logs, screenshots or exports; the log reads filled payment details (hidden). Refund, subscription, renew or recurring wording adds a plain warning line. Abliterated mode never reads, fills or stores a card.",
            "Bookings lists what Rook booked with place, date and time, what, status booked or cancelled, and a page link, plus Cancel this booking which opens the page and lets Rook cancel it or hands over to you. Payments lists merchant, amount, date, last 4 digits of the card used and status, with real data only and a plain empty state. Phone DB user_version 24 to 25 and desktop memory.json schema 6 to 7. Version 1.61.0 (versionCode 86) on phone, 0.45.0 on desktop."
        ),
        "1.60.0" to listOf(
            "The Vault is finished. Each bot has its own saved logins and keys, added by hand or offered after you sign in on a page. The list stays masked: name, site, username and last used, never the secret. Copying a secret to the clipboard needs your confirm and clears after 30 seconds. Secrets never appear in chat, run notes, action logs, logs or proof screenshots.",
            "The Vault is locked by default and unlocks with a PIN of 6 or more digits that you set. Rook stores only a salted PBKDF2 hash, never the PIN. After 5 wrong tries the Vault locks for one minute. Lock now locks it at once, and it locks again when the app goes to the background or closes. Abliterated mode never unlocks or stores anything.",
            "A bot with Vault permission can fill a login form on a real page from a saved entry and press sign in. The step reads like a person says it: signing in to Namecheap as corbin@example.com. The Approval inbox shows a Vault use: saved login on a page line before any secret is used, and the permission gate covers Vault use. If no entry exists Rook says so plainly and offers the sign-in handoff.",
            "The 1Password handoff card is honest: paste a 1Password secret reference or a service account token and Rook calls 1Password's own API to read that one item at use time. The item's secret is never stored. With no credential the card says so plainly and does nothing else. Export writes an encrypted file with your PIN and import reads it back; plain JSON export is refused with a clear line. Version 1.60.0 (versionCode 85) on phone, 0.44.0 on desktop."
        ),
        "1.59.0" to listOf(
            "Rook can use a real web page for you and stops before anything goes out. On the browser card it clicks a link or button, types into a field, chooses a dropdown option, ticks a checkbox, scrolls, goes back, reads what is on screen now including after a click, waits for something to appear, and can take a fresh screenshot to look at when the model has vision.",
            "Elements are found honestly by visible label text, aria label, placeholder, name, id, or CSS selector, in that order. When a label matches nothing or more than one thing, Rook says plainly it could not find the box or found more than one and reads the page again. It never clicks a guessed spot on the page.",
            "The stop line holds: submitting a form, sending a message or email, buying anything, entering a payment page, deleting data, signing in with a saved login, and any button whose text suggests one of those (pay, buy, submit, send, order, book, confirm, delete, unsubscribe, post) wait for your yes in the Approval inbox. The card lists the page title, address, the button and every value Rook typed. Deny cancels it and Rook says so. If a page asks for a sign-in, Rook asks you to take over on the browser card (i need you to sign in, i'll wait), keeps it open and carries on after you are done. Rook never solves a CAPTCHA, respects the browser permission gate, and keeps the exact action log for each run. Version 1.59.0 (versionCode 84) on phone, 0.43.0 on desktop."
        ),
        "1.58.0" to listOf(
            "Rook reads what you send it, and keeps what it makes. Send a picture, PDF, Word doc, text file, voice note or video in chat. The attach button takes a photo with the camera, a picture from the gallery, or any file, and shows the phone size limits plainly: pictures up to 20 MB, PDFs and documents up to 12 MB, other files up to 25 MB. Each file shows as a small card with a thumbnail or a name and size, never a path or JSON.",
            "Pictures go to a vision model and Rook answers from what it sees. Camera photos are downscaled so the long edge is at most 1280 before upload. If this bot uses a model with no vision, Rook says plainly this bot's model can't look at pictures and offers a one-tap switch to a vision model. PDFs and documents are read from their real text layer locally; a scanned PDF renders its first pages to pictures when the model has vision, otherwise Rook says which pages could not be read. Rook shows the page count and how much it read and never invents content.",
            "Voice notes and video are honest: no transcription key is wired yet, so Rook says i can't hear voice notes yet, names the saved key for a transcription provider that would enable it, and keeps the file in the bot's Library. Video is never watched. Every sent and made file goes into that bot's Library with name, size, date, chat and turn, preview, share and delete with a plain confirm. Version 1.58.0 (versionCode 83) on phone, 0.42.0 on desktop."
        ),
        "1.57.0" to listOf(
            "Alarms, reminders, timers and bot wake-ups really ring now. Tell Rook in plain words: wake me at 7, wake me at 6:30 tomorrow, remind me to call Mike at 3, in 20 minutes remind me the oven is on, every weekday at 8, every Monday at 9 tell me the week's leads, or set a 20 minute timer. When a bare hour is ambiguous, Rook asks one short question: did you mean 7:00 am or 7:00 pm?",
            "A real ring: a full-screen alarm card shows over the lock screen with sound, the label in big plain text, Snooze 5, Snooze 10 and Dismiss. Rook asks for notification and exact-alarm permission in a plain card when first needed, and says honestly when the phone blocks exact alarms. Alarms re-arm after a reboot and after an app update.",
            "One Alarms screen in Automations shows every alarm with label, time, repeat, on/off, next fire, last rang, Delete and Snooze. Repeats are every day, weekdays or a chosen weekday, next fire is in your own time zone and recomputes after a time zone change. Timers count down on the Alarms screen and in chat. At the chosen time the chosen bot runs your prompt and leaves its answer in the chat; if the run fails the alarm still rings with one plain line. Version 1.57.0 (versionCode 82) on phone, 0.41.0 on desktop."
        ),
        "1.56.0" to listOf(
            "Automations now start on their own from real events: a new GitHub issue, pull request, comment or push, a Slack message in a channel with an optional keyword, a page whose visible text changed, or on desktop a local webhook call or a file changed in a folder you picked.",
            "Each trigger has on/off, which bot runs, its prompt, event settings, Run once now, last fired time, last result and a plain failure line when it could not check. Every firing starts a real background job in the durable queue, so it keeps going if you close the app, and events are deduped so one event never starts two runs.",
            "The phone polls GitHub, Slack and pages with a durable WorkManager job per trigger. Webhook and File changed are hidden on the phone with a plain reason: the phone has no listener and watches no computer. Slack stays off with a plain line until a real bot token is saved, and private GitHub repositories say plainly that they need a token. Version 1.56.0 (versionCode 81) on phone, 0.40.0 on desktop."
        ),
        "1.55.0" to listOf(
            "Jobs and long runs keep going when the app is closed. On the phone a long run or team run continues with a small ongoing background note, survives the screen going off and the app being closed, and never starts a second copy. Scheduled jobs fire on time through WorkManager and show a foreground note while they work.",
            "One notification per finished job or run with the real result line: Rook: done, Rook: needs you or Rook: failed. Tapping it opens that chat. No step notifications; your notification settings and per-bot Notify me are respected, and nothing comes from Abliterated mode.",
            "A durable queue keeps each run's id, bot, prompt, started at, step, last note and status. If a run is killed mid-way, next start either continues it or shows the plain line that run stopped when the app closed, tap to run it again. On desktop hiding the window keeps Rook in the tray and working; quitting closes the run cleanly and shows the same card on next launch. Bots pages and the job list say running in the background or what happened. Version 1.55.0 (versionCode 80) on phone, 0.39.0 on desktop."
        ),
        "1.54.0" to listOf(
            "Long research runs now end with a real answer. Cookie and consent overlays are stripped before reading a page, and if a consent wall remains Rook tries the print view and then skips the page with a plain could not read note. The model never gets only we value your privacy.",
            "Helpers that hit their step limit or a provider error return what they already found marked partial, and the main bot keeps going with it. The main bot plans helper count and step budget, ends early with final_answer, and at the step limit writes the answer from what it has with a plain list of what it could not check. Progress notes stay in the same person voice.",
            "Version 1.54.0 (versionCode 79) on phone, 0.38.0 on desktop."
        ),
        "1.53.0" to listOf(
            "Updates install themselves: Rook checks the real thatscorb98-create/rook releases on open and on return, at most once every 10 minutes. In Normal mode a newer APK is downloaded, its sha256 is checked against GitHub, then Android's installer opens.",
            "If Android needs permission to install unknown apps, the card says so plainly and the Allow installs button opens the exact settings page. Every check, download and install failure shows one sentence and a Retry button. Skip is remembered per version and the card never blocks the app.",
            "The What's new card shows once after an update, with Close and a Full release link. Desktop 0.37.0 downloads and verifies the Windows setup in the background. Version 1.53.0 (versionCode 78)."
        ),
        "1.52.0" to listOf(
            "Look pass: Bots is now a real contact list with a name-and-colour avatar, one-line purpose and live status (Working, Waiting on you with a count, Paused, Idle). Chat has a bot name and status header, tidy day separators, cleaner bubbles and quiet person-voice notes; the tiny ... raw-call icon is unchanged.",
            "Cards share one radius, padding, border and shadow on every screen, and empty states show a short line with one clear next-action button instead of zeros or blank space. Normal stays dark black-blue and Abliterated stays dark red with no pink on both phone and desktop.",
            "Version 1.52.0 (versionCode 77) on phone and 0.36.0 on desktop."
        ),
        "1.51.0" to listOf(
            "Client report: Local Reach Workshop now has a Client report button next to Dashboard and This week. Pick one real client and one local calendar month with < and >, or This month. The header shows the month and year.",
            "The report follows the month in order: a cover line with the client name, month and real totals; the same money and work cards as This week; What we did for you from real events only; Results with a plain sentence and the counts behind every rate; Where the month ended with pipeline by stage, open deals and unpaid invoices with ages; What we did not get to only when real follow-ups or drafts exist; and the last 6 months newest first. An empty month says No activity recorded this month.",
            "Copy as text and Save as a file match the screen numbers exactly. The file is lrw-report-<client>-<YYYY-MM>.md in Rook documents, with unsafe client-name characters removed. The footer gives the honest source line, or one plain line naming any missing figures. Desktop shows the same words and numbers."
        ),
        "1.50.0" to listOf(
            "Rook now talks while it works, in its own first-person voice. Short notes appear under Rook's avatar like 'let me look up the shops around cleveland', 'found 10. now checking which ones have a weak site' and 'writing this up for you', with a quiet working marker and no bubble border. No tool names, paths or JSON appear in the chat by default.",
            "Rook merges calls: several searches in a row get one note, not one per call. Asking a helper sounds like a coworker: 'i'm asking helper 2 to check the opening hours' and later 'helper 2 says two of them are closed on sundays'. Never delegating or helper is not available. If a helper is missing, Rook says 'no helper for that, i'll do it' and does the work itself.",
            "The Show command link is replaced by a tiny ... at the end of a note that opens the real copyable raw call, closed by default and not reopened after reload. Failed steps read as one plain sentence plus what was found. Final answers start with a plain answer, then the table or cards. Desktop uses the same words."
        ),
        "1.49.0" to listOf(
            "Weekly money review: Local Reach Workshop now has a This week button next to Dashboard. It covers Monday 00:00 to Sunday 23:59 local time, with < and > to step one week and This week to jump back. A week with no events says No activity recorded this week.",
            "Five money cards show invoiced this week, paid this week, still unpaid across all open invoices, deals closed this week with total value, and average deal value. Five work cards show leads found, emails or drafts sent, replies, interested replies, and calls and visits logged, each with +2, -1 or same against last week. Rates show the counts behind each percentage and say Not enough data yet when the base is zero. The last 8 weeks sit in one table, newest first, scrolls sideways inside its card.",
            "What needs you this week lists real unpaid invoices past 14 days, open deals with no contact in 7 days, due follow-ups and drafts not sent, each with one button to that lead or invoice. Copy the week as text and Save as a file write the same numbers as readable text and markdown in Rook documents. Desktop shows the same words and numbers."
        ),
        "1.48.0" to listOf(
            "Tool steps now read as one short plain-English line, like Searching the web for small auto repair shops in Cleveland, Opening clevelandauto.com, Writing the file cleveland-auto-shops-dossier.md, Running check the websites, and Asking Helper 2 to check the websites. A short thinking line sits above. Show command opens the raw command JSON as plain copyable text and closes again; it starts closed for every step.",
            "A failed step shows the plain line plus a short reason in red, with Show command still there. JSON tool output shows a short plain summary line with Show raw for the full text instead of raw braces.",
            "Files appear as real cards with name, type, size and Open. Markdown files open formatted with headings, spacing, lists and tables, plus a Show raw switch. Markdown tables in replies draw as real tables with headers and wrapping cells, and scroll sideways inside the card on the phone. Files over 256 KB say so plainly and stay a card."
        ),
        "1.47.0" to listOf(
            "A run never hangs on a stuck step: every model call, web search, page fetch and helper or handed-out bot call now has a real timeout. A stuck tool ends that step with a plain message and the run continues with the main bot or falls back to another model. Model timeouts and empty replies switch to the next provider.",
            "If a helper is missing or not available, the main bot does that part itself and says so. Runs no longer dead-end on helpers are not available here or no active bot named. A helper hand-off whose save hangs also times out instead of blocking the run.",
            "Step limits still return what was found so far: the stop message lists the last findings instead of only saying the run stopped. A repeated stuck step ends the run after its second timeout with the step name, reason and findings."
        ),
        "1.46.0" to listOf(
            "Draft and follow-up performance: every draft card in Workshop → Outreach drafts shows sent, replies, interested replies, deals won, dollars paid, reply rate, close rate and dollars per send, counted from the real event log only. Copies of the same wording share one set of numbers.",
            "A plain label on each draft card: Best so far, Steady or Weak — replace it, with the thresholds written on the screen. Fewer than 5 sends says Not enough sends yet instead of a label. Follow-up step comparison shows First send, Step 1 and Step 2 side by side and says which step brings replies and which brings money.",
            "Keep this wording pins a draft so new leads use its wording first, adapted to the new lead name. Drop this wording stops it being used for new leads. Neither deletes history, drafts or events, so the numbers stay. Abliterated keeps it off and reads nothing."
        ),
        "1.45.0" to listOf(
            "Lead pipeline and next-step board: one row per lead shows name, phone, address, stage, last event with its date, the next step with its date or Due now, and dollars when there is a deal. Rows sort by what is most due first, then oldest contact.",
            "Stages move by themselves from real events: Found, Demo built, Outreach sent, Replied, Call booked, Visit booked, Deal won, Paid, Lost, Cold. Set a stage by hand and it shows set by you. Paid is never set by hand; it comes only from Stripe.",
            "The next step is worked out, not typed, and taps through to the right place. Log call, visit, reply, meeting, deal won and deal lost in one tap with an optional short note. Filters show counts, and empty lists say No leads here yet. Abliterated keeps it off and logs nothing."
        ),
        "1.44.0" to listOf(
            "Deal and Stripe invoice tracking: mark a demo won from the lead card or the Pipeline list, and one deal opens with lead, what was sold, price, date won, Stripe payment link and status. Lost deals are one tap too.",
            "Create a real Stripe payment link for a deal after your yes. Copy the link from the deal. Refresh from Stripe reads the real payment link and Checkout Session, so paid comes only from Stripe and logs the real amount once.",
            "Unpaid invoices are listed oldest first with how long they have been unpaid, each with one tap to send a follow-up draft through the follow-up route. Every deal and invoice event flows into the Dashboard. Abliterated keeps it off and reads no Stripe data."
        ),
        "1.43.0" to listOf(
            "Approved outreach and follow-up loop: an approved LRW draft sends by its real email route, and a channel with no send route says so in plain words and leaves the draft waiting.",
            "A sent lead gets follow-ups at 3 days and then 7 days, then stops. Each lead shows last send, next follow-up time and count, with one tap to pause, resume or stop. Auto-send follow-ups is a per-bot setting, off by default, and the card shows whether it is on.",
            "Replies are sorted interested, not_now, no or unclear. Interested and no stop follow-ups; unclear keeps the loop and flags a person. Every send, schedule change and stop writes one LRW event that flows into the Dashboard. Abliterated keeps it off and sends nothing."
        ),
        "1.42.0" to listOf(
            "Local Reach Workshop event log and dashboard: every real LRW action writes one row with time, bot, lead or client, kind, outcome and dollar value when there is one.",
            "The Dashboard has Today, 7, 30 and 90 day periods, top numbers, rates, five trend graphs drawn in the app, and a plain what-changed line against the period before.",
            "Numbers come from the event log only. Empty state: No LRW activity yet. Run something and it will show here. Abliterated keeps it off."
        ),
        "1.41.5" to listOf(
            "Per-bot Auto Review: each bot's Settings page now has Auto Review with Off (default) or Reviewer for this bot. Reviewer can approve only this bot's low-risk actions; medium and high risk actions still wait in the Approval Inbox and chat card.",
            "It fails closed: if the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you. Global Auto Review rules stay and still apply first.",
            "The run log and Approval Inbox history show plainly which one decided: Auto Review (global) or Auto Review (this bot). Abliterated keeps it off and approves nothing by itself."
        ),
        "1.41.4" to listOf(
            "Bot templates: New bot starts from Blank, Researcher, Writer, Coder, Planner or Errand runner. Each one fills the name, job, instructions, colour, model and tool choices, and you can change anything before saving.",
            "Duplicate copies a bot's instructions, job, colour, model, permissions and notify setting, with a clear name like Scout copy. Chats, memory, library items and run history are not copied.",
            "Pause stops a bot's schedules, triggers, workflows and lead check-ins without deleting anything. Its chat says This bot is paused. with a Resume button, and Resume brings the automations back on.",
            "Export bot writes one .rookbot file with its settings, permissions and instructions, and Import bot reads it back on phone or desktop. No keys, no chats, no memory and no Vault values are in the file."
        ),
        "1.41.3" to listOf(
            "Approval Inbox: one list of everything waiting on you from every bot. Each row says what the bot wants to do, which bot and chat it came from, when it asked and the risk in plain words.",
            "Approve, Deny, Snooze 15 min / 1 hour / Tomorrow, or Dismiss. Approve and Deny act on the real approval card, snoozed items come back when their time passes, and history is kept after the card is gone.",
            "Count badges show on the Approvals hub row, side menu, chat top bar and approval card. Empty state: Nothing is waiting on you. Abliterated shows Approvals: off; the chat Approve path still works."
        ),
        "1.27.0" to listOf(
            "Workflows screen: make and edit your own workflows from plain steps. Pick a trigger (daily at a time, every N hours, on open, or manual), add, remove, reorder and turn steps on or off. The Local Reach Workshop flow is the default and edits the same way.",
            "Mesh view: a real canvas draws each workflow as rounded nodes and curved links with arrows. Nodes show waiting, running, done, failed or skipped, with one line of what happened last time.",
            "Tap any node for a detail card: what it is, its instruction, last result, how long it took, and a link to the matching step row in chat.",
            "Closed-app auto-start: Android now uses a system alarm and a foreground service with a notification, so the daily Local Reach Workshop run starts even when Rook is closed. It stops after 20 minutes at most, skips if there is no network, and never runs in Abliterated mode. The schedule comes back after a reboot.",
            "Healthier outreach: when a lead has no public email, the run uses the real contact route it has (contact form URL or listed phone) and shows it on the draft and approval card. It never makes up an email and never calls or sends by itself.",
            "Local Reach Workshop repo: no local-reach-leads repo exists; Rook keeps using the public local-reach-workshop repo."
        ),
        "1.26.0" to listOf(
            "Local Reach Workshop workspace with its own memory, separate from chat memory: what it sells, prices, Cleveland area, real leads, demos, drafts, what worked, what failed, and run history.",
            "Plain money view shows total earned, pending, and the real count of leads, demos and drafts. It shows $0.00 and zeros until real money or real leads happen.",
            "Real tools: Tavily web search, Stripe payment link/list/read/refund, and AgentMail inbox, drafts and sends. Any send, payment link or refund waits for your yes on an approval card with the exact amount, recipient, subject and full text.",
            "Daily auto-start at a time you can change, plus Run now. It starts only in Normal mode with a network when no other turn is running, and never in Abliterated mode.",
            "First money loop: real Cleveland leads, one premium demo page opened in the browser card, and an outreach draft waiting for approval. Nothing is sent by itself.",
            "Workflow is stored as nodes and links, ready for the visual canvas in piece 28. Model fallback from 1.25.0 still carries a run through when a provider fails."
        ),
        "1.25.0" to listOf(
            "If a model is busy or does not answer, Rook now retries it once and then switches to another model (Gemini, then NVIDIA, then Kitani) and finishes your task.",
            "Tool steps now read like plain English, for example Opening page: insa.com menu. You can tap Details on a step to see the technical detail.",
            "When the model gives a short reason for a step, it shows above the step in the model's own words.",
            "Rook checks for updates when you come back to the app (at most every 10 minutes, or after 30 seconds away). Tap Skip to hide a version.",
            "This What's new card appears once after an update."
        ),
        "1.24.0" to listOf(
            "Timers and reminders on the phone and on Windows: one-shot or repeating.",
            "Team helpers get a time limit and one retry with a smaller brief.",
            "Grok Bot parity audit in docs/GROK-PARITY.md."
        )
    )

    /** Notes for a version, bundled offline; parsed CHANGELOG notes win when they exist. */
    fun notes(version: String, changelogMarkdown: String = ""): List<String> {
        val fromChangelog = UpdateRules.notesFromChangelog(changelogMarkdown, version)
        if (fromChangelog.isNotEmpty()) return fromChangelog
        return BUNDLED[version.trim()] ?: listOf("Bug fixes and small improvements.")
    }

    fun body(version: String, changelogMarkdown: String = ""): String =
        notes(version, changelogMarkdown).joinToString("\n") { "• $it" }
}
