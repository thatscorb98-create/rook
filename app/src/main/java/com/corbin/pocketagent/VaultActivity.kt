package com.corbin.pocketagent

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.KeyEvent
import android.view.MotionEvent
import androidx.appcompat.app.AlertDialog
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Piece 42 + Piece 67: the Vault. Locked by default, unlocked with a 6+ digit PIN
 * stored only as a salted PBKDF2 hash. Entries are per bot, masked in the list,
 * and a secret is copied only after Corbin confirms. Abliterated shows only "Vault: off"
 * and never reads, writes or unlocks anything.
 */
class VaultActivity : RookScreen("Vault") {
    private lateinit var db: MemoryDb
    private lateinit var vaultStore: VaultStore
    private lateinit var pinStore: VaultPinStore
    private var unlocked: Boolean = false
    private var searchQuery: String = ""
    private var searchIn: android.widget.EditText? = null
    private var formOpen = false
    private var editId = -1L
    private var formKind = "login"
    private var formName = ""
    private var formSite = ""
    private var formUrl = ""
    private var formUser = ""
    private var formNote = ""
    private var selectedBotId = 1L
    private var pendingPrefillUrl = ""
    private var pendingPrefillSite = ""
    private var pendingPrefillBot = 1L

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
        vaultStore = VaultStore(db)
        pinStore = VaultPinStore(this)
        pendingPrefillUrl = intent.getStringExtra("prefill_url").orEmpty()
        pendingPrefillSite = intent.getStringExtra("prefill_site").orEmpty()
        pendingPrefillBot = intent.getLongExtra("prefill_bot", 1L).coerceAtLeast(1L)
        selectedBotId = pendingPrefillBot
        renderVault()
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pendingPrefillUrl = intent.getStringExtra("prefill_url").orEmpty()
        pendingPrefillSite = intent.getStringExtra("prefill_site").orEmpty()
        pendingPrefillBot = intent.getLongExtra("prefill_bot", 1L).coerceAtLeast(1L)
        selectedBotId = pendingPrefillBot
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

    private fun botName(id: Long): String = try {
        db.bots().firstOrNull { it.id == id }?.name ?: if (id == 1L) "Rook" else "Bot $id"
    } catch (e: Exception) { if (id == 1L) "Rook" else "Bot $id" }

