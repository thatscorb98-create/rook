package com.corbin.pocketagent

import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** Small "what I remember" screen: facts newest first, each with a delete button. */
class MemoryActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_memory)

        val mode = when (intent.getStringExtra("mode")) {
            Mode.ABLITERATED.name -> Mode.ABLITERATED
            else -> Mode.NORMAL
        }
        val incognito = mode == Mode.ABLITERATED
        val p = Palettes.forMode(mode)
        val d = resources.displayMetrics.density
        val root = findViewById<View>(R.id.memoryRoot)
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, p)
        Ui.iconButton(findViewById(R.id.memoryBackButton), p, d)
        findViewById<android.view.View>(R.id.memoryBackButton).setOnClickListener { finish() }

        val db = MemoryDb(this)
        val botId = intent.getLongExtra("bot_id", BotRules.ROOK_ID).let { if (it > 0L) it else BotRules.ROOK_ID }
        val botName = db.bot(botId)?.name ?: "Rook"
        val channelId = if (incognito) ChannelRules.DEFAULT_ID else ChannelPrefs.current(this)
        val channel = if (incognito) null else runCatching { db.channel(channelId) }.getOrNull()
        val channelName = channel?.name ?: ChannelRules.DEFAULT_NAME
        val help = findViewById<TextView>(R.id.memoryHelp)
        val empty = findViewById<TextView>(R.id.memoryEmpty)
        val list = findViewById<LinearLayout>(R.id.memoryList)
        help.setTextColor(p.textSecondary)
        empty.setTextColor(p.textSecondary)
        // Piece 85: facts belong to one channel. The same bot keeps separate memory in each channel.
        help.text = if (incognito) {
            "Memory is off in incognito mode. Nothing is kept."
        } else {
            "Facts $botName keeps in channel $channelName only. ${ChannelRules.VISIBILITY_LINE} Newest first. Delete any fact you do not want kept."
        }

        fun refresh() {
            list.removeAllViews()
            val facts = if (incognito) emptyList() else db.factsForChannel(botId, channelId)
            if (incognito) {
                empty.text = "Memory is off in incognito mode. Nothing is kept."
                empty.visibility = View.VISIBLE
                return
            }
            if (facts.isEmpty()) {
                empty.text = if (botId == BotRules.ROOK_ID) "Nothing remembered yet. Ask Rook to remember something." else "Nothing remembered yet for $botName."
                empty.visibility = View.VISIBLE
                return
            }
            empty.visibility = View.GONE
            for (f in facts) {
                val row = LinearLayout(this)
                row.orientation = LinearLayout.HORIZONTAL
                row.gravity = android.view.Gravity.CENTER_VERTICAL
                row.background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
                Ui.elevate(row, d, 1f, null)
                row.setPadding((16 * d).toInt(), (12 * d).toInt(), (12 * d).toInt(), (12 * d).toInt())
                val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
                lp.topMargin = (10 * d).toInt()
                row.layoutParams = lp

                val tv = TextView(this)
                tv.text = f.text
                tv.setTextColor(p.textOnCard)
                tv.textSize = 15f
                tv.setLineSpacing((3 * d), 1f)
                row.addView(tv, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

                val del = Button(this)
                del.text = "Delete"
                del.isAllCaps = false
                del.textSize = 12f
                del.minWidth = 0
                del.minHeight = 0
                del.setPadding((12 * d).toInt(), (6 * d).toInt(), (12 * d).toInt(), (6 * d).toInt())
                del.stateListAnimator = null
                Ui.dangerButton(del, p, d, 12f)
                del.setOnClickListener {
                    db.deleteFact(f.id)
                    SyncHooks.saved()
                    refresh()
                }
                val dlp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT)
                dlp.leftMargin = (10 * d).toInt()
                row.addView(del, dlp)

                list.addView(row)
            }
        }
        refresh()
    }
}
