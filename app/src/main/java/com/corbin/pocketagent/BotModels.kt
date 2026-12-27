package com.corbin.pocketagent

import java.util.Locale

/**
 * Piece 45: per-bot model override rules. No Android types.
 * A blank choice means the shared chain. A choice is the endpoint provider key:
 * "gemini", "nvidia", "kitani" or "custom:<id>". If the saved model is not in the
 * shared list (disabled or deleted provider), the bot cleanly uses the shared chain.
 */
object BotModelRules {
    const val SHARED_LABEL = "Use the shared chain"
    const val HELP = "This bot uses its own model for every reply and tool call. If it fails every retry, it falls back to the shared chain and says so."
    const val MISSING_LINE = "Saved model is not available on this device. Using the shared chain."
    const val ABLITERATED_LINE = "Models: off"

    data class Usage(
        val shared: List<String> = emptyList(),
        val missing: List<String> = emptyList(),
        val byKey: Map<String, List<String>> = emptyMap()
    )

    fun key(ep: Endpoint): String = ep.provider.trim().lowercase(Locale.US)

    fun optionLabel(ep: Endpoint): String = "${ep.displayName} — ${ep.model}"

    fun keyOfChoice(choice: String): String = choice.trim().lowercase(Locale.US)

    /** True when the choice matches an endpoint in [shared]. */
    fun available(shared: List<Endpoint>, choice: String): Boolean {
        val want = keyOfChoice(choice)
        return want.isNotEmpty() && shared.any { key(it) == want }
    }

    /**
     * Builds the endpoints for one bot: its own model first, marked botOverride, then the
     * shared chain without a duplicate. Blank, missing, disabled or Abliterated returns
     * the shared chain unchanged.
     */
    fun resolve(shared: List<Endpoint>, choice: String, abliterated: Boolean = false): List<Endpoint> {
        if (abliterated) return shared
        val want = keyOfChoice(choice)
        if (want.isEmpty()) return shared
        val hit = shared.firstOrNull { key(it) == want } ?: return shared
        val first = hit.copy(botOverride = true)
        return listOf(first) + shared.filter { key(it) != want }
    }

    fun hasOverride(endpoints: List<Endpoint>): Boolean = endpoints.any { it.botOverride }

    /** Plain label for a bot's model choice, used in Models and bot lists. */
    fun label(choice: String, endpoints: List<Endpoint>, abliterated: Boolean = false): String {
        if (abliterated) return ABLITERATED_LINE
        val want = keyOfChoice(choice)
        if (want.isEmpty()) return "Shared chain"
        val ep = endpoints.firstOrNull { key(it) == want } ?: return "Shared chain"
        return "${ep.displayName} (${ep.model})"
    }

    fun botsUsing(bots: List<Bot>, ep: Endpoint): List<String> {
        val want = key(ep)
        return bots.filter { !it.archived && keyOfChoice(it.model) == want }.map { it.name }
    }

    fun sharedBots(bots: List<Bot>, endpoints: List<Endpoint>): List<String> =
        bots.filter { !it.archived }.filter { b ->
            val want = keyOfChoice(b.model)
            want.isEmpty() || endpoints.none { key(it) == want }
        }.map { it.name }

    fun usage(bots: List<Bot>, endpoints: List<Endpoint>, abliterated: Boolean = false): Usage {
        if (abliterated) return Usage()
        val active = bots.filter { !it.archived }
        val shared = active.filter { b ->
            val want = keyOfChoice(b.model)
            want.isEmpty() || endpoints.none { key(it) == want }
        }.map { it.name }
        val missing = active.filter { b ->
            val want = keyOfChoice(b.model)
            want.isNotEmpty() && endpoints.none { key(it) == want }
        }.map { it.name }
        val byKey = endpoints.associate { ep ->
            key(ep) to active.filter { keyOfChoice(it.model) == key(ep) }.map { it.name }
        }
        return Usage(shared = shared, missing = missing, byKey = byKey)
    }

    /** Plain lines for the Models area: which bots use which model. */
    fun usageLines(bots: List<Bot>, endpoints: List<Endpoint>, abliterated: Boolean = false): List<String> {
        if (abliterated) return listOf(ABLITERATED_LINE)
        val u = usage(bots, endpoints, false)
        val out = mutableListOf<String>()
        out.add("Shared chain: " + (u.shared.joinToString(", ").ifBlank { "No bots" }))
        for (ep in endpoints) {
            val names = u.byKey[key(ep)].orEmpty()
            out.add("${optionLabel(ep)}: ${names.joinToString(", ").ifBlank { "No bots" }}")
        }
        if (u.missing.isNotEmpty()) {
            out.add("Saved model not available (using shared chain): ${u.missing.joinToString(", ")}")
        }
        return out
    }

    /** Purpose shown in Last calls. Only a bot with an active override names the bot. */
    fun purpose(base: String, botName: String, choice: String): String {
        if (choice.trim().isEmpty()) return base
        val name = botName.trim().ifBlank { "Bot" }
        return "$base · $name"
    }

    /** Same fallback wording on phone and desktop. */
    fun fallbackLine(from: String, message: String?, to: String): String {
        val why = FallbackRules.plainReason(message)
        return "This bot's model $from did not answer ($why). Falling back to the shared chain: $to."
    }
}
