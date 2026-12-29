package com.corbin.pocketagent

import java.util.Locale

/**
 * Piece 80: per-bot model and provider allowlist. No Android types.
 *
 * Encoding (stable for sync with desktop):
 * - allowedModels blank -> no restriction, the bot uses the global default list.
 * - allowedModels "none" -> the bot explicitly allows no models and must stop.
 * - allowedModels comma list of endpoint keys (gemini, nvidia, kitani, custom:<id>) -> only those.
 * - allowedProviders blank -> every provider in the allowed model list is allowed.
 * - allowedProviders "none" -> no provider allowed; otherwise comma list of provider keys.
 * A saved key that is no longer on this device is dropped safely and reported in a plain note.
 */
object BotModelAllowlist {
    const val NONE = "none"
    const val TITLE = "Allowed models"
    const val HELP = "Pick the models this bot may use. With nothing picked, it uses the global model list."
    const val GLOBAL_LINE = "No models picked for this bot, so it uses the global model list."
    const val PROVIDER_TITLE = "Allowed providers"
    const val PROVIDER_HELP = "Pick the providers this bot may use. With nothing picked, every provider in its model list is allowed."
    const val PROVIDER_GLOBAL_LINE = "No providers picked for this bot, so every provider in its model list is allowed."
    const val NO_MODELS_WARNING = "This bot has no allowed models, so it will stop instead of calling a model."
    const val NO_PROVIDERS_WARNING = "This bot has no allowed providers, so it will stop instead of calling a model."
    const val ABLITERATED_LINE = "Model allowlist: off"
    const val DROPPED_MODEL_NOTE = "A saved model is no longer on this device, so it was dropped from this bot's allowed list."
    const val DROPPED_PROVIDER_NOTE = "A saved provider is no longer on this device, so it was dropped from this bot's allowed list."
    const val NOT_ALLOWED_MODEL = "is not allowed to use that model"
    const val NOT_ALLOWED_PROVIDER = "is not allowed to use that provider"

    data class Clean(
        val keys: Set<String> = emptySet(),
        val dropped: List<String> = emptyList(),
        val none: Boolean = false,
        val global: Boolean = false,
        val note: String = ""
    )

    data class Resolution(
        val endpoints: List<Endpoint> = emptyList(),
        val blocked: List<Endpoint> = emptyList(),
        val firstAllowed: Endpoint? = null,
        val usedFallback: Boolean = false,
        val stopped: String = "",
        val line: String = "",
        val droppedNote: String = "",
        val globalFallback: Boolean = false
    ) {
        val ok: Boolean get() = stopped.isBlank() && endpoints.isNotEmpty()
    }

    fun parse(raw: String?): List<String> =
        raw.orEmpty().split(',').map { it.trim().lowercase(Locale.US) }.filter { it.isNotEmpty() }.distinct()

    fun encode(values: Collection<String>): String =
        values.map { it.trim().lowercase(Locale.US) }.filter { it.isNotEmpty() }.distinct().joinToString(",")

    fun modelKey(ep: Endpoint): String = BotModelRules.key(ep)
    fun providerKey(ep: Endpoint): String = ep.provider.trim().lowercase(Locale.US)

    fun providerOptions(endpoints: List<Endpoint>): List<Pair<String, String>> {
        val out = mutableListOf<Pair<String, String>>()
        for (ep in endpoints) {
            val k = providerKey(ep)
            if (out.none { it.first == k }) out.add(k to ep.displayName)
        }
        return out
    }

    fun cleanModels(raw: String?, endpoints: List<Endpoint>): Clean {
        val txt = raw.orEmpty().trim()
        if (txt.isEmpty()) return Clean(global = true)
        val parsed = parse(txt)
        if (parsed.size == 1 && parsed[0] == NONE) return Clean(none = true)
        val available = endpoints.map { modelKey(it) }.toSet()
        val kept = parsed.filter { it in available }.toSet()
        val dropped = parsed.filter { it !in available }
        val note = if (dropped.isNotEmpty()) DROPPED_MODEL_NOTE else ""
        val explicitNone = kept.isEmpty() && dropped.isNotEmpty()
        return Clean(keys = kept, dropped = dropped, none = explicitNone, global = false, note = note)
    }

    fun cleanProviders(raw: String?, endpoints: List<Endpoint>): Clean {
        val txt = raw.orEmpty().trim()
        if (txt.isEmpty()) return Clean(global = true)
        val parsed = parse(txt)
        if (parsed.size == 1 && parsed[0] == NONE) return Clean(none = true)
        val available = endpoints.map { providerKey(it) }.toSet()
        val kept = parsed.filter { it in available }.toSet()
        val dropped = parsed.filter { it !in available }
        val note = if (dropped.isNotEmpty()) DROPPED_PROVIDER_NOTE else ""
        val explicitNone = kept.isEmpty() && dropped.isNotEmpty()
        return Clean(keys = kept, dropped = dropped, none = explicitNone, global = false, note = note)
    }