    private fun lastUsedLine(at: Long): String {
        if (at <= 0L) return "never"
        return try { SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(at)) } catch (e: Exception) { "recently" }
    }

    private fun openPrefillIfAny() {
        if (pendingPrefillUrl.isBlank()) return
        formOpen = true; editId = -1L; formKind = "login"
        formName = ""; formSite = pendingPrefillSite; formUrl = pendingPrefillUrl
        formUser = ""; formNote = ""
        selectedBotId = pendingPrefillBot
        pendingPrefillUrl = ""; pendingPrefillSite = ""
    }

    private fun renderVault() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            unlocked = false
            VaultSession.lock()
            formOpen = false; editId = -1L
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
            "Saved logins and keys stay encrypted with this phone's Keystore. Rook never shows a secret back in chat, logs or the list, and copied secrets clear after 30 seconds.",
            13.5f, palette.textSecondary
        ))

        val lockBtn = button(VaultRules.LOCK_NOW, false)
        lockBtn.setOnClickListener {
            VaultSession.lock()
            VaultClipboard.clearNow(this@VaultActivity)
            onVaultLocked("Vault locked.")
        }
        val addLogin = button(if (formOpen && editId <= 0L && formKind == "login") "Close form" else "Add login")
        addLogin.setOnClickListener {
            if (formOpen && editId <= 0L && formKind == "login") formOpen = false
            else {
                formOpen = true; editId = -1L; formKind = "login"
                formName = ""; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            }
            renderVault()
        }
        val addKey = button(if (formOpen && editId <= 0L && formKind == "key") "Close form" else "Add key", false)
        addKey.setOnClickListener {
            if (formOpen && editId <= 0L && formKind == "key") formOpen = false
            else {
                formOpen = true; editId = -1L; formKind = "key"
                formName = ""; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            }
            renderVault()
        }
        column.addView(buttonRow(lockBtn, addLogin, addKey))

        val bots = try { db.bots() } catch (e: Exception) { emptyList() }
        if (bots.isNotEmpty() && bots.none { it.id == selectedBotId }) selectedBotId = bots.first().id
        val botBtn = button("Bot: ${botName(selectedBotId)}", false)
        botBtn.setOnClickListener {
            if (bots.isNotEmpty()) {
                val i = bots.indexOfFirst { it.id == selectedBotId }
                selectedBotId = bots[(i + 1) % bots.size].id
                vaultSessionTouch()
                renderVault()
            }
        }
        column.addView(botBtn, gapTop(6))

        // Search.
        val sf = field("Search name, site, address or username", searchIn?.text?.toString() ?: searchQuery)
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

        val all = vaultStore.logins(selectedBotId)
        val logins = VaultRules.search(all, searchQuery)
        if (logins.isEmpty()) {
            val line = if (all.isEmpty()) "No saved entries for this bot yet." else "No saved entries match \"$searchQuery\"."
            val action = if (all.isEmpty()) "Add login" else "Clear search"
            val box = Ui.emptyState(this, palette, d, line, action) {
                if (all.isEmpty()) {
                    formOpen = true; editId = -1L; formKind = "login"
                    formName = ""; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
                } else {
                    searchQuery = ""; searchIn?.setText("")
                }
                renderVault()
            }
            column.addView(box, gapTop(14))
        } else {
            column.addView(label("${logins.size} saved entr${if (logins.size == 1) "y" else "ies"} for ${botName(selectedBotId)}", 13f, palette.textSecondary).apply { layoutParams = gapTop(14) })
        }

        for (l in logins) {
            val c = card()
            c.addView(label(l.name.ifBlank { l.site }, 15.5f, palette.textPrimary, true))
            c.addView(label("Type: ${if (l.kind == "key") "Key or token" else "Login"}", 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            c.addView(label("Site: ${l.site}", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            c.addView(label("Username: ${l.username.ifBlank { "(none)" }}", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(3) })
            if (l.url.isNotBlank()) c.addView(label("Web address: ${l.url}", 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            if (l.note.isNotBlank()) c.addView(label("Note: ${l.note}", 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            c.addView(label("Last used: ${lastUsedLine(l.lastUsedAt)}", 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            c.addView(label(VaultRules.MASKED_LINE, 13f, palette.textSecondary).apply { layoutParams = gapTop(3) })

            val copyUser = button("Copy username", false)
            copyUser.isEnabled = l.username.isNotBlank()
            copyUser.setOnClickListener {
                VaultClipboard.copyUsername(this, l.username)
                message = VaultRules.COPIED_USERNAME
                renderVault()
            }
            val copySecret = button(VaultRules.COPY_CONFIRM_YES, false)
            copySecret.setOnClickListener { confirmCopySecret(l) }
            c.addView(buttonRow(copyUser, copySecret))

            val edit = button("Edit", false)
            edit.setOnClickListener {
                formOpen = true; editId = l.id; formKind = l.kind
                formName = l.name; formSite = l.site; formUrl = l.url; formUser = l.username; formNote = l.note
                renderVault()
            }
            val del = dangerButton("Delete")
            del.setOnClickListener { confirmDelete(l) }
            c.addView(buttonRow(edit, del))
            addCard(c)
        }

        renderExportImportCard()
        renderOnePasswordCard()
    }

    private fun vaultSessionTouch() { VaultSession.touch() }

    private fun renderLocked() {
        message = message.takeIf { it.isNotBlank() } ?: ""
        statusCard(message)
        val c = card()
        if (!pinStore.isSet()) {
            c.addView(label(VaultRules.PIN_SETUP_TITLE, 17f, palette.textPrimary, true))
            c.addView(label(VaultRules.PIN_SETUP_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            val pin = field("6 or more digits").apply {
                inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            }
            c.addView(pin, gapTop(10))
            val btn = button(VaultRules.PIN_SET_LABEL)
            btn.setOnClickListener {
                closeKeyboard()
                val r = pinStore.set(pin.text.toString())
                message = if (r.ok) "Vault PIN set. Enter it to unlock the Vault." else r.error
                pin.setText("")
                renderVault()
            }
            c.addView(btn, gapTop(12))
        } else {
            c.addView(label(VaultRules.LOCKED_TITLE, 17f, palette.textPrimary, true))
            c.addView(label(VaultRules.LOCKED_PIN_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            val until = pinStore.lockUntil()
            if (until > System.currentTimeMillis()) {
                c.addView(label(VaultRules.PIN_LOCKED, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            }
            val pin = field("Vault PIN").apply {
                inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            }
            c.addView(pin, gapTop(10))
            val unlock = button(VaultRules.PIN_UNLOCK_LABEL)
            unlock.isEnabled = until <= System.currentTimeMillis()
            unlock.setOnClickListener {
                closeKeyboard()
                if (mode == Mode.ABLITERATED) return@setOnClickListener
                val r = VaultSession.unlockWithPin(pinStore, pin.text.toString())
                if (r.ok) {
                    message = ""
                    pin.setText("")
                    openPrefillIfAny()
                } else {
                    message = r.error
                    pin.setText("")
                }
                renderVault()
            }
            c.addView(unlock, gapTop(12))
        }
        addCard(c)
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
        c.addView(label(if (editId > 0L) "Edit saved entry" else if (formKind == "key") "Add saved key" else "Add saved login", 16f, palette.textPrimary, true))
        val kindRow = buttonRow(
            button("Login", formKind != "key"),
            button("Key or token", formKind == "key")
        )
        (kindRow.getChildAt(0) as android.widget.Button).setOnClickListener { formKind = "login"; renderVault() }
        (kindRow.getChildAt(1) as android.widget.Button).setOnClickListener { formKind = "key"; renderVault() }
        c.addView(kindRow)
        val nameIn = field("Name (for example Namecheap login)", formName)
        val siteIn = field("Site (for example Namecheap)", formSite)
        val urlIn = field("Web address (for example https://example.com)", formUrl).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        val userIn = field("Username or account (optional for a key)", formUser)
        val secretIn = field(if (editId > 0L) "Password or token (leave blank to keep saved)" else if (formKind == "key") "Token" else "Password").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val noteIn = field("Note (optional)", formNote)
        c.addView(nameIn, gapTop(8))
        c.addView(siteIn, gapTop(8))
        c.addView(urlIn, gapTop(8))
        c.addView(userIn, gapTop(8))
        c.addView(secretIn, gapTop(8))
        c.addView(noteIn, gapTop(8))
        val save = button(if (editId > 0L) "Save changes" else if (formKind == "key") "Save key" else "Save login")
        save.setOnClickListener {
            closeKeyboard()
            val name = nameIn.text.toString().trim()
            val site = siteIn.text.toString().trim()
            val url = urlIn.text.toString().trim()
            val user = userIn.text.toString().trim()
            val secret = secretIn.text.toString()
            val note = noteIn.text.toString().trim()
            val err = VaultRules.entryError(name, site, formKind, secret, editId > 0L)
            if (err != null) { message = err; renderVault(); return@setOnClickListener }
            try {
                if (editId > 0L) {
                    val ok = vaultStore.updateEntry(editId, name, site, url, user, secret.ifEmpty { null }, note, System.currentTimeMillis(), selectedBotId, formKind)
                    message = if (ok) "Saved ${if (formKind == "key") "key" else "login"} for $name." else "Could not save the entry. It was not found."
                } else {
                    val id = vaultStore.addEntry(name, site, url, user, secret, note, System.currentTimeMillis(), selectedBotId, formKind)
                    message = if (id > 0L) "Saved ${if (formKind == "key") "key" else "login"} for $name." else "Could not save the entry."
                }
            } catch (e: Exception) {
                message = "Could not save the entry. The phone's Keystore did not answer."
            }
            formOpen = false; editId = -1L; formName = ""; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            secretIn.setText("")
            renderVault()
        }
        val cancel = button("Cancel", false)
        cancel.setOnClickListener {
            closeKeyboard()
            secretIn.setText("")
            formOpen = false; editId = -1L; formName = ""; formSite = ""; formUrl = ""; formUser = ""; formNote = ""
            renderVault()
        }
        c.addView(buttonRow(save, cancel))
        addCard(c)
    }

    private fun renderExportImportCard() {
        val c = card()
        c.addView(label("Encrypted export and import", 15.5f, palette.textPrimary, true))
        c.addView(label("Export the Vault to an encrypted file with your PIN, and import it back here. Plain JSON export is refused because it would write secrets in the open.", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val pinIn = field("Vault PIN").apply { inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD }
        c.addView(pinIn, gapTop(8))
        val file = File(filesDir, VaultRules.EXPORT_FILE_NAME)
        val exp = button("Export encrypted", false)
        exp.setOnClickListener {
            closeKeyboard()
            message = try { vaultStore.exportEncrypted(pinIn.text.toString(), file) } catch (e: Exception) { VaultRules.EXPORT_BAD_FILE }
            pinIn.setText("")
            renderVault()
        }
        val imp = button("Import encrypted", false)
        imp.setOnClickListener {
            closeKeyboard()
            message = try { vaultStore.importEncrypted(pinIn.text.toString(), file) } catch (e: Exception) { VaultRules.EXPORT_BAD_FILE }
            pinIn.setText("")
            renderVault()
        }
        val plain = button("Export plain JSON (refused)", false)
        plain.setOnClickListener {
            closeKeyboard()
            message = vaultStore.exportPlainJson(File(filesDir, "vault-plain.json"))
            renderVault()
        }
        c.addView(buttonRow(exp, imp))
        c.addView(plain, gapTop(6))
        addCard(c)
    }

    private fun renderOnePasswordCard() {
        val c = card()
        c.addView(label(VaultRules.ONEPASSWORD_TITLE, 15.5f, palette.textPrimary, true))
        c.addView(label(VaultRules.ONEPASSWORD_BODY, 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val has = try { vaultStore.hasOnePassword() } catch (e: Exception) { false }
        c.addView(label(if (has) VaultRules.ONEPASSWORD_SET else VaultRules.ONEPASSWORD_NO_CRED, 13f, if (has) palette.textSecondary else palette.textPrimary).apply { layoutParams = gapTop(6) })
        val input = field("op://vault/item/field or service account token").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        c.addView(input, gapTop(8))
        val save = button("Save 1Password credential", false)
        save.setOnClickListener {
            closeKeyboard()
            val value = input.text.toString().trim()
            if (value.isEmpty()) {
                message = VaultRules.ONEPASSWORD_TOKEN_REQUIRED
            } else {
                val ok = try { vaultStore.setOnePassword(value) } catch (e: Exception) { false }
                message = if (ok) VaultRules.ONEPASSWORD_SET else VaultRules.ONEPASSWORD_TOKEN_REQUIRED
            }
            input.setText("")
            renderVault()
        }
        if (has) {
            val clear = dangerButton("Remove 1Password credential")
            clear.setOnClickListener {
                try { vaultStore.clearOnePassword() } catch (e: Exception) { }
                message = VaultRules.ONEPASSWORD_NO_CRED
                renderVault()
            }
            c.addView(buttonRow(save, clear))
        } else {
            c.addView(save, gapTop(8))
        }
        addCard(c)
    }

    private fun confirmCopySecret(l: VaultLogin) {
        AlertDialog.Builder(this)
            .setTitle(VaultRules.COPY_CONFIRM_TITLE)
            .setMessage(VaultRules.copyConfirmBody(l.name.ifBlank { l.site }))
            .setPositiveButton(VaultRules.COPY_CONFIRM_YES) { _, _ ->
                val secret = try { vaultStore.secret(l.id) } catch (e: Exception) { null }
                if (secret.isNullOrEmpty()) {
                    message = VaultRules.DECRYPT_FAILED
                } else {
                    VaultClipboard.copyPassword(this, secret)
                    message = VaultRules.COPIED_SECRET
                }
                renderVault()
            }
            .setNegativeButton(VaultRules.COPY_CONFIRM_CANCEL, null)
            .show()
    }

    private fun confirmDelete(l: VaultLogin) {
        AlertDialog.Builder(this)
            .setTitle("Delete saved entry?")
            .setMessage("Delete the saved entry for ${l.name.ifBlank { l.site }}? This cannot be undone.")
            .setPositiveButton("Delete") { _, _ ->
                try {
                    vaultStore.delete(l.id)
                    message = "Deleted saved entry for ${l.name.ifBlank { l.site }}."
                } catch (e: Exception) {
                    message = "Could not delete the saved entry."
                }
                renderVault()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
