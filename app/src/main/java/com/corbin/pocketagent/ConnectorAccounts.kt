package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** Piece 79: per-connector account lists shared by phone and desktop semantics. Pure logic only. */
data class ConnectorAccount(
    val id: String,
    val label: String,
    val address: String,
    val addedAt: Long,
    val isDefault: Boolean,
    val signedIn: Boolean
)

data class ConnectorAccountList(
    val accounts: List<ConnectorAccount> = emptyList(),
    val updatedAt: Long = 0L
)

data class AccountPick(
    val status: String,
    val account: ConnectorAccount? = null,
    val question: String = "",
    val accounts: List<ConnectorAccount> = emptyList(),
    val reason: String = "",
    val line: String = ""
)

object ConnectorAccounts {
    const val MAX_ACCOUNTS = 8
    const val ABL_OFF = "Connections: off"
    const val ABL_PICKER = "Abliterated mode: connector accounts are off and nothing is remembered."
    const val RECORD_KIND = "connector_accounts"
    const val RECORD_PREFIX = "settings-accounts-"

    val KEYS = listOf("gmail", "drive", "github", "slack", "teams", "x")
    private val LABELS = mapOf(
        "gmail" to "Gmail", "drive" to "Google Drive", "github" to "GitHub",
        "slack" to "Slack", "teams" to "Microsoft Teams", "x" to "X"
    )
    private val NOUNS = mapOf(
        "gmail" to "email", "drive" to "Google Drive account", "github" to "GitHub account",
        "slack" to "Slack workspace", "teams" to "Teams account", "x" to "X account"
    )

    fun connectorLabel(connector: String): String = LABELS[connector] ?: clean(connector)
    fun connectorNoun(connector: String): String = NOUNS[connector] ?: (connectorLabel(connector) + " account")
    fun isKnown(connector: String): Boolean = connector in KEYS

    fun clean(v: Any?, max: Int = 160): String =
        (v?.toString() ?: "").replace(Regex("\\s+"), " ").trim().let { if (it.length <= max) it else it.take(max).trimEnd() }

    fun display(a: ConnectorAccount?): String {
        val label = clean(a?.label, 80)
        val addr = clean(a?.address, 160)
        return when {
            label.isNotEmpty() && addr.isNotEmpty() -> "$label ($addr)"
            label.isNotEmpty() -> label
            addr.isNotEmpty() -> addr
            else -> "account"
        }
    }

    private fun slug(v: String): String =
        clean(v, 80).lowercase(Locale.US).replace(Regex("[^a-z0-9]+"), "-").trim('-').ifEmpty { "account" }

    fun emptyConnector(): ConnectorAccountList = ConnectorAccountList()
    fun emptyState(): Map<String, ConnectorAccountList> = KEYS.associateWith { emptyConnector() }

    private fun normalizeAccount(raw: JSONObject?, connector: String): ConnectorAccount? {
        if (raw == null) return null
        val address = clean(raw.optString("address", "").ifBlank { raw.optString("handle", "").ifBlank { raw.optString("email", "").ifBlank { raw.optString("login", "") } } }, 160)
        val label = clean(raw.optString("label", "").ifBlank { raw.optString("name", "").ifBlank { address } }, 80)
        if (label.isEmpty() && address.isEmpty()) return null
        val id = clean(raw.optString("id", ""), 120).ifBlank { "$connector:${slug(address.ifEmpty { label })}" }
        return ConnectorAccount(
            id = id,
            label = label.ifEmpty { address },
            address = address.ifEmpty { label },
            addedAt = raw.optLong("addedAt", 0L).coerceAtLeast(0L),
            isDefault = raw.optBoolean("isDefault", false) || raw.optBoolean("default", false),
            signedIn = raw.optBoolean("signedIn", false)
        )
    }

