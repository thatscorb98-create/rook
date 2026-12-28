package com.corbin.pocketagent

import android.app.Activity
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** One saved login without the password. The password ciphertext stays in SQLite only. */
data class VaultLogin(
    val id: Long,
    val site: String,
    val url: String,
    val username: String,
    val note: String,
    val botId: Long = 1L,
    val kind: String = "login",
    val name: String = "",
    val lastUsedAt: Long = 0L
)

data class VaultRow(
    val id: Long,
    val site: String,
    val url: String,
    val username: String,
    val passwordEnc: String,
    val note: String,
    val createdAt: Long,
    val updatedAt: Long,
    val botId: Long = 1L,
    val kind: String = "login",
    val name: String = "",
    val lastUsedAt: Long = 0L
)

data class VaultMatchInfo(val site: String, val matched: Boolean, val count: Int)

/** Pure Vault rules. No Android types, so unit tests can drive every path. */
object VaultRules {
    const val ABL_OFF = "Vault: off"
    const val ABL_OFF_BODY = "Abliterated mode: saved logins are off here. Nothing is read, written or filled."
    const val LOCKED_TITLE = "Vault is locked"
    const val LOCKED_BODY = "Unlock with your phone screen lock to see saved logins."
    const val LOCKED_PIN_BODY = "Enter your PIN to see saved logins."
    const val LOCK_NOW = "Lock now"
    const val PIN_SETUP_TITLE = "Set a Vault PIN"
    const val PIN_SETUP_BODY = "Choose a PIN of 6 or more digits. Rook stores only a salted hash, never the PIN."
    const val PIN_MIN_LINE = "Vault PIN needs at least 6 digits."
    const val PIN_WRONG = "Wrong PIN. Tap Unlock to try again."
    const val PIN_LOCKED = "Too many wrong tries. Vault is locked for one minute."
    const val PIN_NO_PIN = "Set a 6+ digit PIN to lock the Vault."
    const val PIN_SET_LABEL = "Set PIN"
    const val PIN_UNLOCK_LABEL = "Unlock"
    const val MASKED_LINE = "Secret: •••••••• (hidden)"
    const val COPY_CONFIRM_TITLE = "Copy saved secret?"
    const val COPY_CONFIRM_YES = "Copy secret"
    const val COPY_CONFIRM_CANCEL = "Cancel"
    const val PLAIN_EXPORT_REFUSED = "Plain JSON export is refused because it would write secrets in the open. Use an encrypted export with your PIN."
    const val PLAIN_IMPORT_REFUSED = "Plain JSON vault files are refused. Use an encrypted Rook vault export."
    const val EXPORT_BAD_PIN = "Could not decrypt that backup. Check the PIN and try again."
    const val EXPORT_BAD_FILE = "That file is not a Rook encrypted vault export."
    const val EXPORT_FILE_NAME = "vault-export.rookvault"
    const val ONEPASSWORD_TITLE = "1Password handoff"
    const val ONEPASSWORD_BODY = "Paste a 1Password secret reference or a service account token. Rook will call 1Password's own API to read that one item at use time. The item's secret is never stored."
    const val ONEPASSWORD_NO_CRED = "No 1Password credential is set. Nothing happens until you add one."
    const val ONEPASSWORD_SET = "1Password credential saved. Rook will call 1Password's own API only when a saved entry uses it at use time."
    const val ONEPASSWORD_TOKEN_REQUIRED = "Paste a 1Password secret reference or a service account token first."
    const val ONEPASSWORD_BAD_REF = "Use a 1Password secret reference that starts with op://."
    const val ONEPASSWORD_API_FAILED = "1Password did not return that item. Check the secret reference and service account token."
    const val ONEPASSWORD_NOT_AVAILABLE = "1Password is not connected for this entry. Set a credential on the Vault screen first."
    const val APPROVAL_LABEL = "Vault use: saved login on a page"
    const val APPROVAL_ACTION = "Use saved login on a page"
    const val SAVE_OFFER_TITLE = "Save this login in the Vault?"
    const val SAVE_OFFER_BODY = "Rook can keep it encrypted and fill it for you next time. He never shows the secret back."
    const val SAVE_OFFER_BUTTON = "Save login"
    const val SAVE_OFFER_DISMISS = "Not now"
    const val VAULT_TOOL = "vault_use"
    const val UNLOCK_LABEL = "Unlock"
    const val STAYS_LOCKED = "Vault stays locked. Tap Unlock to try again."
    const val NO_DEVICE_LOCK = "Set a phone screen lock first, then unlock the Vault."
    const val PROMPT_FAILED = "This phone cannot show the screen lock prompt."
    const val COPIED_PASSWORD = "Password copied. It clears from the clipboard in 30 seconds."
    const val COPIED_USERNAME = "Username copied."
    const val CLIPBOARD_CLEARED = "Clipboard cleared."
    const val IDLE_MS = 120_000L
    const val CLIPBOARD_SECONDS = 30
    const val CLIPBOARD_LABEL_PASSWORD = "Rook vault password"
    const val CLIPBOARD_LABEL_USERNAME = "Rook vault username"
    const val FILL_LABEL = "Fill from vault"
    const val FILLED_LINE = "Filled saved login for "
    const val NO_PASSWORD = "That saved login has no password. Edit it to add one first."
    const val SITE_REQUIRED = "A saved login needs a site name."
    const val NAME_REQUIRED = "A saved entry needs a name."
    const val PASSWORD_REQUIRED = "A saved login needs a password."
    const val TOKEN_REQUIRED = "A saved key needs a token."
    const val NO_ENTRY = "That saved login was not found."
    const val COPIED_SECRET = "Secret copied. It clears from the clipboard in 30 seconds."
    const val DECRYPT_FAILED = "Could not decrypt that saved login. Edit it and enter the password again."
    const val UNAVAILABLE_LINE = "Vault encryption is unavailable on this machine. Nothing was stored." 

