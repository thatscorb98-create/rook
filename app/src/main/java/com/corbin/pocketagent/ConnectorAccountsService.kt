package com.corbin.pocketagent

import android.content.Context
import org.json.JSONObject

/** Piece 79: phone account list service. Keeps old single-account fields untouched. */
object ConnectorAccountsService {
    private fun db(context: Context): MemoryDb = MemoryDb(context.applicationContext)

    private fun raw(context: Context): Map<String, ConnectorAccountList> =
        ConnectorAccounts.parse(db(context).connectorAccountsRaw())

    private fun save(context: Context, state: Map<String, ConnectorAccountList>) {
        db(context).saveConnectorAccountsRaw(ConnectorAccounts.encode(state))
        try { SyncHooks.saved() } catch (e: Exception) { }
    }

    /** Existing single Google/GitHub accounts become one-item default lists. Old storage stays as it is. */
    fun migrateLegacy(context: Context): Map<String, ConnectorAccountList> {
        val cur = raw(context)
        if (cur.values.any { it.accounts.isNotEmpty() || it.updatedAt > 0L }) return cur
        val legacy = LinkedHashMap<String, JSONObject>()
        for (email in GoogleAuth.accountEmails(context)) {
            val st = GoogleAuth.statusFor(context, email)
            if (!st.connected) continue
            val local = email.substringBefore('@').ifBlank { email }
            if (st.hasGmail) legacy["gmail"] = JSONObject().put("label", local).put("address", email).put("isDefault", true).put("signedIn", true)
            if (st.hasDrive) legacy["drive"] = JSONObject().put("label", local).put("address", email).put("isDefault", true).put("signedIn", true)
        }
        val login = GitHubSession.store?.login().orEmpty().ifBlank {
            try { context.applicationContext.getSharedPreferences("rook_github", Context.MODE_PRIVATE).getString("login", "").orEmpty() } catch (e: Exception) { "" }
        }
        val ghToken = GitHubSession.store?.token().orEmpty().ifBlank {
            try { context.applicationContext.getSharedPreferences("rook_github", Context.MODE_PRIVATE).getString("token", "").orEmpty() } catch (e: Exception) { "" }
        }
        if (login.isNotBlank() && ghToken.isNotBlank()) {
            legacy["github"] = JSONObject().put("label", login).put("address", "@$login").put("isDefault", true).put("signedIn", true)
        }
        if (legacy.isEmpty()) return cur
        val migrated = ConnectorAccounts.migrateLegacy(legacy)
        // Give migrated accounts stable ids based on their real account address/handle.
        val fixed = LinkedHashMap<String, ConnectorAccountList>()
        for (k in ConnectorAccounts.KEYS) {
            val list = migrated[k] ?: ConnectorAccounts.emptyConnector()
            fixed[k] = if (list.accounts.isEmpty()) list else list.copy(
                accounts = list.accounts.mapIndexed { i, a ->
                    val addr = a.address.lowercase()
                    val id = when (k) {
                        "gmail" -> "gmail:$addr"
                        "drive" -> "drive:$addr"
                        "github" -> "github:${addr.removePrefix("@")}"
                        else -> a.id
                    }
                    a.copy(id = id, isDefault = if (list.accounts.indexOfFirst { it.isDefault } == i) true else false)
                },
                updatedAt = System.currentTimeMillis()
            )
        }
        save(context, fixed)
        return fixed
    }

    /** Account state with signed-in flags from this device's real tokens. */
    fun state(context: Context): Map<String, ConnectorAccountList> {
        val base = migrateLegacy(context).toMutableMap()
        val googleEmails = GoogleAuth.accountEmails(context)
        for (connector in listOf("gmail", "drive")) {
            val list = base[connector] ?: ConnectorAccounts.emptyConnector()
            if (list.accounts.isEmpty()) continue
            base[connector] = list.copy(accounts = list.accounts.map { a ->
                val st = GoogleAuth.statusFor(context, a.address)
                a.copy(signedIn = a.address in googleEmails && st.connected && (if (connector == "gmail") st.hasGmail else st.hasDrive))
            })
        }
        val gh = GitHubAccountVault.signedInHandles(context)
        val ghList = base["github"] ?: ConnectorAccounts.emptyConnector()
        if (ghList.accounts.isNotEmpty()) {
            base["github"] = ghList.copy(accounts = ghList.accounts.map { a ->
                a.copy(signedIn = a.address.removePrefix("@").lowercase() in gh)
            })
        }
        return base
    }

    fun displayState(context: Context): Map<String, ConnectorAccountList> {
        val st = state(context)
        try { db(context).saveConnectorAccountsRaw(ConnectorAccounts.encode(st)) } catch (e: Exception) { }
        return st
    }