    fun normalizeConnector(raw: Any?, connector: String): ConnectorAccountList {
        val arr: JSONArray
        var updatedAt = 0L
        when (raw) {
            is JSONArray -> arr = raw
            is JSONObject -> {
                arr = raw.optJSONArray("accounts") ?: JSONArray()
                updatedAt = raw.optLong("updatedAt", 0L).coerceAtLeast(0L)
            }
            is List<*> -> {
                arr = JSONArray()
                for (x in raw) if (x is JSONObject) arr.put(x)
            }
            is ConnectorAccountList -> {
                arr = JSONArray()
                for (a in raw.accounts) arr.put(accountJson(a, includeSignedIn = true))
                updatedAt = raw.updatedAt.coerceAtLeast(0L)
            }
            else -> arr = JSONArray()
        }
        val seen = HashSet<String>()
        val out = ArrayList<ConnectorAccount>()
        for (i in 0 until arr.length()) {
            val n = normalizeAccount(arr.optJSONObject(i), connector) ?: continue
            if (!seen.add(n.id)) continue
            out.add(n)
            if (out.size >= MAX_ACCOUNTS) break
        }
        var def = out.indexOfFirst { it.isDefault }
        if (def < 0 && out.isNotEmpty()) def = 0
        val fixed = out.mapIndexed { i, a -> a.copy(isDefault = i == def) }
        return ConnectorAccountList(fixed, updatedAt)
    }

    fun normalizeState(raw: JSONObject?): Map<String, ConnectorAccountList> {
        val out = LinkedHashMap<String, ConnectorAccountList>()
        for (k in KEYS) out[k] = normalizeConnector(raw?.opt(k), k)
        return out
    }

    fun parse(json: String?): Map<String, ConnectorAccountList> {
        if (json.isNullOrBlank()) return emptyState()
        return try { normalizeState(JSONObject(json)) } catch (e: Exception) { emptyState() }
    }

    fun encode(state: Map<String, ConnectorAccountList>): String {
        val o = JSONObject()
        for (k in KEYS) {
            val list = state[k] ?: emptyConnector()
            val arr = JSONArray()
            for (a in list.accounts) arr.put(accountJson(a, includeSignedIn = true))
            o.put(k, JSONObject().put("accounts", arr).put("updatedAt", list.updatedAt))
        }
        return o.toString()
    }

    fun accountJson(a: ConnectorAccount, includeSignedIn: Boolean = true): JSONObject = JSONObject().apply {
        put("id", a.id); put("label", a.label); put("address", a.address); put("addedAt", a.addedAt)
        put("isDefault", a.isDefault)
        put("signedIn", if (includeSignedIn) a.signedIn else false)
    }

    /** One old single account becomes a one-item list with that account as default. Old fields stay at the caller. */
    fun migrateLegacy(legacy: Map<String, JSONObject>): Map<String, ConnectorAccountList> {
        val out = emptyState().toMutableMap()
        for (k in KEYS) {
            val item = legacy[k] ?: continue
            if (item.has("accounts")) out[k] = normalizeConnector(item, k)
            else {
                val one = JSONObject(item.toString())
                one.put("isDefault", true)
                if (!one.has("addedAt")) one.put("addedAt", 0L)
                out[k] = normalizeConnector(JSONObject().put("accounts", JSONArray().put(one)).put("updatedAt", item.optLong("updatedAt", 0L)), k)
            }
        }
        return out
    }

    fun accountsFor(state: Map<String, ConnectorAccountList>, connector: String): List<ConnectorAccount> =
        normalizeConnector(state[connector], connector).accounts

    fun defaultAccount(state: Map<String, ConnectorAccountList>, connector: String): ConnectorAccount? {
        val list = accountsFor(state, connector)
        return list.firstOrNull { it.isDefault } ?: list.firstOrNull()
    }

    fun isEnabled(state: Map<String, ConnectorAccountList>, connector: String): Boolean =
        accountsFor(state, connector).isNotEmpty()

    private fun nextId(connector: String, list: List<ConnectorAccount>, label: String, address: String): String {
        val base = "$connector:${slug(address.ifEmpty { label })}"
        val ids = list.map { it.id }.toSet()
        if (base !in ids) return base
        var n = 2
        while ("$base-$n" in ids) n++
        return "$base-$n"
    }

