package com.corbin.pocketagent

import android.content.Context
import java.net.URI
import java.util.Locale

/** The custom-provider key uses the same Android Keystore key as the Vault. */
object ProviderCrypto {
    const val KEY_ALIAS = "rook_vault_aes_v1"
}

/** Pure rules for custom OpenAI-compatible providers (piece 39). No Android types. */
object ProviderRules {
    const val MAX_NAME = 40
    const val MAX_MODEL = 120

    /** Base URL must be HTTPS and have a host. Nothing else is changed. */
    fun validateBaseUrl(raw: String): String? {
        val u = raw.trim()
        if (u.isEmpty()) return "Base URL is required."
        if (!u.startsWith("https://", ignoreCase = true)) return "Base URL must start with https://."
        if (u.any { it.isWhitespace() }) return "Base URL cannot contain spaces."
        return try {
            val uri = URI(u)
            if (!uri.scheme.equals("https", ignoreCase = true)) return "Base URL must start with https://."
            val host = uri.host
            if (host.isNullOrBlank()) return "Base URL needs a host name."
            if (uri.userInfo != null) return "Do not put a name or password in the base URL."
            null
        } catch (e: Exception) {
            "Base URL is not a valid web address."
        }
    }

    fun validateName(raw: String): String? {
        val n = raw.trim()
        if (n.isEmpty()) return "Name is required."
        if (n.length > MAX_NAME) return "Name must be $MAX_NAME characters or less."
        return null
    }

    fun validateModel(raw: String): String? {
        val m = raw.trim()
        if (m.isEmpty()) return "Model name is required."
        if (m.length > MAX_MODEL) return "Model name must be $MAX_MODEL characters or less."
        return null
    }

    /**
     * Only appends /chat/completions to the typed base URL. It never adds /v1.
     * https://host/v1 -> https://host/v1/chat/completions
     * https://host -> https://host/chat/completions
     */
    fun chatUrl(baseUrl: String): String = baseUrl.trim().trimEnd('/') + "/chat/completions"

    /** Validates the whole add/edit form. A blank key is allowed only when editing an existing provider. */
    fun validate(name: String, baseUrl: String, model: String, key: String, isNew: Boolean): String? {
        validateName(name)?.let { return it }
        validateBaseUrl(baseUrl)?.let { return it }
        validateModel(model)?.let { return it }
        if (isNew && key.trim().isEmpty()) return "API key is required."
        if (key.isNotEmpty() && key.trim().isEmpty()) return "API key cannot be only spaces."
        return null
    }

    /** Shows only the last 4 characters. Never shows a full key. */
    fun maskedKey(key: String): String {
        val k = key.trim()
        if (k.isEmpty()) return "••••"
        return if (k.length <= 4) "••••" else "••••" + k.takeLast(4)
    }
}

/** One saved custom provider. keyEnc is ciphertext only; the plain key is never stored here. */
data class CustomProvider(
    val id: Long,
    val name: String,
    val baseUrl: String,
    val model: String,
    val keyEnc: String,
    val enabled: Boolean,
    val createdAt: Long,
    val updatedAt: Long
)

/** SQLite operations used by ProviderStore; fake in unit tests. */
interface ProviderBackend {
    fun providerRows(): List<CustomProvider>
    fun providerRow(id: Long): CustomProvider?
    fun addProvider(name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, at: Long): Long
    fun updateProvider(id: Long, name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, updatedAt: Long): Boolean
    fun deleteProvider(id: Long): Boolean
}

/** Stores custom providers in SQLite with the key encrypted by the Vault cipher. */
class ProviderStore(
    private val backend: ProviderBackend,
    private val cipher: VaultCipher = AndroidVaultCipher()
) {
    fun providers(): List<CustomProvider> = backend.providerRows().sortedBy { it.id }

    fun provider(id: Long): CustomProvider? = backend.providerRow(id)

    /** Decrypts in memory only for a test or a model call. Never log the result. */
    fun keyFor(row: CustomProvider): String? = try {
        cipher.decrypt(row.keyEnc).takeIf { it.isNotBlank() }
    } catch (e: Exception) {
        null
    }

    fun maskedKey(row: CustomProvider): String = keyFor(row)?.let { ProviderRules.maskedKey(it) } ?: "••••"

    fun add(name: String, baseUrl: String, model: String, key: String, now: Long): Long {
        val enc = cipher.encrypt(key.trim())
        return backend.addProvider(name.trim(), baseUrl.trim(), model.trim(), enc, true, now)
    }

    /** A blank newKey keeps the old ciphertext. */
    fun update(id: Long, name: String, baseUrl: String, model: String, newKey: String?, now: Long): Boolean {
        val row = backend.providerRow(id) ?: return false
        val enc = if (newKey.isNullOrBlank()) row.keyEnc else cipher.encrypt(newKey.trim())
        return backend.updateProvider(id, name.trim(), baseUrl.trim(), model.trim(), enc, row.enabled, now)
    }

    fun setEnabled(id: Long, enabled: Boolean, now: Long): Boolean {
        val row = backend.providerRow(id) ?: return false
        return backend.updateProvider(id, row.name, row.baseUrl, row.model, row.keyEnc, enabled, now)
    }

    fun delete(id: Long): Boolean = backend.deleteProvider(id)

    /** The endpoint used for calls. provider id keeps its health record separate from every other provider. */
    fun endpoint(row: CustomProvider): Endpoint? {
        if (!row.enabled) return null
        val key = keyFor(row) ?: return null
        return Endpoint(
            provider = "custom:${row.id}",
            displayName = row.name,
            baseUrl = row.baseUrl.trim(),
            key = key,
            model = row.model.trim(),
            supportsImages = false
        )
    }
}

