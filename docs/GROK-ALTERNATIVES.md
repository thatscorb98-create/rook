# Grok Bot alternatives: how they organize options, and Rook piece 44

Piece 44, December 2026. This is the study behind the options cleanup. Every quote below is copied from a public page or repository file, with the URL next to it. Where a feature could not be confirmed from public text, it is marked **not verified**.

The target shape is MausBot's seven words: **Bot, Conversation, AI, Computer, App, Automation, Approval**. Rook uses plain names it already shows: **Bots, Chat, AI, Computer, Apps, Automations, Approvals, Settings**.

## 1. MausBot

Sources:

- https://docs.openmausbot.com/docs/getting-started/how-it-works
- https://docs.openmausbot.com/docs/bots/create
- https://docs.openmausbot.com/docs/getting-started/quick-tour

**Main areas.** MausBot puts bots in the sidebar and explains the whole app with seven words:

> "The seven words you need, and where your work happens."
>
> "1. Bot An agent with a name, a job and its own memory. MausBot, at the top, leads the others."
> "2. Conversation Where you ask and it answers. Start a new one for each separate subject."
> "3. AI What a bot thinks with. You bring it: Claude, ChatGPT, Grok or another."
> "4. Computer Where a bot works: this computer, a browser, or a desktop of its own."
> "5. App What a bot can reach, such as Gmail or Notion. Off until you connect it."
> "6. Automation Work that starts by itself: every morning, or when something happens."
> "7. Approval When a bot stops to ask you. Those wait in your Inbox."

**Per-bot settings.** One page per bot, opened from the bot's picture at the top of its chat then the gear:

> "Or click the bot's picture at the top of its chat, then the gear."

> "| **Instructions** | The job, and your rules for it |"
> "| **Model** | The AI it thinks with |"
> "| **Voice** | How it takes calls, and how long its answers are |"
> "| **What it remembers** | Its notes |"
> "| **Skills** | Ways of working it can repeat |"
> "| **Working folder** | Where its files are |"
> "| **Where Vera works** | This computer, or one of its own |"
> "| **Apps it can use** | Gmail, Notion and others |"
> "| **Vault** | Logins it can use |"
> "| **Access** | What it may do without asking |"

**New bot, duplicate, pause, archive.**

> "Click the + at the top of the sidebar, then **New bot**."
> "**Duplicate**, under **More**, copies its instructions, AI and picture. Chats, memory, skills and automations stay with the first bot."
> "**Pause bot**, under **More**, stops the bot and its automations until you choose **Resume bot**."
> "**Archive** takes it off the sidebar and keeps its chats."
> "**Delete bot** removes it for good, with its chats, files, memory and automations."

**Where the rest lives.** Models live in AI (`/docs/providers`); Vault is under Security (`/docs/security/passwords`); Apps are connected apps (`/docs/connected-apps`); Automations are their own area; Approvals wait in the Inbox. Simple/Advanced keeps technical controls out of the way:

> "**Advanced mode**, at the bottom of **Settings**, shows every technical control: more approval levels, token counts, and tools for builders. Turning it on or off never deletes anything."

**Things Rook does not have yet:** duplicate/template bots, pause bot, an Inbox that gathers waiting approvals across bots, per-bot working-folder/computer choice, per-bot access controls, voice, Vault credentials usable by a bot without showing them, and "Where Vera works" with a cloud/own server option. Rook has Automations, Approvals, Vault and groups, but they were split across old tabs.

## 2. Rakazo

Source: https://rakazo.com/docs/bots-and-chats

**Main areas and bot settings.** Rakazo puts bots in the sidebar, uses the account menu for Artifacts and templates, and keeps per-bot settings behind the bot name. On mobile it uses a profile then Edit:

> "On web and desktop, click the bot's name at the top of the chat to open its settings. On mobile, tap the bot's name to open its profile, then tap **Edit** to open **Chat settings**."
>
> "- **Name** and avatar: pick a shape and color, or upload an image."
> "- **Notifications**: **When it finishes or needs input**."
> "- **Open work**: the to-do list the bot keeps for itself. You can add, complete or remove items."
> "- **Memory**: what the bot has written down."
> "Under **Advanced**:"
> "- **Model** and **Thinking**: override the model for this bot."
> "- **Computer**: **Team** or **Private**."
> "- **Voice**: **Read replies aloud** and the bot's voice."
> "- **Permissions**: **Allow cross-space bot communication** ... and **Manage other bots**."
> "- **Instructions**: the bot's standing instructions."
> "- **How other bots see it**: a short description other bots read when deciding whom to ask."
> "- **Tools**: **Disable a tool** the bot should never use."