    fun addAccount(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        labelIn: String,
        addressIn: String,
        signedIn: Boolean = true,
        idIn: String = "",
        now: Long = System.currentTimeMillis(),
        makeDefault: Boolean = false
    ): Pair<Boolean, Map<String, ConnectorAccountList>> {
        if (!isKnown(connector)) return false to state
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val list = cur[connector]!!.accounts
        val label = clean(labelIn, 80)
        val address = clean(addressIn, 160)
        if (label.isEmpty() && address.isEmpty()) return false to state
        val sameKey = (address.ifEmpty { label }).lowercase(Locale.US)
        val existing = list.firstOrNull {
            (it.address.isNotEmpty() && it.address.lowercase(Locale.US) == sameKey) ||
                (address.isEmpty() && it.label.lowercase(Locale.US) == sameKey)
        }
        val stamp = maxOf(cur[connector]!!.updatedAt + 1, now)
        if (existing != null) {
            val next = list.map {
                if (it.id == existing.id) it.copy(
                    label = label.ifEmpty { it.label }, address = address.ifEmpty { it.address },
                    signedIn = signedIn, isDefault = it.isDefault || makeDefault && list.none { x -> x.isDefault && x.id != it.id }
                ) else if (makeDefault) it.copy(isDefault = false) else it
            }
            cur[connector] = ConnectorAccountList(next, stamp)
            return true to cur
        }
        if (list.size >= MAX_ACCOUNTS) return false to state
        val wantDefault = list.isEmpty() || makeDefault
        val acct = ConnectorAccount(
            id = clean(idIn, 120).ifBlank { nextId(connector, list, label, address) },
            label = label.ifEmpty { address },
            address = address.ifEmpty { label },
            addedAt = now.coerceAtLeast(0L),
            isDefault = wantDefault,
            signedIn = signedIn
        )
        var next = list.map { if (wantDefault) it.copy(isDefault = false) else it } + acct
        if (next.none { it.isDefault } && next.isNotEmpty()) next = next.mapIndexed { i, a -> a.copy(isDefault = i == 0) }
        cur[connector] = ConnectorAccountList(next, stamp)
        return true to cur
    }

    fun removeAccount(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        accountId: String,
        now: Long = System.currentTimeMillis()
    ): Triple<Boolean, Map<String, ConnectorAccountList>, ConnectorAccount?> {
        if (!isKnown(connector)) return Triple(false, state, null)
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val list = cur[connector]!!.accounts
        val gone = list.firstOrNull { it.id == accountId } ?: return Triple(false, state, null)
        var next = list.filter { it.id != accountId }
        if (gone.isDefault && next.isNotEmpty()) next = next.mapIndexed { i, a -> a.copy(isDefault = i == 0) }
        val stamp = maxOf(cur[connector]!!.updatedAt + 1, now)
        cur[connector] = ConnectorAccountList(next, stamp)
        return Triple(true, cur, gone)
    }

    fun makeDefault(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        accountId: String,
        now: Long = System.currentTimeMillis()
    ): Pair<Boolean, Map<String, ConnectorAccountList>> {
        if (!isKnown(connector)) return false to state
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val list = cur[connector]!!.accounts
        if (list.none { it.id == accountId }) return false to state
        val stamp = maxOf(cur[connector]!!.updatedAt + 1, now)
        cur[connector] = ConnectorAccountList(list.map { it.copy(isDefault = it.id == accountId) }, stamp)
        return true to cur
    }

    fun setSignedIn(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        accountId: String,
        signedIn: Boolean,
        now: Long = System.currentTimeMillis()
    ): Pair<Boolean, Map<String, ConnectorAccountList>> {
        if (!isKnown(connector)) return false to state
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val list = cur[connector]!!.accounts
        if (list.none { it.id == accountId }) return false to state
        val stamp = maxOf(cur[connector]!!.updatedAt + 1, now)
        cur[connector] = ConnectorAccountList(list.map { if (it.id == accountId) it.copy(signedIn = signedIn) else it }, stamp)
        return true to cur
    }

