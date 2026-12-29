package com.corbin.pocketagent

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** Piece 64: one Alarms screen on the phone: chat-made and form-made alarms, reminders, timers and wake-ups. */
class AlarmsActivity : RookScreen("Alarms") {
    private var statusLine: String = ""
    private lateinit var engine: AlarmEngine
    private lateinit var timeField: EditText
    private lateinit var labelField: EditText
    private lateinit var promptField: EditText
    private lateinit var typeSpinner: Spinner
    private lateinit var repeatSpinner: Spinner
    private lateinit var botSpinner: Spinner
    private var botList: List<Bot> = emptyList()
    private val timerViews = HashMap<Long, TextView>()
    private val handler = Handler(Looper.getMainLooper())
    private val tick = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            val alarms = try { engine.alarms().associateBy { it.id } } catch (e: Exception) { emptyMap() }
            var active = false
            for ((id, tv) in timerViews) {
                val a = alarms[id] ?: continue
                if (!a.enabled) { tv.text = "off"; continue }
                val due = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
                if (due <= 0) continue
                active = true
                tv.text = if (due > now) "${AlarmRules.remainingText(due - now)} left" else "ringing now"
            }
            if (active) handler.postDelayed(this, 500)
        }
    }

    private val kindNames = listOf("One time", "Every day", "Every weekday", "Every Monday", "Every Tuesday", "Every Wednesday", "Every Thursday", "Every Friday", "Every Saturday", "Every Sunday")
    private val kindValues = listOf("once", "daily", "weekdays", "weekly", "weekly", "weekly", "weekly", "weekly", "weekly", "weekly")
    private val kindDays = listOf(0, 1, 1, 1, 2, 3, 4, 5, 6, 7)

    override fun onCreateScreen() {
        engine = AlarmBridge.engine(this)
        engine.activeChannelId = ChannelPrefs.current(this)
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(tick)
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacks(tick)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        renderNow()
    }

    private fun spinner(values: List<String>, selected: Int = 0): Spinner = Spinner(this).apply {
        adapter = ArrayAdapter(this@AlarmsActivity, android.R.layout.simple_spinner_item, values).apply {
            setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
        setSelection(selected.coerceIn(0, (values.size - 1).coerceAtLeast(0)))
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) }
    }

    private fun fieldWithHint(hint: String, value: String = ""): EditText = field(hint, value).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) }
    }

    private fun addPermissions(now: Long) {
        val notifyOk = AlarmBridge.canNotify(this)
        if (!notifyOk) {
            val c = card()
            c.addView(label("Notifications are off", 16f, palette.textPrimary, true))
            c.addView(label(AlarmRules.NOTIFY_CARD_LINE, 14f, palette.textOnCard).apply { setPadding(0, dp(6), 0, 0) })
            val b = button("Allow notifications", true)
            b.setOnClickListener {
                if (Build.VERSION.SDK_INT >= 33 && ContextCompatCheck.needsPostNotification(this)) {
                    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 6401)
                } else {
                    try {
                        startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
                            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (e: Exception) { }
                }
            }
            c.addView(b, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
            addCard(c)
        }
        val exactOk = try { AlarmSystemOps(this).canExact() } catch (e: Exception) { true }
        if (!exactOk) {
            val c = card()
            c.addView(label("Exact alarms are blocked", 16f, palette.textPrimary, true))
            c.addView(label(AlarmRules.EXACT_CARD_LINE, 14f, palette.textOnCard).apply { setPadding(0, dp(6), 0, 0) })
            val b = button("Allow exact alarms", true)
            b.setOnClickListener {
                try {
                    val i = AlarmSystemSettings.exactSettingsIntent(this)
                    if (i != null) startActivity(i)
                } catch (e: Exception) { }
            }
            c.addView(b, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
            addCard(c)
        }
    }

    override fun renderNow() {
        handler.removeCallbacks(tick)
        timerViews.clear()
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            column.addView(label("Alarms are off in Abliterated mode.", 17f, palette.textPrimary, true))
            column.addView(label("No alarm, reminder, timer or wake-up is read, written or ringing here. Switch to Normal to open alarms.", 14f, palette.textSecondary).apply { setPadding(0, dp(6), 0, 0) })
            return
        }
        val eng = if (::engine.isInitialized) engine else AlarmBridge.engine(this).also { engine = it }
        val now = System.currentTimeMillis()
        val st = eng.state(now)
        val z = TimeZone.getDefault()
        column.addView(label("Everything that rings: alarms, reminders, timers and bot wake-ups.", 14f, palette.textSecondary))
        column.addView(label(AlarmRules.CLOSED_LINE, 13f, palette.textSecondary).apply { setPadding(0, dp(6), 0, 0) })
        column.addView(label("Times are shown in your time zone (${z.id}).", 13f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
        addPermissions(now)
        if (statusLine.isNotBlank()) {
            val c = card()
            c.addView(label(statusLine, 14f, palette.textOnCard))
            addCard(c)
        }

        // Add an alarm.
        val form = card()
        form.addView(label("Set an alarm or reminder", 16f, palette.textPrimary, true))
        form.addView(label("You can also just tell me in chat: \"wake me at 7\" or \"remind me in 20 minutes the oven is on\".", 13f, palette.textOnCard).apply { setPadding(0, dp(4), 0, 0) })
        typeSpinner = spinner(listOf("Alarm", "Reminder"))
        form.addView(typeSpinner)
        timeField = fieldWithHint("Time, like 7:00 am, 6:30 pm or 19:00")
        form.addView(timeField)
        labelField = fieldWithHint("What is it for? (optional)")
        form.addView(labelField)
        repeatSpinner = spinner(kindNames)
        form.addView(repeatSpinner)
        promptField = fieldWithHint("Wake a bot with a prompt (optional)")
        form.addView(promptField)
        botList = try { MemoryDb(this).bots().filter { !it.archived } } catch (e: Exception) { emptyList() }
        val botNames = listOf("No bot (just ring)") + botList.map { it.name } + if (botList.isEmpty()) listOf("Rook") else emptyList()
        botSpinner = spinner(botNames)
        form.addView(botSpinner)
        val add = button("Add alarm", true)
        add.setOnClickListener {
            val at = AlarmRules.parseUserTime(timeField.text.toString(), now, z)
            if (at == null) {
                statusLine = "That time is not clear. Try 7:00 am, 6:30 pm or 19:00."
                renderNow(); return@setOnClickListener
            }
            val kindIdx = repeatSpinner.selectedItemPosition.coerceIn(0, kindNames.size - 1)
            val kind = kindValues[kindIdx]
            val dow = kindDays[kindIdx]
            val type = if (typeSpinner.selectedItemPosition == 1) "reminder" else "alarm"
            val prompt = AlarmRules.clean(promptField.text.toString())
            val botIdx = botSpinner.selectedItemPosition
            val bot = if (botList.isEmpty()) AlarmBot(1, "Rook") else if (botIdx >= 1 && botIdx - 1 < botList.size) AlarmBot(botList[botIdx - 1].id, botList[botIdx - 1].name) else AlarmBot(1, "Rook")
            val labelIn = AlarmRules.clean(labelField.text.toString())
            val label = labelIn.ifEmpty { if (type == "alarm") (if (prompt.isNotBlank()) "wake ${bot.name}" else "wake up") else "reminder" }
            val cal = Calendar.getInstance(z, Locale.US).apply { timeInMillis = at }
            val spec = AlarmSpec(
                type = type, label = label, kind = kind, hour = cal.get(Calendar.HOUR_OF_DAY), minute = cal.get(Calendar.MINUTE),
                dayOfWeek = dow, fireAt = if (kind == "once") at else 0L, nextFireAt = if (kind == "once") at else 0L,
                whenText = "at ${AlarmRules.formatClock(cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE))}",
                wakePrompt = prompt, botId = bot.id, botName = bot.name
            )
            val res = eng.create(spec, now)
            statusLine = if (res.ok) res.message else res.error
            renderNow()
        }
        form.addView(add, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })

        val alarms = st.alarms
        if (alarms.isEmpty()) {
            val c = card()
            c.addView(label("No alarms yet.", 17f, palette.textPrimary, true))
            c.addView(label("There are no alarms, reminders, timers or wake-ups saved. Set one here or say \"wake me at 7\" in chat.", 14f, palette.textOnCard).apply { setPadding(0, dp(6), 0, 0) })
            val b = button("Set an alarm", true)
            b.setOnClickListener { timeField.requestFocus() }
            c.addView(b, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
            addCard(c)
            addCard(form)
        }
        for (a in alarms) addAlarmCard(a, now, z, eng)
        if (alarms.isNotEmpty()) addCard(form)
        handler.postDelayed(tick, 500)
    }

    private fun addAlarmCard(a: AlarmItem, now: Long, z: TimeZone, eng: AlarmEngine) {
        val c = card()
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        head.addView(label(a.label, 18f, palette.textPrimary, true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val on = label(if (a.enabled) "On" else "Off", 13f, if (a.enabled) palette.accentText else palette.textSecondary, true)
        head.addView(on)
        c.addView(head)
        val what = when (a.type) { "timer" -> "Timer"; "reminder" -> "Reminder"; else -> if (a.wakePrompt.isNotBlank()) "Bot wake-up" else "Alarm" }
        val timeLine = if (a.type == "timer") "${AlarmRules.timeText(a)} · one time" else "at ${AlarmRules.formatTime(if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt.coerceAtLeast(a.fireAt), z).ifEmpty { AlarmRules.formatClock(a.hour, a.minute) }} · ${AlarmRules.repeatText(a)}"
        c.addView(label("$what · $timeLine", 14f, palette.textOnCard).apply { setPadding(0, dp(6), 0, 0) })
        if (a.type == "timer") {
            val tv = label(AlarmRules.nextText(a, now, z).ifEmpty { if (a.enabled) "counting down" else "off" }, 14f, palette.textPrimary, true)
            tv.setPadding(0, dp(4), 0, 0)
            timerViews[a.id] = tv
            c.addView(tv)
        } else {
            c.addView(label("next: " + (AlarmRules.nextText(a, now, z).ifEmpty { if (a.enabled) "not set" else "off" }) + (if (a.snoozeUntil > 0) " (snoozed)" else ""), 14f, palette.textPrimary, true).apply { setPadding(0, dp(4), 0, 0) })
        }
        c.addView(label("last rang: " + (if (a.lastRangAt > 0) AlarmRules.formatStamp(a.lastRangAt, z) else "not rung yet"), 13f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
        if (a.wakePrompt.isNotBlank()) {
            c.addView(label("wakes ${a.botName}: \"${a.wakePrompt}\"", 13f, palette.textOnCard).apply { setPadding(0, dp(4), 0, 0) })
            if (a.lastWakeError.isNotBlank()) c.addView(label(a.lastWakeError, 13f, palette.errorText, true).apply { setPadding(0, dp(4), 0, 0) })
            else if (a.lastWakeResult.isNotBlank()) c.addView(label("answer ready in chat: " + oneLine(a.lastWakeResult), 13f, palette.accentText).apply { setPadding(0, dp(4), 0, 0) })
        }
        if (a.exactBlocked) c.addView(label(AlarmRules.EXACT_BLOCKED_LINE, 13f, palette.errorText, true).apply { setPadding(0, dp(4), 0, 0) })
        if (a.ringingAt > 0) {
            c.addView(label("ringing now", 14f, palette.accentText, true).apply { setPadding(0, dp(4), 0, 0) })
            val open = button("Open ringing card", true)
            open.setOnClickListener {
                startActivity(android.content.Intent(this, AlarmRingActivity::class.java).apply {
                    action = AlarmRingReceiver.ACTION_RING
                    putExtra("alarm_id", a.id)
                })
            }
            c.addView(open, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        }
        val toggle = button(if (a.enabled) "Turn off" else "Turn on", false)
        toggle.setOnClickListener {
            val r = eng.toggle(a.id, !a.enabled)
            statusLine = if (r.ok) r.message else r.error
            renderNow()
        }
        val s5 = button("Snooze 5", false)
        s5.setOnClickListener {
            val r = eng.snooze(a.id, 5)
            statusLine = if (r.ok) r.message else r.error
            renderNow()
        }
        val s10 = button("Snooze 10", false)
        s10.setOnClickListener {
            val r = eng.snooze(a.id, 10)
            statusLine = if (r.ok) r.message else r.error
            renderNow()
        }
        c.addView(buttonRow(toggle, s5, s10))
        val del = dangerButton("Delete")
        del.setOnClickListener {
            AlarmNotifier.cancel(this, a.id)
            val r = eng.remove(a.id)
            statusLine = if (r.ok) "alarm deleted." else r.error
            renderNow()
        }
        c.addView(del, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        addCard(c)
    }

    private fun oneLine(s: String): String = s.replace(Regex("\\s+"), " ").trim().take(160)
}

/** Small helper kept outside the activity for the Android 13 notification prompt. */
object ContextCompatCheck {
    fun needsPostNotification(activity: android.app.Activity): Boolean {
        if (Build.VERSION.SDK_INT < 33) return false
        return activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    }
}