    fun host(url: String): String {
        val clean = url.trim().lowercase(Locale.US)
        if (clean.isEmpty()) return ""
        val withScheme = if (clean.startsWith("http://") || clean.startsWith("https://")) clean else "https://$clean"
        return Regex("^[a-z][a-z0-9+.-]*://([^/?#]+)").find(withScheme)?.groupValues?.get(1)
            ?.substringAfterLast('@')?.substringBefore(':')?.trimEnd('.') ?: ""
    }

    fun siteFromUrl(url: String): String {
        val h = host(url)
        return if (h.isBlank()) url.trim() else h.removePrefix("www.")
    }

    /** True when the saved login's web address has the same host as the page. */
    fun matchesPage(loginUrl: String, pageUrl: String): Boolean {
        val a = host(loginUrl).removePrefix("www.")
        val b = host(pageUrl).removePrefix("www.")
        return a.isNotBlank() && b.isNotBlank() && a == b
    }

    fun matching(logins: List<VaultLogin>, pageUrl: String): List<VaultLogin> =
        logins.filter { matchesPage(it.url, pageUrl) }

    fun matchInfo(logins: List<VaultLogin>, pageUrl: String): VaultMatchInfo? {
        if (logins.isEmpty()) return null
        val matches = matching(logins, pageUrl)
        val site = matches.firstOrNull()?.site ?: siteFromUrl(pageUrl)
        return VaultMatchInfo(site, matches.isNotEmpty(), matches.size)
    }

    fun search(logins: List<VaultLogin>, query: String): List<VaultLogin> {
        val q = query.trim()
        if (q.isEmpty()) return logins
        return logins.filter {
            it.site.contains(q, ignoreCase = true) || it.url.contains(q, ignoreCase = true) ||
                it.username.contains(q, ignoreCase = true) || it.note.contains(q, ignoreCase = true)
        }
    }

    fun fillStepLabel(site: String): String = FILLED_LINE + site.trim()

    /** JS that fills the nearest username field and the visible password field. Never logged. */
    fun fillScript(username: String, password: String): String = fillScript(username, password, false)

    /** Same fill, then presses the visible sign-in button (or submits the form). Never logged. */
    fun fillAndSignInScript(username: String, password: String): String = fillScript(username, password, true)