    fun overlaySignedIn(state: Map<String, ConnectorAccountList>, connector: String, signedInIds: Set<String>): Map<String, ConnectorAccountList> {
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val list = cur[connector] ?: emptyConnector()
        cur[connector] = list.copy(accounts = list.accounts.map { it.copy(signedIn = it.id in signedInIds) })
        return cur
    }

    // Keep encodeMap lossless for already normalized maps (used to copy state safely).
    private fun encodeMap(state: Map<String, ConnectorAccountList>): JSONObject = JSONObject(encode(state))

    fun questionLine(connector: String, accounts: List<ConnectorAccount>): String =
        "Which ${connectorNoun(connector)}: ${accounts.joinToString(" or ") { display(it) }}?"

    fun phraseCandidate(text: String): String {
        val s = clean(text, 600)
        if (s.isEmpty()) return ""
        val patterns = listOf(
            Regex("\\b(?:use|using|from|on|with|as)\\s+(.+?)(?:[,.!?;]|$)", RegexOption.IGNORE_CASE),
            Regex("\\bthe\\s+(.+?)\\s+one\\b", RegexOption.IGNORE_CASE),
            Regex("\\bmy\\s+(.+?)(?:[,.!?;]|$)", RegexOption.IGNORE_CASE)
        )
        for (re in patterns) {
            val m = re.find(s)
            val cand = clean(m?.groupValues?.getOrNull(1), 160)
            if (cand.isNotEmpty()) return cand
        }
        return ""
    }

    fun aliasesFor(account: ConnectorAccount): List<String> {
        val out = LinkedHashSet<String>()
        fun add(v: String) {
            val c = clean(v, 160).lowercase(Locale.US)
            if (c.length >= 2) out.add(c)
        }
        val label = clean(account.label, 80).lowercase(Locale.US)
        val address = clean(account.address, 160).lowercase(Locale.US)
        add(label); add(address)
        if (address.contains("@")) add(address.substringBefore("@"))
        if (address.startsWith("@")) add(address.substring(1))
        if (label.isNotEmpty()) {
            for (w in label.split(Regex("[^a-zA-Z0-9._-]+"))) if (w.length >= 3) add(w)
        }
        return out.toList()
    }

    private fun aliasHit(alias: String, low: String): Boolean {
        if (alias == low) return true
        val escaped = Regex.escape(alias)
        return Regex("(^|[^a-z0-9])$escaped($|[^a-z0-9])", RegexOption.IGNORE_CASE).containsMatchIn(low)
    }

    /** Returns whether an up-front phrase was found and which accounts fit it. Never picks between two fits. */
    fun matchExplicit(text: String, accounts: List<ConnectorAccount>): Pair<Boolean, List<ConnectorAccount>> {
        val phrase = phraseCandidate(text)
        if (phrase.isEmpty()) return false to emptyList()
        val low = phrase.lowercase(Locale.US)
        val matched = accounts.filter { a -> aliasesFor(a).any { aliasHit(it, low) } }
        return true to matched
    }

    fun matchAnswer(text: String, accounts: List<ConnectorAccount>): List<ConnectorAccount> {
        val low = clean(text, 600).lowercase(Locale.US)
        if (low.isEmpty()) return emptyList()
        return accounts.filter { a -> aliasesFor(a).any { aliasHit(it, low) } }
    }

    private val remembered = java.util.concurrent.ConcurrentHashMap<String, String>()

    private fun memKey(chatKey: String, connector: String): String = "${chatKey.ifBlank { "chat" }}|$connector"
    fun rememberChoice(chatKey: String, connector: String, accountId: String) { remembered[memKey(chatKey, connector)] = accountId }
    fun choiceFor(chatKey: String, connector: String): String = remembered[memKey(chatKey, connector)] ?: ""
    fun clearChat(chatKey: String) {
        val prefix = "${chatKey.ifBlank { "chat" }}|"
        remembered.keys.filter { it.startsWith(prefix) }.forEach { remembered.remove(it) }
    }
    fun clearAllChoices() { remembered.clear() }