    fun plainName(ep: Endpoint): String {
        val p = providerKey(ep)
        return when {
            p == "gemini" -> "the fast one"
            p == "nvidia" -> "the NVIDIA one"
            p == "kitani" -> "the free one"
            ep.displayName.isNotBlank() -> ep.displayName.trim()
            else -> "another model"
        }
    }

    fun modelLabel(ep: Endpoint): String =
        if (ep.model.isBlank()) ep.displayName else "${ep.displayName} (${ep.model})"

    fun blockedLine(botName: String, blocked: Endpoint, allowed: Endpoint, providerBlocked: Boolean): String {
        val who = botName.trim().ifBlank { "This bot" }
        val why = if (providerBlocked) NOT_ALLOWED_PROVIDER else NOT_ALLOWED_MODEL
        return "$who $why, so I used ${plainName(allowed)}."
    }

    fun stoppedLine(botName: String, whyModels: Boolean): String {
        val who = botName.trim().ifBlank { "This bot" }
        return if (whyModels) "$who has no allowed models, so no model was called. Pick at least one in Options > Bots."
        else "$who has no allowed providers, so no model was called. Pick at least one in Options > Bots."
    }

    /** Resolves the bot's own model choice plus the shared chain, then filters by its allowlists. */
    fun resolve(
        shared: List<Endpoint>,
        bot: Bot,
        abliterated: Boolean = false,
        abliteratedEndpoint: Endpoint? = null
    ): Resolution {
        // Abliterated comes first: its own block wins over any bot allowlist.
        if (abliterated) {
            val only = abliteratedEndpoint?.let { listOf(it) } ?: shared
            return Resolution(endpoints = only, globalFallback = true)
        }
        if (shared.isEmpty()) return Resolution(stopped = "No model is configured.")
        val ordered = BotModelRules.resolve(shared, bot.model, false)
        return resolveOrdered(ordered, bot, false)
    }

    /** Same filter for callers that already built a custom endpoint order (for example a vision offer). */
    fun resolveOrdered(
        ordered: List<Endpoint>,
        bot: Bot,
        abliterated: Boolean = false,
        abliteratedEndpoint: Endpoint? = null
    ): Resolution {
        if (abliterated) {
            val only = abliteratedEndpoint?.let { listOf(it) } ?: ordered
            return Resolution(endpoints = only, globalFallback = true)
        }
        if (ordered.isEmpty()) return Resolution(stopped = "No model is configured.")
        val models = cleanModels(bot.allowedModels, ordered)
        val providers = cleanProviders(bot.allowedProviders, ordered)
        val modelKeys: Set<String>? = if (models.global) null else models.keys
        val providerKeys: Set<String>? = if (providers.global) null else providers.keys
        val droppedNote = listOf(models.note, providers.note).filter { it.isNotBlank() }.joinToString(" ")
        val allowed = ordered.filter { ep ->
            (modelKeys == null || modelKey(ep) in modelKeys) && (providerKeys == null || providerKey(ep) in providerKeys)
        }
        if (allowed.isEmpty()) {
            val modelsBlockAll = modelKeys != null && modelKeys.isEmpty()
            val providersBlockAll = providerKeys != null && providerKeys.isEmpty()
            val stopped = when {
                modelsBlockAll -> stoppedLine(bot.name, whyModels = true)
                providersBlockAll -> stoppedLine(bot.name, whyModels = false)
                else -> "${bot.name.trim().ifBlank { "This bot" }} has no allowed model for this run, so no model was called. Change its allowlist in Options > Bots."
            }
            return Resolution(
                endpoints = emptyList(),
                blocked = ordered,
                stopped = stopped,
                droppedNote = droppedNote,
                globalFallback = models.global
            )
        }
        val wanted = ordered.first()
        val wantedAllowed = allowed.any { modelKey(it) == modelKey(wanted) && providerKey(it) == providerKey(wanted) }
        val allowedKeys = allowed.map { modelKey(it) to providerKey(it) }.toSet()
        val blocked = ordered.filter { (modelKey(it) to providerKey(it)) !in allowedKeys }
        val firstAllowed = allowed.first()
        val usedFallback = !wantedAllowed
        val providerBlocked = if (usedFallback) {
            val modelOk = modelKeys == null || modelKey(wanted) in modelKeys
            modelOk && providerKeys != null && providerKey(wanted) !in providerKeys
        } else false
        val line = if (usedFallback) blockedLine(bot.name, wanted, firstAllowed, providerBlocked) else ""
        return Resolution(
            endpoints = allowed,
            blocked = blocked,
            firstAllowed = firstAllowed,
            usedFallback = usedFallback,
            line = line,
            droppedNote = droppedNote,
            globalFallback = models.global
        )
    }

    /** One result for an unattended run: a stop or blocked line is kept in the job/trigger result, not lost. */
    fun unattendedResult(resolution: Resolution, answer: String): String {
        if (resolution.stopped.isNotBlank()) return resolution.stopped
        val clean = answer.trim()
        if (resolution.usedFallback && resolution.line.isNotBlank()) {
            return if (clean.isEmpty()) resolution.line else resolution.line + "\n\n" + clean
        }
        return clean
    }
}