    private fun fillScript(username: String, password: String, submit: Boolean): String {
        val u = JSONObject.quote(username)
        val p = JSONObject.quote(password)
        val sub = if (submit) "true" else "false"
        val click = "if($sub){" +
            "var b=null;var bs=document.querySelectorAll('button,input[type=submit],input[type=button]');" +
            "for(var j=0;j<bs.length;j++){var x=bs[j];if(!vis(x)||x.disabled)continue;var t=(x.innerText||x.value||'').trim().toLowerCase();if(x.type==='submit'||/sign in|log in|login|submit|continue|go on/.test(t)){b=x;break;}}" +
            "if(b){b.click();return 'signed-in';}" +
            "if(pw.form){try{pw.form.requestSubmit();return 'signed-in';}catch(e){}}" +
            "return 'filled';}"
        return "(function(){" +
            "function vis(e){if(!e)return false;var r=e.getBoundingClientRect();var s=window.getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
            "function setv(e,v){try{var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value');if(d&&d.set){d.set.call(e,v);}else{e.value=v;}}catch(x){e.value=v;}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}" +
            "var ps=[],us=[];document.querySelectorAll('input').forEach(function(e){if(!vis(e)||e.disabled||e.readOnly)return;var t=(e.type||'text').toLowerCase();if(t==='password')ps.push(e);else if(t==='text'||t==='email'||t==='tel'||t==='username')us.push(e);});" +
            "if(ps.length===0)return 'no-password';var pw=ps[0];var uu=null;" +
            "for(var i=0;i<us.length;i++){var r=us[i].getBoundingClientRect(),pr=pw.getBoundingClientRect();if(r.top<=pr.bottom&&r.bottom>=pr.top&&r.right<=pr.left+40&&r.left<pr.left){uu=us[i];}}" +
            "if(!uu&&us.length>0){uu=us[0];}" +
            "if(uu)setv(uu,$u);setv(pw,$p);" + click + "return 'filled';})()"
    }

    fun lockedLine(site: String, username: String): String {
        val s = site.trim(); val u = username.trim()
        return if (u.isNotEmpty()) "signing in to $s as $u" else "signing in to $s"
    }
    fun signedInLine(site: String, username: String): String {
        val s = site.trim(); val u = username.trim()
        return if (u.isNotEmpty()) "Signed in to $s as $u." else "Signed in to $s."
    }
    fun noEntryLine(site: String): String =
        "I don't have a saved login for ${site.trim().ifBlank { "this page" }} in the Vault. I can wait while you sign in yourself on the browser card."
    fun copyConfirmBody(name: String): String =
        "Copy the secret for ${name.trim().ifBlank { "this entry" }} to the clipboard? It clears in 30 seconds."
    fun approvalDetail(e: VaultToolEntry): String = listOf(
        "Site: ${e.site}",
        "Address: ${e.url.ifBlank { "(none)" }}",
        "Entry: ${e.name.ifBlank { e.site }}",
        "Username: ${e.username.ifBlank { "(none)" }}",
        "Secret: saved password or token (never shown)",
        "What happens: Rook fills the login form and presses sign in."
    ).joinToString("\n")
    fun exportOkLine(filePath: String): String = "Encrypted vault exported to $filePath."
    fun importOkLine(count: Int): String = "Imported $count saved entr${if (count == 1) "y" else "ies"}."
    fun entryError(name: String, site: String, kind: String, secret: String, editing: Boolean): String? = when {
        site.isBlank() -> SITE_REQUIRED
        name.isBlank() -> NAME_REQUIRED
        !editing && secret.isEmpty() -> if (kind == "key") TOKEN_REQUIRED else PASSWORD_REQUIRED
        else -> null
    }

    fun trimOrEmpty(s: String?): String = s?.trim().orEmpty()
}

/** Encrypts and decrypts one password at a time. Android implementation uses the Keystore AES-GCM key. */
interface VaultCipher {
    fun encrypt(plain: String): String
    fun decrypt(encoded: String): String
}

class AndroidVaultCipher : VaultCipher {
    private val alias = ProviderCrypto.KEY_ALIAS
    private val transformation = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return gen.generateKey()
    }

    override fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(transformation)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val iv = cipher.iv
        val body = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        val all = ByteArray(iv.size + body.size)
        System.arraycopy(iv, 0, all, 0, iv.size)
        System.arraycopy(body, 0, all, iv.size, body.size)
        return Base64.encodeToString(all, Base64.NO_WRAP)
    }

    override fun decrypt(encoded: String): String {
        val all = Base64.decode(encoded, Base64.NO_WRAP)
        if (all.size < 13) throw IllegalArgumentException("Bad vault ciphertext")
        val iv = all.copyOfRange(0, 12)
        val body = all.copyOfRange(12, all.size)
        val cipher = Cipher.getInstance(transformation)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
        return String(cipher.doFinal(body), Charsets.UTF_8)
    }
}

/** SQLite rows keep only the encrypted password. The plain password is never passed to SQLite. */
class VaultStore(private val db: MemoryDb, private val cipher: VaultCipher = AndroidVaultCipher()) {
    private fun toLogin(r: VaultRow) = VaultLogin(r.id, r.site, r.url, r.username, r.note, r.botId, r.kind, r.name.ifBlank { r.site }, r.lastUsedAt)

