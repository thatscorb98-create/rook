package com.corbin.pocketagent

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog

/**
 * The Vault: saved logins locked with the phone screen lock.
 * Passwords are encrypted with an Android Keystore AES-GCM key before SQLite sees them.
 * Abliterated mode shows only "Vault: off" and never reads or writes a login.
 */
class VaultActivity : RookScreen("Vault") {
    private lateinit var db: MemoryDb
    private lateinit var store: VaultStore
    private var unlocked: Boolean = false
    private var searchQuery: String = ""
    private var searchIn: android.widget.EditText? = null
    private var formOpen = false
    private var editId = -1L
    private var formSite = ""
    private var formUrl = ""
    private var formUser = ""
    private var formNote = ""
    private var prompting = false

    private val legacyPrompt = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        onAuthResult(result.resultCode == RESULT_OK)
    }

    private val idleHandler = Handler(Looper.getMainLooper())
    private val idleTick = object : Runnable {
        override fun run() {
            if (mode == Mode.NORMAL && VaultSession.checkIdle()) {
                onVaultLocked("Vault locked after 2 minutes idle.")
            }
            idleHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreateScreen() {
        db = MemoryDb(this)
        store = VaultStore(db)
        renderVault()
    }

    override fun onResume() {
        super.onResume()
        VaultClipboard.onCleared = {
            runOnUiThread {
                if (mode == Mode.NORMAL && !isFinishing && !isDestroyed) {
                    message = VaultRules.CLIPBOARD_CLEARED
                    if (created) renderVault()
                }
            }
        }
        idleHandler.removeCallbacks(idleTick)
        idleHandler.postDelayed(idleTick, 1000L)
        if (mode == Mode.NORMAL && created) renderVault()
    }

    override fun onPause() {
        super.onPause()
        VaultClipboard.onCleared = null
        idleHandler.removeCallbacks(idleTick)
    }

    override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
        VaultSession.touch()
        return super.dispatchTouchEvent(ev)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        VaultSession.touch()
        return super.dispatchKeyEvent(event)
    }

    override fun renderNow() { renderVault() }

    private fun renderVault() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            unlocked = false
            statusCard("")
            column.addView(label(VaultRules.ABL_OFF, 17f, palette.textPrimary, true))
            column.addView(label(VaultRules.ABL_OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        unlocked = VaultSession.isUnlocked()
        if (!unlocked) {
            renderLocked()
            return
        }
        statusCard(message)
        column.addView(label(
            "Saved logins are encrypted with a key from this phone's Keystore. Passwords never go to chat, sync, logs or the model. Copied passwords clear after 30 seconds.",
            13.5f, palette.textSecondary
        ))
        column.addView(buttonRow(button(if (formOpen) "Close form" else "Add login"), button("Lock vault", false)).apply {
            (getChildAt(0) as android.widget.Button).setOnClickListener {
                if (formOpen) {
                    formOpen = false; editId = -1L
                } else {
                    formOpen = true; editId = -1L; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
                }
                renderVault()
            }
            (getChildAt(1) as android.widget.Button).setOnClickListener {
                VaultSession.lock()
                VaultClipboard.clearNow(this@VaultActivity)
                onVaultLocked("Vault locked.")
            }
        })

        // Search.
        val sf = field("Search site, address or username", searchIn?.text?.toString() ?: searchQuery)
        searchIn = sf
        column.addView(sf, gapTop(10))
        val doSearch = button("Search")
        doSearch.setOnClickListener {
            closeKeyboard()
            searchQuery = searchIn?.text?.toString().orEmpty().trim()
            renderVault()
        }
        val clear = button("Clear", false)
        clear.setOnClickListener {
            closeKeyboard()
            searchQuery = ""
            searchIn?.setText("")
            renderVault()
        }
        column.addView(buttonRow(doSearch, clear))

        if (formOpen) renderForm()

        val all = store.logins()
        val logins = VaultRules.search(all, searchQuery)
        if (logins.isEmpty()) {
            val line = if (all.isEmpty()) "No saved logins yet." else "No saved logins match \"$searchQuery\"."
            val action = if (all.isEmpty()) "Add login" else "Clear search"
            val box = Ui.emptyState(this, palette, d, line, action) {
                if (all.isEmpty()) {
                    formOpen = true; editId = -1L; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
                } else {
                    searchQuery = ""; searchIn?.setText("")
                }
                renderVault()
            }
            column.addView(box, gapTop(14))
        } else {
            column.addView(label("${logins.size} saved login(s)", 13f, palette.textSecondary).apply { layoutParams = gapTop(14) })
        }

        for (l in logins) {
            val c = card()
            c.addView(label(l.site, 15.5f, palette.textPrimary, true))
            if (l.url.isNotBlank()) c.addView(label(l.url, 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            c.addView(label("Username: ${l.username.ifBlank { "(none)" }}", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            if (l.note.isNotBlank()) c.addView(label("Note: ${l.note}", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            val copyUser = button("Copy username", false)
            copyUser.setOnClickListener {
                VaultClipboard.copyUsername(this, l.username)
                message = VaultRules.COPIED_USERNAME
                renderVault()
            }
            val copyPass = button("Copy password", false)
            copyPass.setOnClickListener {
                val pw = store.password(l.id)
                if (pw == null) {
                    message = "Could not read the saved password."
                } else {
                    VaultClipboard.copyPassword(this, pw)
                    message = VaultRules.COPIED_PASSWORD
                }
                renderVault()
            }
            c.addView(buttonRow(copyUser, copyPass))
            val edit = button("Edit", false)
            edit.setOnClickListener {
                formOpen = true; editId = l.id
                formSite = l.site; formUrl = l.url; formUser = l.username; formNote = l.note
                renderVault()
            }
            val del = dangerButton("Delete")
            del.setOnClickListener { confirmDelete(l) }
            c.addView(buttonRow(edit, del))
            addCard(c)
        }
    }

    private fun renderLocked() {
        message = message.takeIf { it.isNotBlank() } ?: ""
        statusCard(message)
        val c = card()
        val icon = android.widget.ImageView(this).apply {
            setImageResource(R.drawable.ic_lock)
            imageTintList = android.content.res.ColorStateList.valueOf(palette.accentTop)
        }
        c.addView(icon, android.widget.LinearLayout.LayoutParams(dp(30), dp(30)))
        c.addView(label(VaultRules.LOCKED_TITLE, 17f, palette.textPrimary, true).apply { layoutParams = gapTop(10) })
        c.addView(label(VaultRules.LOCKED_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        val unlock = button(VaultRules.UNLOCK_LABEL)
        unlock.isEnabled = !prompting
        unlock.setOnClickListener { startUnlock() }
        c.addView(unlock, gapTop(14))
        addCard(c)
    }

    private fun startUnlock() {
        if (mode == Mode.ABLITERATED) return
        if (!VaultAuth.hasDeviceLock(this)) {
            message = VaultRules.NO_DEVICE_LOCK
            renderVault()
            return
        }
        if (prompting) return
        prompting = true
        if (Build.VERSION.SDK_INT >= 28) {
            VaultAuth.prompt(this) { ok -> onAuthResult(ok) }
        } else {
            val intent = VaultAuth.legacyIntent(this)
            if (intent == null) {
                prompting = false
                message = VaultRules.PROMPT_FAILED
                renderVault()
            } else {
                try {
                    legacyPrompt.launch(intent)
                } catch (e: Exception) {
                    prompting = false
                    message = VaultRules.PROMPT_FAILED
                    renderVault()
                }
            }
        }
    }

    private fun onAuthResult(ok: Boolean) {
        prompting = false
        if (mode == Mode.ABLITERATED) return
        if (ok) {
            VaultSession.unlock()
            message = ""
            renderVault()
        } else {
            onVaultLocked(VaultRules.STAYS_LOCKED)
        }
    }

    private fun onVaultLocked(line: String) {
        VaultSession.lock()
        unlocked = false
        formOpen = false
        editId = -1L
        message = line
        searchIn = null
        renderVault()
    }

    private fun renderForm() {
        val c = card()
        c.addView(label(if (editId > 0) "Edit login" else "Add login", 16f, palette.textPrimary, true))
        val siteIn = field("Site name", formSite)
        val urlIn = field("Web address (for example https://example.com)", formUrl)
        val userIn = field("Username or email", formUser)
        val passIn = field(if (editId > 0) "Password (leave blank to keep saved)" else "Password").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val noteIn = field("Note (optional)", formNote)
        siteIn.inputType = InputType.TYPE_CLASS_TEXT
        urlIn.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        userIn.inputType = InputType.TYPE_CLASS_TEXT
        c.addView(siteIn, gapTop(8))
        c.addView(urlIn, gapTop(8))
        c.addView(userIn, gapTop(8))
        c.addView(passIn, gapTop(8))
        c.addView(noteIn, gapTop(8))
        val save = button(if (editId > 0) "Save changes" else "Save login")
        save.setOnClickListener {
            closeKeyboard()
            val site = siteIn.text.toString().trim()
            val url = urlIn.text.toString().trim()
            val user = userIn.text.toString().trim()
            val pass = passIn.text.toString()
            val note = noteIn.text.toString().trim()
            if (site.isEmpty()) { siteIn.error = "Type the site name."; return@setOnClickListener }
            if (url.isEmpty()) { urlIn.error = "Type the web address."; return@setOnClickListener }
            if (user.isEmpty()) { userIn.error = "Type the username."; return@setOnClickListener }
            if (editId <= 0L && pass.isEmpty()) { passIn.error = "Type the password."; return@setOnClickListener }
            try {
                if (editId > 0L) {
                    val ok = store.update(editId, site, url, user, pass.ifEmpty { null }, note, System.currentTimeMillis())
                    message = if (ok) "Saved login for $site." else "Could not save the login. It was not found."
                } else {
                    val id = store.add(site, url, user, pass, note, System.currentTimeMillis())
                    message = if (id > 0) "Saved login for $site." else "Could not save the login."
                }
            } catch (e: Exception) {
                message = "Could not save the login. The phone's Keystore did not answer."
            }
            formOpen = false; editId = -1L; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            passIn.setText("")
            renderVault()
        }
        val cancel = button("Cancel", false)
        cancel.setOnClickListener {
            closeKeyboard()
            passIn.setText("")
            formOpen = false; editId = -1L; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            renderVault()
        }
        c.addView(buttonRow(save, cancel))
        addCard(c)
    }

    private fun confirmDelete(l: VaultLogin) {
        AlertDialog.Builder(this)
            .setTitle("Delete login?")
            .setMessage("Delete the saved login for ${l.site}? This cannot be undone.")
            .setPositiveButton("Delete") { _, _ ->
                try {
                    store.delete(l.id)
                    message = "Deleted saved login for ${l.site}."
                } catch (e: Exception) {
                    message = "Could not delete the saved login."
                }
                renderVault()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