/** Pure chain ordering rules. Built-ins stay Gemini -> NVIDIA -> Kitani; custom providers default after them. */
object ProviderOrderRules {
    private const val BUILTIN_PREFIX = "builtin:"
    private const val CUSTOM_PREFIX = "custom:"
    private val RANK = mapOf("gemini" to 1, "nvidia" to 2, "kitani" to 3)

    fun builtinKey(ep: Endpoint): String = BUILTIN_PREFIX + ep.provider.trim().lowercase(Locale.US)
    fun customKey(id: Long): String = CUSTOM_PREFIX + id

    fun defaultOrder(builtins: List<Endpoint>, rows: List<CustomProvider>): List<String> {
        val out = mutableListOf<String>()
        builtins.forEach { k -> val key = builtinKey(k); if (key !in out) out.add(key) }
        rows.sortedBy { it.id }.forEach { out.add(customKey(it.id)) }
        return out
    }

    /** Keeps saved positions for providers that still exist, then appends new ones in default order. */
    fun effective(saved: List<String>, builtins: List<Endpoint>, rows: List<CustomProvider>): List<String> {
        val all = defaultOrder(builtins, rows)
        val allowed = all.toSet()
        val out = mutableListOf<String>()
        for (k in saved) if (k in allowed && k !in out) out.add(k)
        for (k in all) if (k !in out) out.add(k)
        return out
    }

    fun move(order: List<String>, key: String, delta: Int): List<String> {
        val i = order.indexOf(key)
        val j = i + delta
        if (i < 0 || j < 0 || j >= order.size) return order
        val m = order.toMutableList()
        val t = m[i]
        m[i] = m[j]
        m[j] = t
        return m
    }

    /** Full chain order for enabled providers. Disabled custom providers stay in the order but are not endpoints. */
    fun orderedEndpoints(
        builtins: List<Endpoint>,
        rows: List<CustomProvider>,
        savedOrder: List<String>,
        endpointFor: (CustomProvider) -> Endpoint?
    ): List<Endpoint> {
        val builtinByKey = builtins.associateBy { builtinKey(it) }
        val rowByKey = rows.associateBy { customKey(it.id) }
        val out = mutableListOf<Endpoint>()
        for (k in effective(savedOrder, builtins, rows)) {
            val builtin = builtinByKey[k]
            if (builtin != null) {
                out.add(builtin)
                continue
            }
            val row = rowByKey[k] ?: continue
            if (row.enabled) endpointFor(row)?.let { out.add(it) }
        }
        return out
    }

    /**
     * FallbackRules.order helper: when a custom provider is present, keep the chain order exactly as given
     * (the saved order already places custom providers after the built-ins unless reordered).
     * Built-in-only lists keep the old Gemini -> NVIDIA -> Kitani sort.
     */
    fun hasCustom(allowed: List<Endpoint>): Boolean =
        allowed.any { it.provider.trim().lowercase(Locale.US) !in RANK }

    fun sortAllowed(allowed: List<Endpoint>): List<Endpoint> {
        if (hasCustom(allowed)) return allowed
        return allowed.sortedWith(compareBy({ RANK[it.provider.trim().lowercase(Locale.US)] ?: 99 }, { allowed.indexOf(it) }))
    }
}

/** Phone persistence for the provider order and the live custom-provider endpoints. */
object CustomProviders {
    private const val PREFS = "rook_provider_order"
    private const val K_ORDER = "order"

    fun savedOrder(context: Context): List<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(K_ORDER, "").orEmpty().split("\n").map { it.trim() }.filter { it.isNotEmpty() }

    fun saveOrder(context: Context, order: List<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(K_ORDER, order.joinToString("\n")).apply()
    }

    /** Pure decision: Abliterated never gets custom providers. */
    fun withCustom(
        abliterated: Boolean,
        builtins: List<Endpoint>,
        rows: List<CustomProvider>,
        savedOrder: List<String>,
        endpointFor: (CustomProvider) -> Endpoint?
    ): List<Endpoint> =
        if (abliterated) builtins else ProviderOrderRules.orderedEndpoints(builtins, rows, savedOrder, endpointFor)

    /** Normal mode adds enabled custom providers in saved chain order. Abliterated gets built-ins only. */
    fun runtimeNormal(context: Context?, builtins: List<Endpoint>): List<Endpoint> {
        if (context == null) return builtins
        if (ModePrefs.isAbliterated(context)) return builtins
        return try {
            val store = ProviderStore(MemoryDb(context))
            withCustom(false, builtins, store.providers(), savedOrder(context)) { store.endpoint(it) }
        } catch (e: Exception) {
            builtins
        }
    }

    fun move(context: Context, builtins: List<Endpoint>, rows: List<CustomProvider>, key: String, delta: Int): List<String> {
        val current = ProviderOrderRules.effective(savedOrder(context), builtins, rows)
        val moved = ProviderOrderRules.move(current, key, delta)
        saveOrder(context, moved)
        return moved
    }
}