    fun logins(botId: Long? = null): List<VaultLogin> {
        val rows = db.vaultRows().map { toLogin(it) }
        return if (botId == null) rows else rows.filter { it.botId == botId }
    }

    fun login(id: Long): VaultLogin? = db.vaultRow(id)?.let { toLogin(it) }

    /** Decrypts the password or token in memory for a copy or an approved browser fill. Returns null if the key cannot decrypt it. */
    fun password(id: Long): String? {
        val row = db.vaultRow(id) ?: return null
        return try { cipher.decrypt(row.passwordEnc) } catch (e: Exception) { null }
    }

    fun secret(id: Long): String? = password(id)

    fun add(site: String, url: String, username: String, password: String, note: String, at: Long): Long =
        db.addVaultItem(site.trim(), url.trim(), username.trim(), cipher.encrypt(password), note.trim(), at)

    fun addEntry(name: String, site: String, url: String, username: String, secret: String, note: String, at: Long, botId: Long = 1L, kind: String = "login"): Long =
        db.addVaultItem(site.trim(), url.trim(), username.trim(), cipher.encrypt(secret), note.trim(), at, botId, if (kind == "key") "key" else "login", name.trim().ifBlank { site.trim() }, 0L)

    /** A blank newPassword keeps the old ciphertext. */
    fun update(id: Long, site: String, url: String, username: String, newPassword: String?, note: String, at: Long): Boolean {
        val row = db.vaultRow(id) ?: return false
        val enc = if (newPassword.isNullOrEmpty()) row.passwordEnc else cipher.encrypt(newPassword)
        return db.updateVaultItem(id, site.trim(), url.trim(), username.trim(), enc, note.trim(), at, row.botId, row.kind, row.name.ifBlank { site.trim() }, row.lastUsedAt)
    }

    fun updateEntry(id: Long, name: String, site: String, url: String, username: String, newSecret: String?, note: String, at: Long, botId: Long, kind: String): Boolean {
        val row = db.vaultRow(id) ?: return false
        val enc = if (newSecret.isNullOrEmpty()) row.passwordEnc else cipher.encrypt(newSecret)
        return db.updateVaultItem(id, site.trim(), url.trim(), username.trim(), enc, note.trim(), at, botId, if (kind == "key") "key" else "login", name.trim().ifBlank { site.trim() }, row.lastUsedAt)
    }

    fun delete(id: Long) { db.deleteVaultItem(id) }

    fun touchLastUsed(id: Long, at: Long) { db.touchVaultLastUsed(id, at) }

    fun matchInfo(pageUrl: String): VaultMatchInfo? = VaultRules.matchInfo(logins(), pageUrl)

    fun findForUse(botId: Long, query: String, pageUrl: String): VaultLogin? {
        val rows = logins(botId)
        val q = query.trim()
        if (q.isNotEmpty()) {
            val exact = rows.firstOrNull { listOf(it.name, it.site, it.url, VaultRules.siteFromUrl(it.url)).any { v -> v.equals(q, ignoreCase = true) } }
            if (exact != null) return exact
            val hit = rows.firstOrNull { it.name.contains(q, true) || it.site.contains(q, true) || it.url.contains(q, true) || it.username.contains(q, true) }
            if (hit != null) return hit
        }
        val page = pageUrl.trim()
        if (page.isNotEmpty()) return rows.firstOrNull { VaultRules.matchesPage(it.url, page) }
        return null
    }

    // Piece 67: 1Password credential saved encrypted; the item's own secret is never stored.
    fun setOnePassword(value: String): Boolean {
        val clean = value.trim()
        if (!clean.startsWith("op://") && !clean.startsWith("ops_")) {
            // Any non-empty service account token or secret reference is accepted, encrypted at rest.
            if (clean.isEmpty()) return false
        }
        db.setVaultMeta("one_password_enc", cipher.encrypt(clean))
        return true
    }
    fun hasOnePassword(): Boolean = !db.vaultMeta("one_password_enc").isNullOrBlank()
    fun onePasswordCredential(): String? {
        val enc = db.vaultMeta("one_password_enc") ?: return null
        return try { cipher.decrypt(enc) } catch (e: Exception) { null }
    }
    fun clearOnePassword() { db.setVaultMeta("one_password_enc", "") }

