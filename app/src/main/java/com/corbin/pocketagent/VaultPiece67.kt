package com.corbin.pocketagent

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** Piece 67: PIN state. Only a random salt and a PBKDF2 hash are stored, never the PIN. */
data class VaultPinState(
    val salt: String = "",
    val hash: String = "",
    val iterations: Int = VaultPinRules.ITERATIONS,
    val failed: Int = 0,
    val lockUntil: Long = 0L
)
data class VaultPinResult(
    val ok: Boolean,
    val error: String = "",
    val locked: Boolean = false,
    val lockUntil: Long = 0L,
    val state: VaultPinState? = null
)

object VaultPinRules {
    const val ITERATIONS = 120000
    const val LOCK_MS = 60_000L
    const val MAX_FAILS = 5

    fun validPin(pin: String?): Boolean = Regex("^\\d{6,}$").matches(pin.orEmpty())

    fun newSalt(): String {
        val b = ByteArray(16)
        SecureRandom().nextBytes(b)
        return Base64.getEncoder().encodeToString(b)
    }

    /** PBKDF2-HMAC-SHA256. The PIN itself is never stored or logged. */
    fun hash(pin: String, salt: String, iterations: Int = ITERATIONS): String {
        val spec = PBEKeySpec(pin.toCharArray(), Base64.getDecoder().decode(salt), iterations.coerceAtLeast(1), 256)
        val key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        return Base64.getEncoder().encodeToString(key)
    }

    fun setPin(pin: String, iterations: Int = ITERATIONS): VaultPinResult {
        if (!validPin(pin)) return VaultPinResult(false, VaultRules.PIN_MIN_LINE)
        val salt = newSalt()
        val state = VaultPinState(salt, hash(pin, salt, iterations), iterations, 0, 0L)
        return VaultPinResult(true, state = state)
    }

    fun verify(pin: String, state: VaultPinState, now: Long): VaultPinResult {
        if (state.hash.isBlank()) return VaultPinResult(false, VaultRules.PIN_NO_PIN, state = state)
        if (state.lockUntil > now) return VaultPinResult(false, VaultRules.PIN_LOCKED, locked = true, lockUntil = state.lockUntil, state = state)
        val got = try { hash(pin, state.salt, state.iterations) } catch (e: Exception) { "" }
        val same = got.isNotEmpty() && got.length == state.hash.length && constantTime(got.toByteArray(), state.hash.toByteArray())
        if (same) return VaultPinResult(true, state = state.copy(failed = 0, lockUntil = 0L))
        val failed = state.failed + 1
        if (failed >= MAX_FAILS) {
            val until = now + LOCK_MS
            return VaultPinResult(false, VaultRules.PIN_LOCKED, locked = true, lockUntil = until, state = state.copy(failed = 0, lockUntil = until))
        }
        return VaultPinResult(false, VaultRules.PIN_WRONG, state = state.copy(failed = failed))
    }

    private fun constantTime(a: ByteArray, b: ByteArray): Boolean {
        if (a.size != b.size) return false
        var diff = 0
        for (i in a.indices) diff = diff or (a[i].toInt() xor b[i].toInt())
        return diff == 0
    }
}

/** Stores only salt, hash, iteration count, fail count and lock time in private SharedPreferences. */
class VaultPinStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("rook_vault", Context.MODE_PRIVATE)

    fun isSet(): Boolean = !prefs.getString("pin_hash", "").isNullOrBlank()
    fun lockUntil(): Long = prefs.getLong("pin_lock_until", 0L)
    fun state(): VaultPinState = VaultPinState(
        salt = prefs.getString("pin_salt", "").orEmpty(),
        hash = prefs.getString("pin_hash", "").orEmpty(),
        iterations = prefs.getInt("pin_iterations", VaultPinRules.ITERATIONS),
        failed = prefs.getInt("pin_failed", 0),
        lockUntil = prefs.getLong("pin_lock_until", 0L)
    )
    private fun write(s: VaultPinState) {
        prefs.edit()
            .putString("pin_salt", s.salt).putString("pin_hash", s.hash)
            .putInt("pin_iterations", s.iterations).putInt("pin_failed", s.failed)
            .putLong("pin_lock_until", s.lockUntil).apply()
    }
    fun set(pin: String): VaultPinResult {
        if (isSet()) return VaultPinResult(false, "A Vault PIN is already set.")
        val r = VaultPinRules.setPin(pin)
        if (r.ok && r.state != null) write(r.state)
        return r
    }
    fun verify(pin: String, now: Long = System.currentTimeMillis()): VaultPinResult {
        val r = VaultPinRules.verify(pin, state(), now)
        if (r.state != null) write(r.state)
        return r
    }
}

