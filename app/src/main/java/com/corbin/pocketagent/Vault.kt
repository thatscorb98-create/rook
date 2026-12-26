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
    val note: String
)

data class VaultRow(
    val id: Long,
    val site: String,
    val url: String,
    val username: String,
    val passwordEnc: String,
    val note: String,
    val createdAt: Long,
    val updatedAt: Long
)

data class VaultMatchInfo(val site: String, val matched: Boolean, val count: Int)

/** Pure Vault rules. No Android types, so unit tests can drive every path. */
object VaultRules {
    const val ABL_OFF = "Vault: off"
    const val ABL_OFF_BODY = "Abliterated mode: saved logins are off here. Nothing is read, written or filled."
    const val LOCKED_TITLE = "Vault is locked"
    const val LOCKED_BODY = "Unlock with your phone screen lock to see saved logins."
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
    fun fillScript(username: String, password: String): String {
        val u = JSONObject.quote(username)
        val p = JSONObject.quote(password)
        return "(function(){" +
            "function vis(e){if(!e)return false;var r=e.getBoundingClientRect();var s=window.getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
            "function setv(e,v){try{var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value');if(d&&d.set){d.set.call(e,v);}else{e.value=v;}}catch(x){e.value=v;}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}" +
            "var ps=[],us=[];document.querySelectorAll('input').forEach(function(e){if(!vis(e)||e.disabled||e.readOnly)return;var t=(e.type||'text').toLowerCase();if(t==='password')ps.push(e);else if(t==='text'||t==='email'||t==='tel'||t==='username')us.push(e);});" +
            "if(ps.length===0)return 'no-password';var pw=ps[0];var uu=null;" +
            "for(var i=0;i<us.length;i++){var r=us[i].getBoundingClientRect(),pr=pw.getBoundingClientRect();if(r.top<=pr.bottom&&r.bottom>=pr.top&&r.right<=pr.left+40&&r.left<pr.left){uu=us[i];}}" +
            "if(!uu&&us.length>0){uu=us[0];}" +
            "if(uu)setv(uu,$u);setv(pw,$p);return 'filled';})()"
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
    fun logins(): List<VaultLogin> = db.vaultRows().map { VaultLogin(it.id, it.site, it.url, it.username, it.note) }

    fun login(id: Long): VaultLogin? = db.vaultRow(id)?.let { VaultLogin(it.id, it.site, it.url, it.username, it.note) }

    /** Decrypts the password in memory for a copy or a browser fill. Returns null if the key cannot decrypt it. */
    fun password(id: Long): String? {
        val row = db.vaultRow(id) ?: return null
        return try { cipher.decrypt(row.passwordEnc) } catch (e: Exception) { null }
    }

    fun add(site: String, url: String, username: String, password: String, note: String, at: Long): Long =
        db.addVaultItem(site.trim(), url.trim(), username.trim(), cipher.encrypt(password), note.trim(), at)

    /** A blank newPassword keeps the old ciphertext. */
    fun update(id: Long, site: String, url: String, username: String, newPassword: String?, note: String, at: Long): Boolean {
        val row = db.vaultRow(id) ?: return false
        val enc = if (newPassword.isNullOrEmpty()) row.passwordEnc else cipher.encrypt(newPassword)
        return db.updateVaultItem(id, site.trim(), url.trim(), username.trim(), enc, note.trim(), at)
    }

    fun delete(id: Long) { db.deleteVaultItem(id) }

    fun matchInfo(pageUrl: String): VaultMatchInfo? = VaultRules.matchInfo(logins(), pageUrl)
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