**Where the rest lives.** Model choice is per bot under Advanced, with a global Models page (linked from that list). Approvals are cards in chat, not a whole-app tab in this page. Memory, files, pages and skills each have their own docs area. Activity and Artifacts live in the sidebar/account menu:

> "**Activity** in the sidebar lists every run, with search by bot name and filters for status and date."
> "**Artifacts** in the account menu lists every file bots have made, with search and a date filter."

**Features Rook lacks:** per-bot model/thinking override, per-bot tool disabling, per-bot computer choice, instruction history with restore, open-work to-do list per bot, bot templates/share as template, side chats (`/btw`), artifacts search/filter across all bots, follow-ups. Approved memory scope is a Settings choice, not a per-bot switch.

## 3. OpenGrokBot

Source: https://github.com/Crepald-01/OpenGrokBot (README.md; `GUIDE.md` returned 404 at the raw path on the checked branch, so only README text is quoted)

**Main areas.** A Home dashboard plus Settings pages, with Bots as first-class teammates:

> "**Home dashboard.** One screen for the whole team: what needs you, who is working, token use for the week and recent actions."
> "`Ctrl+K` opens a command palette, `Ctrl+1`-`9` jump to a Bot, and Settings > App lets you pick an accent colour, density and text size."

**Models, apps, automations, approvals, vault.**

> "**Bring your own model.** Anthropic or any OpenAI-compatible endpoint (OpenAI, OpenRouter, Groq, Ollama, LM Studio, vLLM...). Models are **detected from your provider** and offered in a dropdown, and every Bot can use its own provider and model."
> "**Plugins and MCP.** Built-in Gmail, Google Calendar, Slack, Notion, Linear, Jira, GitHub and a generic REST connector, plus declarative or Python plugins and any MCP server."
> "**Automations.** Routines run a skill on a schedule. **Workflows** pass work down a pipeline of Bots (`{{previous}}` is the last step's result)."
> "**Approvals** | Sending, submitting, purchasing, deleting, overwriting, running unfamiliar commands, installing, downloading, logging in, granting a connector, and creating routines all ask first. Purchases, logins, connector access and anything outside the workspace are never auto-approved."
> "**Auto Review** | Optional per-Bot mode where a reviewer model auto-approves only clearly low-risk actions. It fails closed."
> "**Credentials** | Stored in Windows Credential Manager. Bots never see them: connector credentials are applied outside the model."

**Per-bot settings.**

> "Press **New Bot**, pick a role (or describe your own), and send it a task."
> "A single Bot can use a different model under *Edit Bot > Model*."

**Features Rook lacks:** model auto-detection from provider, per-bot Auto Review, per-bot network allow/deny policy, prompt-injection wrapping, action log export JSON/CSV, insights and diagnostics, backup/restore zip, daily digest, cost estimates, knowledge base, Playwright browser with per-bot tabs, remote/Docker mode, Slack/Discord/Telegram alerts, branch conversation, phone PWA. No separate password Vault page was verified in the public README; credentials are in Windows Credential Manager.

## 4. RokBot

Source: https://github.com/Burakceliks/rokbot (README.md, Chinese; English translation in brackets)

**Main areas.** Admin backend is split into independent pages:

> "**管理后台分页**：管理后台按概览、模型、用量、客户端、设备、Bot、账号、系统分成独立页面，左侧导航，每页只加载自己的模块，窄屏下折叠为菜单。"
>
> [Admin backend pages: overview, models, usage, clients, devices, bots, accounts, system as separate pages with left navigation; collapses to a menu on narrow screens.]

**Per-bot settings and bot self-management.**

> "**场景模型路由**：输入建议、上下文压缩、记忆提取、自动审核、子 Agent、定时任务 6 个场景可以各用一个模型和思考强度，单个 Bot 也能单独指定。"
>
> [Scenario routing: 6 scenarios can each use a model and thinking level, and a single Bot can also specify its own.]
>
> "**Bot 详情里的画布列表**：在 Bot 详情页查看、打开和管理这个 Bot 创建的所有画布。"
>
> [Canvas list in Bot details: view, open and manage all canvases created by this Bot on the Bot details page.]
>
> "**记忆**：Bot 可以在自建 Host 上更新和回忆长期记忆。"
> "**例程**：Bot 能自己修改例行任务并查看执行记录。"
> "**写技能**：Bot 可以为自己编写和更新技能。"
> "**新建 bot**：Bot 能直接创建新的 Agent。"