/** Piece 67: encrypted export format. PBKDF2-HMAC-SHA256 + AES-256-GCM. */
object VaultPortable {
    private const val ITERATIONS = 120000
    private fun key(pin: String, salt: ByteArray, iterations: Int): SecretKeySpec {
        val spec = PBEKeySpec(pin.toCharArray(), salt, iterations.coerceAtLeast(1), 256)
        return SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded, "AES")
    }
    fun encrypt(payloadJson: String, pin: String): String {
        val salt = ByteArray(16); val iv = ByteArray(12)
        SecureRandom().nextBytes(salt); SecureRandom().nextBytes(iv)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(pin, salt, ITERATIONS), GCMParameterSpec(128, iv))
        val body = cipher.doFinal(payloadJson.toByteArray(Charsets.UTF_8))
        val tag = cipher.iv.size.let { _ -> body.size }
        // GCM tag is the last 16 bytes of doFinal output in JCE.
        val ciphertext = body.copyOfRange(0, body.size - 16)
        val tagBytes = body.copyOfRange(body.size - 16, body.size)
        return JSONObject().apply {
            put("rookVaultExport", 1); put("kdf", "pbkdf2-sha256"); put("iterations", ITERATIONS)
            put("salt", Base64.getEncoder().encodeToString(salt))
            put("iv", Base64.getEncoder().encodeToString(iv))
            put("tag", Base64.getEncoder().encodeToString(tagBytes))
            put("ciphertext", Base64.getEncoder().encodeToString(ciphertext))
        }.toString(2)
    }
    fun decrypt(text: String, pin: String): String? {
        return try {
            val o = JSONObject(text)
            if (o.optInt("rookVaultExport", 0) != 1) return null
            val salt = Base64.getDecoder().decode(o.getString("salt"))
            val iv = Base64.getDecoder().decode(o.getString("iv"))
            val tag = Base64.getDecoder().decode(o.getString("tag"))
            val ct = Base64.getDecoder().decode(o.getString("ciphertext"))
            val all = ByteArray(ct.size + tag.size)
            System.arraycopy(ct, 0, all, 0, ct.size)
            System.arraycopy(tag, 0, all, ct.size, tag.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(pin, salt, o.optInt("iterations", ITERATIONS)), GCMParameterSpec(128, iv))
            String(cipher.doFinal(all), Charsets.UTF_8)
        } catch (e: Exception) { null }
    }
    fun isEncryptedExport(text: String): Boolean = try { JSONObject(text).optInt("rookVaultExport", 0) == 1 } catch (e: Exception) { false }
    fun looksPlainVault(text: String): Boolean = try {
        val o = JSONObject(text); o.has("rows") || o.has("entries") || o.has("logins")
    } catch (e: Exception) { false }
}

/** Piece 67: 1Password handoff. Calls 1Password's own API at use time and never stores the item secret. */
data class OnePasswordResult(val ok: Boolean, val value: String = "", val error: String = "")

object OnePasswordRules {
    const val DEFAULT_BASE = "https://api.1password.com"
    private val refRe = Regex("^op://([^/]+)/([^/]+)/([^/]+)/?$")

    fun parseReference(ref: String): Triple<String, String, String>? {
        val m = refRe.matchEntire(ref.trim()) ?: return null
        return Triple(m.groupValues[1], m.groupValues[2], m.groupValues[3])
    }
    fun apiUrl(vault: String, item: String, base: String = DEFAULT_BASE): String =
        base.trimEnd('/') + "/v1/vaults/" + vault + "/items/" + item
    fun isServiceToken(cred: String): Boolean = cred.trim().startsWith("ops_")
    fun acceptsCredential(value: String): Boolean = value.trim().isNotEmpty()

    /** fetch takes (url, headers) and returns (status, body). Injected in tests; real HTTP by default. */
    fun read(credential: String, reference: String = "", base: String = DEFAULT_BASE, fetch: ((String, Map<String, String>) -> Pair<Int, String>)? = null): OnePasswordResult {
        val cred = credential.trim()
        if (cred.isEmpty()) return OnePasswordResult(false, error = VaultRules.ONEPASSWORD_NOT_AVAILABLE)
        val ref = reference.trim().ifEmpty { if (cred.startsWith("op://")) cred else "" }
        val parts = parseReference(ref) ?: return OnePasswordResult(false, error = VaultRules.ONEPASSWORD_BAD_REF)
        val token = if (cred.startsWith("op://")) "" else cred
        if (token.isEmpty()) return OnePasswordResult(false, error = VaultRules.ONEPASSWORD_TOKEN_REQUIRED)
        val url = apiUrl(parts.first, parts.second, base)
        val headers = mapOf("Authorization" to "Bearer $token", "Accept" to "application/json")
        val reply = try {
            if (fetch != null) fetch(url, headers) else httpGet(url, headers)
        } catch (e: Exception) { return OnePasswordResult(false, error = VaultRules.ONEPASSWORD_API_FAILED) }
        if (reply.first !in 200..299) return OnePasswordResult(false, error = VaultRules.ONEPASSWORD_API_FAILED)
        return try {
            val item = JSONObject(reply.second)
            val fields = item.optJSONArray("fields")
            var found = ""
            if (fields != null) {
                for (i in 0 until fields.length()) {
                    val f = fields.optJSONObject(i) ?: continue
                    val id = f.optString("id", f.optString("label", ""))
                    if (id.equals(parts.third, ignoreCase = true) || found.isEmpty()) {
                        val v = f.optString("value", "")
                        if (v.isNotEmpty()) { found = v; if (id.equals(parts.third, true)) break }
                    }
                }
            }
            if (found.isEmpty()) OnePasswordResult(false, error = VaultRules.ONEPASSWORD_API_FAILED)
            else OnePasswordResult(true, found)
        } catch (e: Exception) { OnePasswordResult(false, error = VaultRules.ONEPASSWORD_API_FAILED) }
    }

    private fun httpGet(url: String, headers: Map<String, String>): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = "GET"; c.connectTimeout = 15000; c.readTimeout = 20000
        for ((k, v) in headers) c.setRequestProperty(k, v)
        val code = c.responseCode
        val stream = if (code in 200..299) c.inputStream else c.errorStream
        val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
        return Pair(code, body)
    }
}