    /** Encrypted export with the PIN. Plaintext JSON is refused before anything is written. */
    fun exportEncrypted(pin: String, file: File): String {
        if (!VaultPinRules.validPin(pin)) return VaultRules.PIN_MIN_LINE
        val entries = org.json.JSONArray()
        for (r in db.vaultRows()) {
            val secret = password(r.id) ?: return VaultRules.DECRYPT_FAILED
            entries.put(JSONObject().apply {
                put("botId", r.botId); put("kind", r.kind); put("name", r.name.ifBlank { r.site }); put("site", r.site)
                put("url", r.url); put("username", r.username); put("secret", secret); put("note", r.note)
                put("lastUsedAt", r.lastUsedAt); put("createdAt", r.createdAt); put("updatedAt", r.updatedAt)
            })
        }
        val payload = JSONObject().apply { put("version", 1); put("entries", entries) }
        file.writeText(VaultPortable.encrypt(payload.toString(), pin))
        return VaultRules.exportOkLine(file.absolutePath)
    }

    /** Plain JSON export is always refused with a clear line. Never writes a secret file. */
    fun exportPlainJson(file: File): String = VaultRules.PLAIN_EXPORT_REFUSED

    fun importEncrypted(pin: String, file: File): String {
        if (!VaultPinRules.validPin(pin)) return VaultRules.PIN_MIN_LINE
        if (!file.exists()) return VaultRules.EXPORT_BAD_FILE
        val raw = try { file.readText() } catch (e: Exception) { return VaultRules.EXPORT_BAD_FILE }
        val o = try { JSONObject(raw) } catch (e: Exception) { return VaultRules.EXPORT_BAD_FILE }
        if (o.optInt("rookVaultExport", 0) != 1) {
            if (o.has("rows") || o.has("entries") || o.has("logins")) return VaultRules.PLAIN_IMPORT_REFUSED
            return VaultRules.EXPORT_BAD_FILE
        }
        val plain = VaultPortable.decrypt(raw, pin) ?: return VaultRules.EXPORT_BAD_PIN
        val payload = try { JSONObject(plain) } catch (e: Exception) { return VaultRules.EXPORT_BAD_PIN }
        val arr = payload.optJSONArray("entries") ?: return VaultRules.importOkLine(0)
        var count = 0
        for (i in 0 until arr.length()) {
            val e = arr.optJSONObject(i) ?: continue
            val any = e.optString("secret", "")
            if (any.isEmpty()) continue
            addEntry(e.optString("name"), e.optString("site"), e.optString("url"), e.optString("username"), any, e.optString("note"), System.currentTimeMillis(), e.optLong("botId", 1L), e.optString("kind", "login"))
            count++
        }
        return VaultRules.importOkLine(count)
    }
}

object VaultPrefs {
    private const val PREFS = "rook_vault"
    private const val KEY_LOCK_ON_CLOSE = "lock_on_close"

    /** On by default: lock the Vault when the app goes to the background or closes. */
    fun lockOnClose(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_LOCK_ON_CLOSE, true)

    fun setLockOnClose(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_LOCK_ON_CLOSE, on).apply()
    }
}

/** Pure Vault lock state: unlocked only after the phone credential, locked on background and after 2 minutes idle. */
class VaultLockMachine(val idleMs: Long = VaultRules.IDLE_MS) {
    var unlocked: Boolean = false
        private set
    var lastActivity: Long = 0L
        private set

    fun unlock(now: Long) {
        unlocked = true
        lastActivity = now
    }

    fun lock() {
        unlocked = false
    }

    fun touch(now: Long) {
        if (unlocked) lastActivity = now
    }

    /** Locks when 2 minutes pass with no touch. Returns true when this call locked it. */
    fun checkIdle(now: Long): Boolean {
        if (unlocked && lastActivity > 0L && now - lastActivity >= idleMs) {
            unlocked = false
            return true
        }
        return false
    }

    fun isUnlocked(now: Long): Boolean {
        checkIdle(now)
        return unlocked
    }

    /** The whole app left the foreground. The setting decides about the background lock. */
    fun onAppBackground(lockOnClose: Boolean) {
        if (lockOnClose) unlocked = false
    }
}

/** Process-wide Vault lock. The process start is locked; nothing decrypted is kept outside a call. */
object VaultSession {
    val machine = VaultLockMachine()

    @Synchronized
    fun isUnlocked(now: Long = System.currentTimeMillis()): Boolean = machine.isUnlocked(now)