    fun pickAccount(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        userText: String,
        chatKey: String,
        incognito: Boolean = false
    ): AccountPick {
        if (incognito) return AccountPick("off", line = ABL_PICKER)
        val list = accountsFor(state, connector)
        if (list.isEmpty()) return AccountPick("none", line = "${connectorLabel(connector)} is not connected.")
        if (list.size == 1) return AccountPick("picked", account = list[0], reason = "only")
        val (phraseFound, matched) = matchExplicit(userText, list)
        if (phraseFound) {
            if (matched.size == 1) {
                rememberChoice(chatKey, connector, matched[0].id)
                return AccountPick("picked", account = matched[0], reason = "explicit")
            }
            return AccountPick("ask", question = questionLine(connector, list), accounts = list, reason = if (matched.size > 1) "ambiguous" else "unknown")
        }
        val rid = choiceFor(chatKey, connector)
        val mem = if (rid.isNotEmpty()) list.firstOrNull { it.id == rid } else null
        if (mem != null) return AccountPick("picked", account = mem, reason = "remembered")
        return AccountPick("ask", question = questionLine(connector, list), accounts = list, reason = "multiple")
    }

    fun answerAccount(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        answerText: String,
        chatKey: String,
        incognito: Boolean = false
    ): AccountPick {
        if (incognito) return AccountPick("off", line = ABL_PICKER)
        val list = accountsFor(state, connector)
        if (list.isEmpty()) return AccountPick("none", line = "${connectorLabel(connector)} is not connected.")
        if (list.size == 1) return AccountPick("picked", account = list[0], reason = "only")
        val (phraseFound, explicit) = matchExplicit(answerText, list)
        var hits = explicit
        if (!phraseFound || hits.size != 1) {
            val direct = matchAnswer(answerText, list)
            if (direct.size == 1) hits = direct
        }
        if (hits.size == 1) {
            rememberChoice(chatKey, connector, hits[0].id)
            return AccountPick("picked", account = hits[0], reason = "answer")
        }
        return AccountPick("ask", question = questionLine(connector, list), accounts = list, reason = if (hits.size > 1) "ambiguous" else "unknown")
    }

    fun sourceLine(connector: String, account: ConnectorAccount?): String =
        if (account == null) "" else "Source: ${connectorLabel(connector)} account ${display(account)}."

    fun syncRecord(state: Map<String, ConnectorAccountList>, connector: String, now: Long = 0L): JSONObject {
        val s = normalizeConnector(state[connector], connector)
        val stamp = maxOf(1L, s.updatedAt, now)
        val arr = JSONArray()
        for (a in s.accounts) arr.put(accountJson(a, includeSignedIn = false))
        return JSONObject().apply {
            put("recordKind", RECORD_KIND); put("connector", connector); put("updatedAt", stamp); put("accounts", arr)
        }
    }

    /** Newest change wins. A removed account stays removed because the older remote list loses. */
    fun mergeRemote(
        state: Map<String, ConnectorAccountList>,
        connector: String,
        remote: JSONObject?,
        localSignedIn: Set<String>? = null
    ): Pair<Boolean, Map<String, ConnectorAccountList>> {
        val cur = normalizeState(encodeMap(state)).toMutableMap()
        val local = cur[connector] ?: emptyConnector()
        if (remote == null || remote.optString("connector", "") != connector || remote.optJSONArray("accounts") == null) return false to cur
        val stamp = remote.optLong("updatedAt", 0L).coerceAtLeast(0L)
        if (stamp <= local.updatedAt) return false to cur
        val incoming = normalizeConnector(JSONObject().put("accounts", remote.optJSONArray("accounts")).put("updatedAt", stamp), connector)
        cur[connector] = ConnectorAccountList(
            incoming.accounts.map { a -> a.copy(signedIn = localSignedIn?.contains(a.id) ?: a.signedIn) },
            stamp
        )
        return true to cur
    }
}
