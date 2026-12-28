package com.corbin.pocketagent

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.TimeZone

/** Piece 64: the real ringing card. Shows over the lock screen, with sound, big label, Snooze 5/10 and Dismiss. */
class AlarmRingActivity : Activity() {
    private var alarmId: Long = -1L
    private var ringtone: Ringtone? = null
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var kicker: TextView
    private lateinit var labelView: TextView
    private lateinit var dueView: TextView
    private lateinit var timeView: TextView
    private lateinit var wakeView: TextView
    private val d: Float get() = resources.displayMetrics.density
    private fun dp(v: Int): Int = (v * d).toInt()

    private val tick = object : Runnable {
        override fun run() {
            val a = try { AlarmBridge.engine(this@AlarmRingActivity).alarm(alarmId) } catch (e: Exception) { null }
            if (a != null) renderAlarm(a)
            handler.postDelayed(this, 600)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        JobApp.context = applicationContext
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 21) {
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
        }
        alarmId = intent.getLongExtra("alarm_id", -1L)
        setContentView(build())
        val a = try { AlarmBridge.engine(this).alarm(alarmId) } catch (e: Exception) { null }
        if (a == null) { finish(); return }
        renderAlarm(a)
        startSound()
        handler.postDelayed(tick, 600)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        val id = intent?.getLongExtra("alarm_id", -1L) ?: -1L
        if (id > 0 && id != alarmId) {
            stopSound()
            alarmId = id
            val a = try { AlarmBridge.engine(this).alarm(alarmId) } catch (e: Exception) { null }
            if (a == null) { finish(); return }
            renderAlarm(a)
            startSound()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacks(tick)
        stopSound()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // The ringing card stays until the person picks Snooze or Dismiss.
    }

    private fun build(): LinearLayout {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(22), dp(44), dp(22), dp(30))
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#08111f"), Color.parseColor("#132540"), Color.parseColor("#0b1729")))
        }
        kicker = TextView(this).apply {
            textSize = 13f
            letterSpacing = 0.16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#8fd0ff"))
            gravity = Gravity.CENTER
        }
        root.addView(kicker)
        val spacerTop = android.view.View(this)
        root.addView(spacerTop, LinearLayout.LayoutParams(1, 0, 0.45f))
        labelView = TextView(this).apply {
            textSize = 34f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setLineSpacing(4f * d, 1f)
            maxLines = 4
        }
        root.addView(labelView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        dueView = TextView(this).apply {
            textSize = 16f
            setTextColor(Color.parseColor("#cfe4fb"))
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, 0)
            visibility = TextView.GONE
        }
        root.addView(dueView)
        timeView = TextView(this).apply {
            textSize = 17f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#eaf4ff"))
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, 0)
        }
        root.addView(timeView)
        wakeView = TextView(this).apply {
            textSize = 15f
            setTextColor(Color.parseColor("#cfe4fb"))
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, 0)
            setLineSpacing(3f * d, 1f)
            visibility = TextView.GONE
        }
        root.addView(wakeView)
        val spacer = android.view.View(this)
        root.addView(spacer, LinearLayout.LayoutParams(1, 0, 0.55f))

        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val s5 = bigButton("Snooze 5", false)
        s5.setOnClickListener { snooze(5) }
        val s10 = bigButton("Snooze 10", false)
        s10.setOnClickListener { snooze(10) }
        row.addView(s5, LinearLayout.LayoutParams(0, dp(58), 1f).apply { marginEnd = dp(6) })
        row.addView(s10, LinearLayout.LayoutParams(0, dp(58), 1f).apply { marginStart = dp(6) })
        root.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val dismiss = bigButton("Dismiss", true)
        dismiss.setOnClickListener { dismissAlarm() }
        root.addView(dismiss, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(58)).apply { topMargin = dp(10) })
        val hint = TextView(this).apply {
            text = "Snooze gives you 5 or 10 more minutes. Dismiss stops this alarm."
            textSize = 12f
            setTextColor(Color.parseColor("#9db6d4"))
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, 0)
        }
        root.addView(hint)
        return root
    }

    private fun bigButton(text: String, primary: Boolean): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 16f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(if (primary) Color.WHITE else Color.parseColor("#eaf4ff"))
        minWidth = 0
        minimumWidth = 0
        stateListAnimator = null
        setPadding(dp(6), 0, dp(6), 0)
        background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            if (primary) {
                colors = intArrayOf(Color.parseColor("#2f7de1"), Color.parseColor("#1f5fbf"))
                setStroke(dp(1), Color.parseColor("#79b8ff"))
            } else {
                colors = intArrayOf(Color.parseColor("#1a3354"), Color.parseColor("#142943"))
                setStroke(dp(1), Color.parseColor("#3f6896"))
            }
        }
    }

    private fun renderAlarm(a: AlarmItem) {
        val z = TimeZone.getDefault()
        kicker.text = when (a.type) { "timer" -> "TIMER"; "reminder" -> "REMINDER"; else -> if (a.wakePrompt.isNotBlank()) "BOT WAKE-UP" else "ALARM" }
        labelView.text = a.label.ifBlank { if (a.type == "timer") "Timer" else "Alarm" }
        val dueForLine = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt.coerceAtLeast(a.fireAt)
        timeView.text = if (a.type == "timer") "${AlarmRules.timeText(a)} · timer" else "${AlarmRules.formatClock(a.hour, a.minute)} · ${AlarmRules.repeatText(a)}"
        val ringingNow = System.currentTimeMillis()
        if (a.lastRangAt > 0 && ringingNow - a.lastRangAt > 120_000L) {
            dueView.text = "this alarm is no longer ringing"
            dueView.visibility = TextView.VISIBLE
        } else if (a.wakePrompt.isNotBlank() && a.lastWakeError.isBlank() && a.lastWakeResult.isBlank()) {
            dueView.text = ""
            dueView.visibility = TextView.GONE
        } else if (a.type == "timer" && a.snoozeUntil > 0) {
            dueView.text = "snoozed until ${AlarmRules.formatTime(a.snoozeUntil, z)}"
            dueView.visibility = TextView.VISIBLE
        } else {
            dueView.visibility = TextView.GONE
        }
        if (a.wakePrompt.isNotBlank()) {
            wakeView.visibility = TextView.VISIBLE
            wakeView.text = when {
                a.lastWakeError.isNotBlank() -> a.lastWakeError
                a.lastWakeResult.isNotBlank() -> "answer ready in chat: " + a.lastWakeResult.replace(Regex("\\s+"), " ").trim().take(180)
                else -> "waking ${a.botName} now — the answer will be in chat."
            }
            wakeView.setTextColor(if (a.lastWakeError.isNotBlank()) Color.parseColor("#ffb4b4") else Color.parseColor("#cfe4fb"))
        } else {
            wakeView.visibility = TextView.GONE
        }
    }

    private fun startSound() {
        try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val r = RingtoneManager.getRingtone(applicationContext, uri) ?: return
            r.audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= 28) r.isLooping = true
            r.play()
            ringtone = r
        } catch (e: Exception) { ringtone = null }
    }

    private fun stopSound() {
        try { ringtone?.stop() } catch (e: Exception) { }
        ringtone = null
    }

    private fun snooze(mins: Int) {
        try { AlarmBridge.engine(this).snooze(alarmId, mins) } catch (e: Exception) { }
        AlarmNotifier.cancel(this, alarmId)
        stopSound()
        finish()
    }

    private fun dismissAlarm() {
        try { AlarmBridge.engine(this).dismiss(alarmId) } catch (e: Exception) { }
        AlarmNotifier.cancel(this, alarmId)
        stopSound()
        finish()
    }

    companion object {
        fun intent(context: Context, alarmId: Long): Intent = Intent(context, AlarmRingActivity::class.java).apply {
            action = AlarmRingReceiver.ACTION_RING
            putExtra("alarm_id", alarmId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
    }
}