**Approvals, keys, computer.**

> "**不用开端口**：由客户端主动连接 Host，你的电脑不需要对外开放端口；敏感操作先经自动审核和审批卡片。"
>
> [No open ports: the client connects to the Host; sensitive actions go through Auto Review and approval cards first.]
>
> "**数据在自己的机器上**：... 对话、文件、配置和 API Key 都存在本地数据卷，全端关闭遥测。"
>
> [Data on your own machine: conversations, files, config and API keys are stored in local data volumes; telemetry off on all clients.]
>
> "**Bot 的电脑**：内置 Linux 桌面容器，Bot 在里面操作时你可以通过 VNC 实时查看和接管。"
>
> [Bot's computer: a built-in Linux desktop container you can watch and take over over VNC.]

**Features Rook lacks:** per-bot model/routing and thinking level, usage report with CSV export, canvas apps hosted by your own Host, bot self-management (create bot, edit memory/routines/skills), remote Linux desktop with VNC, migration from Grok Bot data. **Vault:** no separate password Vault page was verified; keys and data are in local Docker volumes according to the README.

## 5. Codync

Source: https://github.com/raoqu/Codync (README.md)

**Main areas.** Bots are the home unit, with one persistent chat each and threads for long work:

> "Codync turns the coding agents on your computer — Claude Code, Codex, Cursor, Pi, OpenCode, Grok Build, Gemini, Copilot, Hermes Agent and ~40 more — into persistent *bots* you delegate to from your iPhone, Mac, Windows PC, Linux desktop or any terminal, the way you'd message a colleague. Pick who, say what, put the phone away."
> "You get a notification when a bot finishes or needs your approval."

**Per-bot settings.**

> "- **Bots** have a name, a character avatar, standing instructions, an agent backend, a folder of their own plus the project folders they send work to, and a permission policy."
> "Each bot has **one persistent chat**, where you can reply to any message..."
> "**Many bots, one team.** Run as many bots as you like side by side, each with its own agent, folders and approvals, all working at once. Put several in a **group chat** and they answer in turn, like a team channel; `@name` picks who replies."

**Approvals, models, usage, computer.**

> "**The chat only shows what matters**: your messages, each turn's final reply, approval cards and notices. Every tool call, diff, plan and thought is one tap away in *Full conversation*."
> "**Usage limits** are read on your computer, without a model call, for the agents your bots run and any others you turn on in the Usage screen."
> "**Remote screen.** See and control your computer from the iPhone over WebRTC (hardware H.264), and let bots use the screen themselves through the built-in `computer` tool."

**Where apps/automations/vault live.** Apps are coding-agent backends and a built-in `team` MCP server; routines run on threads. No separate connected-apps marketplace, automation builder or password Vault was verified in the README.

**Features Rook lacks:** per-bot agent backend, per-bot folder and project list, per-bot permission policy, threads for long work, group @mention turn-taking with 3 rounds (Rook has groups and lead check-in already), remote screen WebRTC, voice calls, usage limits screen, export/import zip, pairing codes for devices, terminal UI.

## 6. Nuphos

Source: https://docs.nuphos.ai/use/desktop-tour (and linked concepts/connectors pages)

**Main areas.** Sidebar has three tabs plus a Connectors button; Inbox collects everything waiting; side panel holds tabs per chat:

> "The sidebar on the left has three tabs:
> * **Bots** lists your Bots and the Group Chats you're in. A Bot is a teammate that remembers your work.
> * **Tasks** lists your Tasks. A Task is a one-off job you hand to an AI tool like Claude Code or Codex.
> * **Inbox** collects everything that needs your answer."
> "Click **New** to create a **New Bot** or a **New Group Chat**. ... The **Connectors** button at the bottom lets your Bots reach your tools."

**Approvals and computer.**

> "The **Inbox** collects everything waiting on you:
> * questions and choices from your Bots and Tasks
> * tool calls a Bot is waiting for you to allow
> * teammates' requests to use a computer you shared"
> "Not ready to answer? **Snooze** sets a question aside for an hour, until tomorrow at 9:00, or until next Monday at 9:00. It comes back to the Inbox then. **Dismiss** closes it without an answer."
> "Press **⌘J** to open the side panel next to a chat. It holds that chat's browser tabs, its remote desktop, artifacts and terminals."

**Updates and settings.**

> "**Settings** → **Updates** shows the update status and download progress."
> "Choose the app's language in **Settings** → **Appearance** → **Language**..."

**Features Rook lacks:** one Inbox with snooze/dismiss for approvals and questions, Tasks for one-off coding-agent jobs, per-chat side panel with browser tabs, remote desktop, artifacts with versions/share links, terminals, dashboards/designs, team/shared computers, language picker. Per-bot settings page and a separate Vault page were **not verified** in the desktop tour.

## 7. What Rook had before piece 44 (inventory)

Phone's side menu mixed whole-app controls with one-off screens, and Settings hid only some of it. Desktop's top bar had 13 tabs. These are the old homes and where each thing opens now.

| Area | Screen or option | Old home (phone) | Old home (desktop) | New home (piece 44) |
| --- | --- | --- | --- | --- |
| Bots | Bots as contacts, New bot, archive, group chats | Side menu "Projects" -> Bots; Bots tab | Groups tab / Bots list | Bots hub (`OptionsActivity` area / `hub-bots`); contacts and New bot |
| Bots | One bot's instructions, name, job, colour, lead, notify | Bots row "Edit" form | No one-bot page (bot fields edited during create/group) | Bot settings page (`BotSettingsActivity` / `botSettingsView`), opened by "Settings" on a bot |
| Bots | Per-bot memory, skills, library, pages | Bots row "Skills" / "Library"; Memory only held Rook | Memory tab (Rook only), Library tab, no bot page | Bot settings links: Memory (`bot_id`), Skills, Library/pages filtered to bot |
| Chat | Chat, contacts, past chats | Main chat, side menu contacts and past chats | Chat tab, bot chat | Chat tab/stay in app; bot "Chat with this bot" |
| AI | Models, Test models, last calls, Add provider | Settings -> Models card -> Models; custom endpoint in Settings | Models tab | AI hub (`area=ai` / `hub-ai`) -> Models |
| Computer | Browser card control | Inside chat attachments (browser card) | Not on desktop (links open externally) | Computer hub -> Browser card control (chat) |
| Computer | Vault | Side menu "Vault" / "Vault: off" | Vault tab | Computer hub -> Vault |
| Computer | My email inbox | Side menu "My email"; Settings -> My email | Settings -> My email | Computer hub -> My email (also Settings row) |
| Computer | Library, files | Side menu "Library"; Bots Library tab; Files in Settings | Library tab; Settings paths/files | Computer hub -> Library, Files; bot page -> Library/pages |
| Apps | Connected apps | Side menu? Connectors/tools screens (GitHub, Google, MCP, payment) | No MCP screen; Connect in chat | Apps hub (`area=apps` / `hub-apps`) -> Connected apps, MCP server URL |
| Automations | Schedules/routines, triggers, workflows | Side menu Automations, Triggers, Workflows | Timers, Triggers, Workflows tabs | Automations hub -> Schedules, Triggers, Workflows |
| Automations | Group lead check-in | Rules / group cards | Rules tab (check-in card) | Automations hub -> Lead check-in (opens Rules/check-in) |
| Automations | Workshop, Dashboard | Side menu Local Reach Workshop, Dashboard | Workshop, Dashboard tabs | Automations hub (links kept) |
| Approvals | Approval cards history | Rules / chat approval cards | Rules tab / chat approval cards | Approvals hub -> Approval cards (`rules`) |
| Approvals | Auto Review rules, run log | Side menu "Rules" / "Rules: off" | Rules tab | Approvals hub -> Auto Review rules, Run log |
| Settings | Look | Chat top Normal/Abliterated controls | Settings tab -> Local model (Abliterated) / theme | Settings hub -> Look; Settings screen |
| Settings | Abliterated mode | Chat top controls | Settings tab | Settings hub -> Abliterated |
| Settings | Updates and What's new | Chat top / Settings about | Settings tab -> App updates | Settings hub -> Updates and What's new |
| Settings | Sync | Settings -> Sync | Settings -> Sync | Settings hub -> Sync |
| Settings | Data and wipe | Settings -> Files / data screens | No desktop wipe | Settings hub -> Data and wipe (phone files/data; desktop opens Settings) |
| Settings | Screen control, app lock, laptop control, model routing, built-in keys, paths, connection check | Settings | Settings | Settings hub -> Settings (all old rows kept) |
| Settings | Groups off in Abliterated | Side menu "Groups: off" | Group chat rules | Bots hub -> Group chats (off in Abliterated) |

Old buttons still work: phone's side-menu gear and Settings row open `OptionsActivity`; Bots "Edit" now opens the bot settings page; old screens (`SettingsActivity`, `RulesActivity`, `RoutineActivity`, etc.) remain directly callable and are what the new hub rows open. Desktop old views (`groups`, `groupChat`, `memory`, `timers`, `library`, `workshop`, `dashboard`, `workflows`, `triggers`, `vault`, `models`, `rules`, `settings`, `botChat`, `memory`) remain callable; `showView` maps them to the right top tab through `Nav.tabForView`.

## 8. Feature gap list for Rook, best first

Free means it needs no paid API and can be tested on this VM or in CI with the existing Node/Kotlin tests and the Xvfb Electron setup. Items marked paid need a live provider key for a full check.

1. **Per-bot model override (free, testable). — done in piece 45.** Pick which model this bot uses, falling back to the whole-app chain. Rakazo and OpenGrokBot both do this on the bot page; Rook's bot page now has its own Model choice, Models shows which bots use which model, and fallback is shown in chat and Last calls. Tested with a local fake OpenAI-compatible server on desktop and in Kotlin tests.
2. **Per-bot Apps/Vault permissions and tool switch (free, testable). — done in piece 46.** Each bot's Settings page now has a Permissions section with Apps, Vault entries and Tools switches. Empty deny lists mean everything is allowed, so existing bots keep every power. Chats, group chats, helpers, schedules, triggers and workflows enforce them; a blocked call shows one clear line naming the bot and what was blocked, adds a run log row, and is not retried. Bots can read saved Vault login details (never the password) through `vault_get`. Tested with real blocking on desktop and in Kotlin.
3. **Approval Inbox with history, snooze and dismiss across bots (free, testable). — done in piece 47.** One list of waiting approval cards and questions from every bot, with approve/deny, snooze, dismiss and a plain history. Nuphos Inbox, MausBot Approval Inbox, Codync approval cards. Rook has approval cards and a run log, but not one cross-bot waiting list. Test with stored approval records.
4. **Bot templates and duplicate/pause/export (free, testable). — done in piece 48.** Start from Blank, Researcher, Writer, Coder, Planner or Errand runner, change anything, duplicate without chats or memory, pause a bot and its automations, and export/import one .rookbot file with no keys, chats, memory or Vault values. Tested on phone and desktop.
5. **Per-bot Auto Review (free, testable). — done in piece 49.** Each bot's Settings page now has Auto Review with **Off** (default) or **Reviewer for this bot**. The reviewer can auto-approve only this bot's low-risk actions; medium and high risk still go to the Approval Inbox and chat card. Missing model, failure, timeout or unclear reply fails closed and the action waits. Global rules stay first, and the run log / inbox history show **Auto Review (global)** or **Auto Review (this bot)**. Abliterated keeps it off and approves nothing.
6. **Instruction history with restore (free, testable).** Keep earlier versions of a bot's instructions and let the user restore one. Rakazo has instruction history. Store text snapshots per bot and test round-trip.
7. **Open-work to-do list per bot (free, testable).** A short self-managed list the user can add/complete on the bot page. Rakazo "Open work". Store per-bot rows, no model call needed for UI/tests.
8. **Usage and last-calls report per bot, export CSV (free, testable).** Cut the existing last calls/usage records by bot and export CSV. RokBot and Codync have usage pages. No provider key needed for stored records.
9. **Knowledge base search over notes and files (free, testable).** Index local notes/text/Word files for keyword search and quoting, no model call. OpenGrokBot knowledge base. Needs file parsing and search tests.
10. **Grok Bot migration/import (free, testable with fixtures).** Read an export of Grok Bot bots, memory, skills and routines, preview and import without duplicates. RokBot and MausBot both ship migration. Test with small fixture files; real exports are private.
11. **Remote screen / own-computer choice per bot (partly paid/hardware).** MausBot "Where Vera works", Rakazo Team/Private computer, RokBot VNC desktop, Codync remote screen. Rook's phone has screen control; a per-bot choice and a remote desktop need a host and are not testable end-to-end on this VM.
12. **Provider model auto-detection (free with local fake server).** Ask an OpenAI-compatible provider for its model list and offer it in a dropdown, as OpenGrokBot does. Test against a local stub; a real provider check needs a key.
13. **One side panel per chat with browser tabs, artifacts versions and terminals (free UI, browser work heavier).** Nuphos pattern. Rook has browser card and Library; this would be a larger piece and needs Electron interaction tests.
14. **Snooze/dismiss, quiet hours, Do Not Disturb and notification history (free, testable).** OpenGrokBot and Nuphos pattern. Rook has per-bot notify today.

Next free items to queue first: **6 instruction history with restore, 7 open-work to-do list per bot, 8 usage and last-calls report per bot.** (Item 1 per-bot model override shipped in piece 45; item 2 per-bot permissions shipped in piece 46; item 3 approval Inbox across bots shipped in piece 47; item 4 bot templates/duplicate/pause/export shipped in piece 48; item 5 per-bot Auto Review shipped in piece 49.) New focus from Corbin (piece 50): make Local Reach Workshop profitable; the event log and dashboard foundation shipped in piece 50, with the next LRW pieces listed in section 15.

## 9. What piece 44 changed in Rook

- Phone: new pure `Nav.kt` (`OptionsMap`) and `OptionsActivity` master Settings hub plus area hubs, and `BotSettingsActivity` as one page per bot. Side menu now lists Bots, Chat, AI, Computer, Apps, Automations, Approvals, Settings; gear opens the master hub. Bots "Edit" became "Settings"; Memory accepts an optional `bot_id`.
- Desktop: new pure `src/lib/nav.js`; top bar now Chat, Bots, AI, Computer, Apps, Automations, Approvals, Settings; `hubView` renders area hubs and `botSettingsView` renders one bot's page. Main process gained `rook:botCreate` and `rook:botUpdate`; memory returns bots with notify/lead and per-bot facts. Old views remain callable and top tabs are chosen with `Nav.tabForView`.
- Versions: phone `1.41.0` / versionCode `61`; desktop `0.20.0`, tag `desktop-v0.20.0`.
- Not changed: no new feature was added beyond navigation, the per-bot page, and fixes a move needed. Per-bot model/apps/vault rows link to shared screens because no per-bot override exists yet.

## 10. What piece 45 changed in Rook

- Phone: new pure `BotModels.kt` (`BotModelRules`); `Endpoint.botOverride`; `Bot.model`; DB version 14 migration adds `bots.model` default `''`; sync bots kind carries `model` (older records default `''`). Bot Settings has a Model radio group; Models screen lists **Bots and their models** and `Used by bots:`; changing/deleting a custom provider clears bot choices that used it. Bot chat, group replies, handed-out pieces, routines, jobs, triggers, Workshop runs and compare workers resolve the bot's own model first, with the shared chain after it. Abliterated keeps **Models: off**.
- Desktop: new pure `src/lib/bot-model.js` with the same rules and words; memory/nav/sync carry `model`; `agent.js` starts on the override, switches to the shared chain and emits the bot fallback line with purpose ` · fallback`; `main.js` routes Rook chat/routines/workflows, group replies and handed-out pieces by bot model, adds Models usage lines/`usedBy`, clears bot choices on provider edit/delete; `app.js` adds the bot Model select and Models usage card. Versions: phone `1.41.1` / versionCode `62`; desktop `0.21.0`, tag `desktop-v0.21.0`.

## 11. What piece 46 changed in Rook

- Phone: new pure `BotPermissions.kt` with the shared Apps catalog, 102 tool names, defaults and block lines; `Bot` gained `denyApps`, `denyVault`, `denyTools`; DB version 15 migration adds the three columns with empty defaults; sync bots kind carries them and older records default to empty. `BotSettingsActivity` has a Permissions card with Apps, Vault entries and Tools checkboxes and the default line; Abliterated shows **Apps: off**, **Vault: off**, **Tools: off**. `ToolRunner` checks tool/app switches before any dispatch and handles new `vault_get` (metadata only, never the password), blocked attempts go to chat and the Auto Review run log. Chat, helpers, handed-out pieces and group chats pass a chat-line callback.
- Desktop: new pure `src/lib/bot-permissions.js` with the same apps, 102 tool names, words and block lines; memory/nav/sync carry the three deny lists and old data defaults to empty; bot Settings renders the same Permissions card; `main.js` adds `rook:botPermissionOptions`, the `vaultTool` lookup and a shared run-log writer; every `ToolRunner` gets permission gating, vault lookup and an `onBlocked` callback for chat/group lines and the run log. Versions: phone `1.41.2` / versionCode `63`; desktop `0.22.0`, tag `desktop-v0.22.0`.

## 12. What piece 47 changed in Rook

- Phone: new pure `ApprovalInbox.kt` with `ApprovalInboxRules` (same words, risk labels, snooze times, history lines, empty and off lines) and `ApprovalInboxController`, plus `ApprovalInboxActivity` and a top-bar approvals button with count badge. `Approvals.kt` records now carry bot, chat, risk and snooze; `ApprovalStore` adds full insert, snooze, due waiting and history entries. DB version **16** migration adds the columns to old databases and copies old decided rows into kept `approval_history`. `ToolRunner` tags every approval with the bot and chat. Approve/Deny from the inbox resolves the live `ApprovalRegistry` waiter or replays a restored action; Dismiss cancels the live gate; Snoozed rows return when due. Approvals hub row, side menu, top bar and chat card show waiting counts. Abliterated shows **Approvals: off** and the existing chat Approve path still works with transient cards. Approvals and history sync inside the existing `rules` kind (`recordKind`) so `SyncRules.KINDS` stays 10 and old clients ignore them safely.
- Desktop: new pure `src/lib/approval-inbox.js` (`ApprovalInboxRules`, `ApprovalInboxStore`, `ApprovalInboxService`); `memory.json` gains `approvals` and `approvalHistory` arrays; approvals and history sync inside the existing `rules` kind with no new sync kind. `main.js` routes `askApproval` through the service so the approval modal and the Approval Inbox act on the same live promise; adds `rook:inboxGet/Approve/Deny/Snooze/Dismiss`. Renderer adds the Approval Inbox view, hub row badge, tab badge, top-bar button and card window waiting badge; Auto Review rules and run log stay where they were. Abliterated shows **Approvals: off**. Versions: phone `1.41.3` / versionCode `64`; desktop `0.23.0`, tag `desktop-v0.23.0`.

## 13. What piece 48 changed in Rook

- Phone: new pure `BotTemplates.kt` with the six templates (Blank, Researcher, Writer, Coder, Planner, Errand runner), `uniqueCopyName`, `duplicate`, `.rookbot` JSON `exportJson`/`importBot` and `BotPauseRules`; `Bot` gained multi-line `instructions` and `paused`; DB version **17** migration adds both columns. The new bot form in `BotsActivity` has template chips, instructions, model choice and app/tool permission toggles, plus Import bot. `BotSettingsActivity` gains instructions, a Bot actions card (Pause bot/Resume, Duplicate bot, Export bot, Import bot) and the no-secrets line. Pausing skips routines, jobs, triggers, workflows, LRW and lead check-ins and cancels/re-arms them on pause/resume without deleting anything; a paused bot's chat shows `This bot is paused.` with a Resume button. Sync bots kind carries `instructions` and `paused` and `KINDS` stays 10. Abliterated keeps Bots off.
- Desktop: new pure `src/lib/bot-templates.js` with the same templates, duplicate, pause words and `.rookbot` export/import; memory/nav/sync/prompt carry `instructions` and `paused`; `main.js` adds `rook:botTemplates`, `rook:botDuplicate`, `rook:botSetPaused`, `rook:botExport`, `rook:botImport` with save/open dialogs and pause gates on LRW, workflows, triggers, check-ins and the trigger timer; renderer New bot has template chips, instructions, model select and permission toggles, Settings has the Bot actions card, hub cards show `Paused`, and bot chat shows `This bot is paused.` with Resume. Versions: phone `1.41.4` / versionCode `65`; desktop `0.24.0`, tag `desktop-v0.24.0`.

## 14. What piece 49 changed in Rook

- Phone: `Bot.autoReview` (`off` default, `reviewer`) stored in `bots.auto_review`; DB version **18** migration adds `bots.auto_review`, `auto_review_log.source` and `approval_history.source`. `AutoReviewRules` adds the mode normalizer, reviewer prompt, exact one-word `APPROVE`/`DENY` parser, low-risk eligibility and source labels. `ApprovalGate` checks global rules first (logging `Auto Review (global)` and writing auto history with that source), then for a bot with `reviewer` and a low-risk request calls the reviewer under a 12 s timeout; only a clear decision auto-approves or auto-denies, otherwise the normal approval card waits. Reviewer model uses the bot's model choice / shared chain through `BotModelRules.resolve`. `BotSettingsActivity` has an Auto Review card with `Off` and `Reviewer for this bot`, help text and source words; save writes the field. Run log and Approval Inbox history show the source label. Templates/duplicate/export/import and sync bots carry `autoReview` (old files/records default `off`). Abliterated skips reviewer and logs nothing.
- Desktop: `AutoReviewRules` and new `AutoReviewGate` mirror the phone rules; global rules first, then per-bot reviewer only for low risk, exact one-word reply, timeout and failure return null so `askApproval` falls through to the waiting card. `main.js` uses the bot model endpoints with a 12 s aborted call, records auto decisions in Approval Inbox history with source, and `approval-inbox.js` shows the source in history lines. `memory.js`, `nav.js`, `sync.js`, `bot-templates.js` and IPC carry `autoReview`; renderer Bot Settings adds the Auto Review card with the same words, run log shows the source label. Fixed a Piece 48 desktop wiring bug found in the GUI run: `rook:botTemplates` returned function fields that Electron IPC cannot clone, which left the Bots page blank; it now returns plain strings via `BotTemplates.publicPauseRules()` with a test.
- Versions: phone `1.41.5` / versionCode `66`; desktop `0.25.0`, tag `desktop-v0.25.0`. Backup branch `backup-before-p49-bot-auto-review` at `edb2a1284fb2f7f46f05d0e7d02dbd43675ec1f4`. Proof screenshots and report in `docs/proof-p49/`.

## 15. What piece 50 changed in Rook

- Phone: new `LrwEvents` and `LrwMetricsRules` in `LrwMetrics.kt` with the 18 LRW event kinds, reply sorter values, normalization, ref dedupe and event-log-only metrics. Workspace `events` list; SQLite `lrw_events` table with DB version **19** migration (`MemoryDb.VERSION = 19`); `LrwStore` mirrors events on save. Real paths write rows from `lrw_save_lead` (new lead only), `lrw_make_demo`, `lrw_save_draft`, approved `mail_send`, `stripe_payment_link`, paid `stripe_get_payment` / `stripe_list_payments` (once per payment id), `markRun` ok/failed, and new `lrw_log_event`. `DashboardActivity` and a new Canvas `LrwTrendGraphView` show Today / 7 / 30 / 90 days, the ten top numbers, four rates, what changed and five trend graphs; empty log shows the exact empty line. Abliterated reads and writes nothing.
- Desktop: new pure `src/lib/lrw-metrics.js` with the same periods, numbers, rates, what-changed line and graph buckets; `lrw.js` adds event kinds, normalization, ref dedupe, workspace `events` (old records default to `[]`) and run events. `lrw-tools.js` writes the same real paths and adds `lrw_log_event`; `main.js` `rook:lrwDashboard` accepts a period and returns `metrics`; `renderer/app.js` draws the dashboard and five line graphs with dashed second lines, with CSS for metric/rate/legend cards and 640px reflow.
- Versions: phone `1.42.0` / versionCode `67`; desktop `0.26.0`. Backup branch `backup-before-p50-lrw-dashboard` at `3ec8d4fc2625eaa71cfe266b4f2d759c7d8bd4cd`. Proof screenshots and report in `docs/proof-p50/`.

Next three LRW pieces, best first:
1. **Approved outreach and follow-up loop** — send approved drafts through their real route and run scheduled follow-ups, writing message/email/follow-up and reply sorter events so the dashboard fills from real work.
2. **Deal and Stripe invoice tracking** — link a won demo to a Stripe payment link, auto-log deal won, invoice sent and invoice paid from real Stripe data, and show unpaid invoices with one-tap follow-up.
3. **Lead pipeline and next-step board** — one list per lead with its latest event and next action, plus one-tap logging for calls, visits, meetings, replies and deal outcomes.