    @Synchronized
    fun unlock(now: Long = System.currentTimeMillis()) { machine.unlock(now) }

    /** Piece 67: unlocks only after the PIN hash verifies. Wrong PIN keeps the Vault locked. */
    @Synchronized
    fun unlockWithPin(store: VaultPinStore, pin: String, now: Long = System.currentTimeMillis()): VaultPinResult {
        val r = store.verify(pin, now)
        if (r.ok) machine.unlock(now) else machine.lock()
        return r
    }

    @Synchronized
    fun lock() { machine.lock() }

    @Synchronized
    fun touch(now: Long = System.currentTimeMillis()) { machine.touch(now) }

    @Synchronized
    fun checkIdle(now: Long = System.currentTimeMillis()): Boolean = machine.checkIdle(now)

    @Synchronized
    fun onAppBackground(lockOnClose: Boolean) { machine.onAppBackground(lockOnClose) }

    @Synchronized
    fun resetForTest() { machine.lock() }
}

/** Copies passwords to the clipboard and clears them after 30 seconds. Never logs a value. */
object VaultClipboard {
    private val handler = Handler(Looper.getMainLooper())
    private var pendingClear: Runnable? = null
    @Volatile
    var onCleared: (() -> Unit)? = null

    fun copyUsername(context: Context, username: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        cm.setPrimaryClip(ClipData.newPlainText(VaultRules.CLIPBOARD_LABEL_USERNAME, username))
    }

    fun copyPassword(context: Context, password: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        cm.setPrimaryClip(ClipData.newPlainText(VaultRules.CLIPBOARD_LABEL_PASSWORD, password))
        val app = context.applicationContext
        pendingClear?.let { handler.removeCallbacks(it) }
        val clear = Runnable {
            clearIfPassword(app)
            pendingClear = null
            onCleared?.invoke()
        }
        pendingClear = clear
        handler.postDelayed(clear, VaultRules.CLIPBOARD_SECONDS * 1000L)
    }

    private fun clearIfPassword(context: Context) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        val clip = try { cm.primaryClip } catch (e: Exception) { null }
        val label = clip?.description?.label?.toString().orEmpty()
        if (label != VaultRules.CLIPBOARD_LABEL_PASSWORD) return
        try {
            if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip()
            else cm.setPrimaryClip(ClipData.newPlainText("", ""))
        } catch (e: Exception) {
        }
    }

    /** Clears a copied password at once, for example when the Vault locks. */
    fun clearNow(context: Context) {
        pendingClear?.let { handler.removeCallbacks(it) }
        pendingClear = null
        clearIfPassword(context.applicationContext)
    }
}

/** Starts the system credential prompt (BiometricPrompt with device credential fallback). */
object VaultAuth {
    fun hasDeviceLock(context: Context): Boolean {
        val km = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager ?: return false
        return km.isDeviceSecure
    }

    /** API 26/27 fallback: the standard confirm-credential screen. */
    fun legacyIntent(context: Context): Intent? {
        val km = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager ?: return null
        return km.createConfirmDeviceCredentialIntent("Unlock Vault", "Use your phone screen lock")
    }

    /** API 28+: BiometricPrompt with the phone screen lock allowed as fallback. Cancel returns false. */
    @android.annotation.TargetApi(28)
    fun prompt(activity: Activity, onResult: (Boolean) -> Unit) {
        if (!hasDeviceLock(activity)) { onResult(false); return }
        try {
            val builder = android.hardware.biometrics.BiometricPrompt.Builder(activity)
                .setTitle("Unlock Vault")
                .setSubtitle("Use your phone screen lock")
            if (Build.VERSION.SDK_INT >= 30) {
                builder.setAllowedAuthenticators(
                    android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_WEAK or
                        android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL
                )
            } else {
                @Suppress("DEPRECATION")
                builder.setDeviceCredentialAllowed(true)
            }
            val prompt = builder.build()
            prompt.authenticate(
                android.os.CancellationSignal(),
                ContextCompat.getMainExecutor(activity),
                object : android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: android.hardware.biometrics.BiometricPrompt.AuthenticationResult?) {
                        onResult(true)
                    }
                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                        onResult(false)
                    }
                }
            )
        } catch (e: Exception) {
            onResult(false)
        }
    }
}

/** Shared clipboard helper for the Vault screen and tests. */
object VaultClipboardRules {
    fun shouldClear(label: String?): Boolean = label == VaultRules.CLIPBOARD_LABEL_PASSWORD
}