    fun add(context: Context, connector: String, label: String, address: String, signedIn: Boolean = true, makeDefault: Boolean = false): Boolean {
        if (connector !in ConnectorAccounts.KEYS) return false
        val cur = state(context)
        if (!ConnectorAccounts.isEnabled(cur, connector)) {
            // First account for an Albitterated-off connector was already blocked by caller.
        }
        val (ok, next) = ConnectorAccounts.addAccount(cur, connector, label, address, signedIn = signedIn, makeDefault = makeDefault)
        if (!ok) return false
        // Stable ids for real accounts so tokens and sync find them.
        val fixed = next.toMutableMap()
        val list = fixed[connector] ?: ConnectorAccounts.emptyConnector()
        val lower = address.trim().lowercase()
        val wantedId = when (connector) {
            "gmail" -> "gmail:$lower"
            "drive" -> "drive:$lower"
            "github" -> "github:${lower.removePrefix("@")}"
            "slack" -> "slack:$lower"
            "teams" -> "teams:$lower"
            "x" -> "x:${lower.removePrefix("@")}"
            else -> ""
        }
        if (wantedId.isNotEmpty()) {
            val target = list.accounts.lastOrNull { it.address.equals(address.trim(), true) || it.label.equals(label.trim(), true) }
            if (target != null && target.id != wantedId && list.accounts.none { it.id == wantedId }) {
                fixed[connector] = list.copy(accounts = list.accounts.map { if (it.id == target.id) it.copy(id = wantedId) else it })
            }
        }
        save(context, fixed)
        return true
    }

    fun remove(context: Context, connector: String, accountId: String): Boolean {
        val cur = state(context)
        val account = ConnectorAccounts.accountsFor(cur, connector).firstOrNull { it.id == accountId } ?: return false
        val (ok, next, gone) = ConnectorAccounts.removeAccount(cur, connector, accountId)
        if (!ok) return false
        save(context, next)
        if (connector == "gmail" || connector == "drive") {
            val email = (gone ?: account).address
            val stillUsed = ConnectorAccounts.KEYS.filter { it == "gmail" || it == "drive" || it == "calendar" }
                .any { k -> k == "calendar" || ConnectorAccounts.accountsFor(next, k).any { it.address.equals(email, true) } }
            if (stillUsed && !ConnectorAccounts.accountsFor(next, "gmail").any { it.address.equals(email, true) } && !ConnectorAccounts.accountsFor(next, "drive").any { it.address.equals(email, true) }) {
                // No connector uses this Google account on this phone any more.
                GoogleAuth.disconnectAccount(context, email)
            }
        }
        if (connector == "github") {
            val handle = (gone ?: account).address.removePrefix("@")
            GitHubAccountVault.remove(context, handle)
            val remaining = ConnectorAccounts.accountsFor(next, "github")
            if (remaining.isEmpty()) {
                GitHubSession.store?.clear()
            } else if (GitHubSession.store?.login().orEmpty().equals(handle, true)) {
                // The legacy token was this removed account; move the store to the surviving default.
                val survivor = remaining.firstOrNull { it.isDefault } ?: remaining.first()
                val token = GitHubAccountVault.token(context, survivor.address.removePrefix("@")).orEmpty()
                if (token.isNotBlank()) {
                    GitHubSession.store?.saveToken(token)
                    GitHubSession.store?.saveLogin(survivor.address.removePrefix("@"))
                } else {
                    GitHubSession.store?.clear()
                }
            }
        }
        return true
    }

    fun makeDefault(context: Context, connector: String, accountId: String): Boolean {
        val (ok, next) = ConnectorAccounts.makeDefault(state(context), connector, accountId)
        if (ok) save(context, next)
        return ok
    }

    fun clearAll(context: Context) {
        val cur = state(context)
        for (connector in ConnectorAccounts.KEYS) for (a in ConnectorAccounts.accountsFor(cur, connector)) {
            if (connector == "gmail" || connector == "drive") GoogleAuth.disconnectAccount(context, a.address)
            if (connector == "github") GitHubAccountVault.remove(context, a.address.removePrefix("@"))
        }
        GitHubSession.store?.clear()
        save(context, ConnectorAccounts.emptyState())
    }

    /** Sync helper: db JSON ready for export/apply without reading tokens or Android prefs. */
    fun dbState(db: MemoryDb): Map<String, ConnectorAccountList> = ConnectorAccounts.parse(db.connectorAccountsRaw())
    fun dbSave(db: MemoryDb, state: Map<String, ConnectorAccountList>) { db.saveConnectorAccountsRaw(ConnectorAccounts.encode(state)) }
}
