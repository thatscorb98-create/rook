package com.corbin.pocketagent

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.Base64
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Piece 70: Slack, Microsoft Teams and X connections. Same rules and wording as desktop. */
object ConnectionRules {
    const val ABL_OFF = "Connections: off"
    const val ABL_SLACK = "Slack: off"
    const val ABL_TEAMS = "Teams: off"
    const val ABL_X = "X: off"
    const val ABL_BODY = "Abliterated mode: Slack, Teams and X are off. No token is read or saved and nothing is sent."

    const val SLACK_MISSING = "Slack is not connected. Open Settings > Connections and paste your Slack bot token."
    const val SLACK_TOKEN_MISSING = "Paste the Slack bot token first."
    const val SLACK_BAD_TOKEN = "Slack did not accept the bot token. Check the Slack bot token."
    const val SLACK_SCOPE = "Slack did not allow that action. Check that the Slack bot token has the scopes Rook needs and that the bot is in the channel."
    const val SLACK_CHANNEL_MISSING = "Slack could not find that channel. Check the channel name or pick one from the channel list."
    const val SLACK_PERSON_MISSING = "Slack could not find that person by name. Check the name or use a channel."
    const val SLACK_NET = "Could not reach Slack. Check the internet connection."
    const val SLACK_RATE = "Slack is limiting requests right now. Try again in a minute."
    const val SLACK_OK = "Slack bot token saved. The token stays encrypted and is never shown again."

    const val TEAMS_CLIENT_MISSING = "Teams needs your Microsoft app client ID first. Open Settings > Connections, paste the Application (client) ID and tap Connect Teams."
    const val TEAMS_MISSING = "Teams is not connected. Open Settings > Connections and tap Connect Teams."
    const val TEAMS_BAD_TOKEN = "Microsoft sign-in for Teams is not valid any more. Open Settings > Connections and tap Connect Teams."
    const val TEAMS_SCOPE = "Microsoft did not allow that Teams action. Check that your app has the Teams permissions and reconnect."
    const val TEAMS_NOT_FOUND = "Teams could not find that team, channel or chat."
    const val TEAMS_NET = "Could not reach Microsoft Teams. Check the internet connection."
    const val TEAMS_RATE = "Microsoft is limiting Teams requests right now. Try again later."
    const val TEAMS_WAIT = "Waiting for you to finish Microsoft sign-in. Rook will finish the connection after you approve it."

    const val X_MISSING = "X is not connected. Open Settings > Connections and paste your X API key, API secret, access token and access token secret."
    const val X_BAD_KEY = "X did not accept the keys. Check the X API key, API secret, access token and access token secret."
    const val X_WRITE = "X did not allow posting. Check that your X app has Read and Write permission, and make your access token after setting it."
    const val X_SCOPE = "X did not allow that action. Check that your X app has the permissions Rook needs and reconnect."
    const val X_NET = "Could not reach X. Check the internet connection."
    const val X_RATE = "X is limiting requests right now. Try again in a minute."
    const val X_TOO_LONG = "That post is over 280 characters. Shorten it before posting."
    const val X_OK = "X connected. The keys stay encrypted and are never shown again."
    const val X_CHAR_LIMIT = 280

    val SLACK_SCOPES = listOf("channels:read", "channels:history", "groups:read", "groups:history", "chat:write", "users:read", "im:write", "search:read")
    val TEAMS_SCOPES = listOf("offline_access", "User.Read", "Team.ReadBasic.All", "Channel.ReadBasic.All", "ChannelMessage.Read.All", "ChannelMessage.Send", "Chat.Read", "ChatMessage.Send")
    val TOOL_NAMES = listOf(
        "slack_list_channels", "slack_read_channel", "slack_read_thread", "slack_search",
        "slack_unread", "slack_send", "slack_reply", "slack_dm",
        "teams_list_teams", "teams_list_channels", "teams_read_channel", "teams_list_chats", "teams_read_chat", "teams_send",
        "x_home_timeline", "x_search_posts", "x_read_post", "x_post", "x_reply"
    )
    val WRITE_TOOL_NAMES = listOf("slack_send", "slack_reply", "slack_dm", "teams_send", "x_post", "x_reply")

    fun oneLine(v: Any?, max: Int = 240): String {
        val s = (v?.toString() ?: "").replace(Regex("\\s+"), " ").trim()
        return if (s.length <= max) s else s.take(max - 1).trimEnd() + "…"
    }

    fun decodeHtml(s: String): String {
        var out = s
            .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'")
        out = Regex("&#x([0-9a-fA-F]+);").replace(out) { m ->
            try { String(Character.toChars(m.groupValues[1].toInt(16))) } catch (e: Exception) { m.value }
        }
        out = Regex("&#(\\d+);").replace(out) { m ->
            try { String(Character.toChars(m.groupValues[1].toInt())) } catch (e: Exception) { m.value }
        }
        return out
    }

    fun stripTags(html: String): String {
        var s = html
            .replace(Regex("(?is)<(script|style|noscript|template)\\b[^>]*>.*?</\\1>"), " ")
            .replace(Regex("(?i)</(p|div|li|tr|h[1-6])>"), "\n")
            .replace(Regex("(?i)<br\\s*/?>"), "\n")
            .replace(Regex("<[^>]+>"), " ")
        s = decodeHtml(s)
        return s.replace(Regex("[ \\t\\f\\r]+"), " ").replace(Regex("\\s*\\n\\s*"), "\n").trim()
    }

    fun charCount(text: String): Int = text.codePointCount(0, text.length)

    fun maskHint(value: String): String = if (value.length >= 4) "ends in " + value.takeLast(4) else if (value.isNotEmpty()) "saved" else ""

    fun enc(v: String): String = URLEncoder.encode(v, "UTF-8").replace("+", "%20")
}

/** OAuth 1.0a HMAC-SHA1 signing for X, documented user-context method. Pure and unit-testable. */
object XOAuth1 {
    fun percentEncode(v: String): String = URLEncoder.encode(v, "UTF-8")
        .replace("+", "%20").replace("*", "%2A").replace("%7E", "~")

    fun parseQuery(url: String): List<Pair<String, String>> {
        val idx = url.indexOf('?')
        if (idx < 0) return emptyList()
        val q = url.substring(idx + 1).substringBefore('#')
        val out = ArrayList<Pair<String, String>>()
        for (pair in q.split("&")) {
            if (pair.isEmpty()) continue
            val i = pair.indexOf('=')
            val k = if (i >= 0) pair.substring(0, i) else pair
            val v = if (i >= 0) pair.substring(i + 1) else ""
            out.add(URLDecoder.decode(k.replace("+", " "), "UTF-8") to URLDecoder.decode(v.replace("+", " "), "UTF-8"))
        }
        return out
    }

    fun header(
        method: String,
        url: String,
        consumerKey: String,
        consumerSecret: String,
        accessToken: String,
        accessTokenSecret: String,
        nonce: String,
        timestamp: String
    ): String {
        val oauth = linkedMapOf(
            "oauth_consumer_key" to consumerKey,
            "oauth_nonce" to nonce,
            "oauth_signature_method" to "HMAC-SHA1",
            "oauth_timestamp" to timestamp,
            "oauth_token" to accessToken,
            "oauth_version" to "1.0"
        )
        val params = ArrayList<Pair<String, String>>()
        for ((k, v) in oauth) params.add(k to v)
        params.addAll(parseQuery(url))
        val encoded = params.map { percentEncode(it.first) to percentEncode(it.second) }
            .sortedWith(compareBy({ it.first }, { it.second }))
        val paramString = encoded.joinToString("&") { it.first + "=" + it.second }
        val baseUrl = url.substringBefore('?').substringBefore('#')
        val base = method.uppercase() + "&" + percentEncode(baseUrl) + "&" + percentEncode(paramString)
        val key = percentEncode(consumerSecret) + "&" + percentEncode(accessTokenSecret)
        val mac = Mac.getInstance("HmacSHA1")
        mac.init(SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA1"))
        val sig = Base64.getEncoder().encodeToString(mac.doFinal(base.toByteArray(Charsets.UTF_8)))
        val all = LinkedHashMap<String, String>()
        all.putAll(oauth)
        all["oauth_signature"] = sig
        val order = listOf("oauth_consumer_key", "oauth_nonce", "oauth_signature", "oauth_signature_method", "oauth_timestamp", "oauth_token", "oauth_version")
        return "OAuth " + order.joinToString(", ") { percentEncode(it) + "=\"" + percentEncode(all[it].orEmpty()) + "\"" }
    }
}

interface ConnectorHttp {
    suspend fun request(method: String, url: String, headers: Map<String, String>, body: String?, contentType: String? = null): HttpResult
}

/** Real HTTP transport. Base URLs are injectable for the local proof mock server and tests. */
class OkConnectorHttp(private val http: OkHttpClient = OAuthHttp.defaultHttp()) : ConnectorHttp {
    override suspend fun request(method: String, url: String, headers: Map<String, String>, body: String?, contentType: String?): HttpResult =
        withContext(Dispatchers.IO) {
            try {
                val builder = Request.Builder().url(url)
                for ((k, v) in headers) builder.header(k, v)
                if (body != null) {
                    val type = (contentType ?: "application/json; charset=utf-8").toMediaType()
                    builder.method(method, body.toRequestBody(type))
                } else if (method != "GET") {
                    builder.method(method, "".toRequestBody(null))
                } else builder.get()
                http.newCall(builder.build()).execute().use { resp ->
                    HttpResult(resp.code, resp.body?.string().orEmpty())
                }
            } catch (e: IOException) {
                HttpResult(0, "Network error: ${e.message ?: "unknown error"}")
            } catch (e: Exception) {
                HttpResult(0, "Network error: ${e.message ?: "unknown error"}")
            }
        }
}

interface ConnectionsBackend {
    fun get(key: String): String?
    fun put(key: String, value: String)
    fun remove(key: String)
}

class MemoryConnectionsBackend : ConnectionsBackend {
    private val map = LinkedHashMap<String, String>()
    override fun get(key: String): String? = map[key]
    override fun put(key: String, value: String) { map[key] = value }
    override fun remove(key: String) { map.remove(key) }
    fun snapshot(): Map<String, String> = LinkedHashMap(map)
}

/** Production backend: vault_meta rows hold ciphertext only. */
class PrefsConnectionsBackend(private val db: MemoryDb) : ConnectionsBackend {
    override fun get(key: String): String? = db.vaultMeta("conn_$key")
    override fun put(key: String, value: String) { db.setVaultMeta("conn_$key", value) }
    override fun remove(key: String) { db.setVaultMeta("conn_$key", "") }
}

/** Encrypted connection store. Secrets never touch plain storage. */
class ConnectionsStore(
    private val backend: ConnectionsBackend,
    private val cipher: VaultCipher = AndroidVaultCipher()
) {
    private fun decrypt(v: String?): String {
        if (v.isNullOrBlank()) return ""
        return try { cipher.decrypt(v) } catch (e: Exception) { "" }
    }

    private fun encrypt(v: String): String {
        if (v.isEmpty()) return ""
        return try { cipher.encrypt(v) } catch (e: Exception) { throw IllegalStateException("Encrypted storage is not available on this phone, so nothing was saved.") }
    }

    private fun str(key: String): String = (backend.get(key) ?: "").trim()

    fun load(): ConnectionsData = ConnectionsData(
        slackToken = decrypt(backend.get("slack_token_enc")),
        slackWorkspace = str("slack_workspace"),
        teamsClientId = str("teams_client_id"),
        teamsAccessToken = decrypt(backend.get("teams_access_enc")),
        teamsRefreshToken = decrypt(backend.get("teams_refresh_enc")),
        teamsExpiresAt = str("teams_expires_at").toLongOrNull() ?: 0L,
        teamsAccount = str("teams_account"),
        xApiKey = decrypt(backend.get("x_api_key_enc")),
        xApiSecret = decrypt(backend.get("x_api_secret_enc")),
        xAccessToken = decrypt(backend.get("x_access_token_enc")),
        xAccessSecret = decrypt(backend.get("x_access_secret_enc")),
        xHandle = str("x_handle")
    )

    fun save(patch: JSONObject): JSONObject {
        val cur = load()
        var slackToken = cur.slackToken
        var slackWorkspace = cur.slackWorkspace
        var teamsClientId = cur.teamsClientId
        var teamsAccess = cur.teamsAccessToken
        var teamsRefresh = cur.teamsRefreshToken
        var teamsExpires = cur.teamsExpiresAt
        var teamsAccount = cur.teamsAccount
        var xKey = cur.xApiKey
        var xSecret = cur.xApiSecret
        var xAccess = cur.xAccessToken
        var xAccessSecret = cur.xAccessSecret
        var xHandle = cur.xHandle
        if (patch.optBoolean("clearSlack", false)) { slackToken = ""; slackWorkspace = "" }
        if (patch.optBoolean("clearTeams", false)) { teamsClientId = ""; teamsAccess = ""; teamsRefresh = ""; teamsExpires = 0L; teamsAccount = "" }
        if (patch.optBoolean("clearX", false)) { xKey = ""; xSecret = ""; xAccess = ""; xAccessSecret = ""; xHandle = "" }
        if (patch.has("slackWorkspace")) slackWorkspace = patch.optString("slackWorkspace", "").trim()
        if (patch.optString("slackToken", "").trim().isNotEmpty()) slackToken = patch.optString("slackToken").trim()
        if (patch.has("teamsClientId")) teamsClientId = patch.optString("teamsClientId", "").trim()
        if (patch.optString("teamsAccessToken", "").trim().isNotEmpty()) teamsAccess = patch.optString("teamsAccessToken").trim()
        if (patch.optString("teamsRefreshToken", "").trim().isNotEmpty()) teamsRefresh = patch.optString("teamsRefreshToken").trim()
        if (patch.has("teamsExpiresAt")) teamsExpires = patch.optLong("teamsExpiresAt", 0L)
        if (patch.has("teamsAccount")) teamsAccount = patch.optString("teamsAccount", "").trim()
        if (patch.optString("xApiKey", "").trim().isNotEmpty()) xKey = patch.optString("xApiKey").trim()
        if (patch.optString("xApiSecret", "").trim().isNotEmpty()) xSecret = patch.optString("xApiSecret").trim()
        if (patch.optString("xAccessToken", "").trim().isNotEmpty()) xAccess = patch.optString("xAccessToken").trim()
        if (patch.optString("xAccessSecret", "").trim().isNotEmpty()) xAccessSecret = patch.optString("xAccessSecret").trim()
        if (patch.has("xHandle")) xHandle = patch.optString("xHandle", "").trim()
        return try {
            backend.put("slack_token_enc", encrypt(slackToken))
            backend.put("slack_workspace", slackWorkspace)
            backend.put("teams_client_id", teamsClientId)
            backend.put("teams_access_enc", encrypt(teamsAccess))
            backend.put("teams_refresh_enc", encrypt(teamsRefresh))
            backend.put("teams_expires_at", teamsExpires.toString())
            backend.put("teams_account", teamsAccount)
            backend.put("x_api_key_enc", encrypt(xKey))
            backend.put("x_api_secret_enc", encrypt(xSecret))
            backend.put("x_access_token_enc", encrypt(xAccess))
            backend.put("x_access_secret_enc", encrypt(xAccessSecret))
            backend.put("x_handle", xHandle)
            JSONObject().put("ok", true)
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", e.message ?: "Could not save connections. Nothing was changed.")
        }
    }

    fun clear(service: String): JSONObject = save(when (service) {
        "slack" -> JSONObject().put("clearSlack", true)
        "teams" -> JSONObject().put("clearTeams", true)
        "x" -> JSONObject().put("clearX", true)
        else -> JSONObject()
    })
}

data class ConnectionsData(
    val slackToken: String = "",
    val slackWorkspace: String = "",
    val teamsClientId: String = "",
    val teamsAccessToken: String = "",
    val teamsRefreshToken: String = "",
    val teamsExpiresAt: Long = 0L,
    val teamsAccount: String = "",
    val xApiKey: String = "",
    val xApiSecret: String = "",
    val xAccessToken: String = "",
    val xAccessSecret: String = "",
    val xHandle: String = ""
)

data class ConnectorOut(
    val ok: Boolean,
    val line: String,
    val pending: Boolean = false,
    val denied: Boolean = false,
    val sent: Boolean = false,
    val data: JSONObject? = null
)

class ConnectionsService(
    private val store: ConnectionsStore,
    private val http: ConnectorHttp = OkConnectorHttp(),
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val slackBase: String = "https://slack.com/api",
    private val teamsAuthBase: String = "https://login.microsoftonline.com/common/oauth2/v2.0",
    private val graphBase: String = "https://graph.microsoft.com/v1.0",
    private val xBase: String = "https://api.x.com/2"
) {
    private val slack = slackBase.trimEnd('/')
    private val teamsAuth = teamsAuthBase.trimEnd('/')
    private val graphBaseUrl = graphBase.trimEnd('/')
    private val xb = xBase.trimEnd('/')

    private fun isOff(mode: Mode): Boolean = mode == Mode.ABLITERATED

    fun state(mode: Mode): JSONObject {
        val o = JSONObject()
        o.put("ok", true)
        if (isOff(mode)) {
            o.put("off", true); o.put("line", ConnectionRules.ABL_OFF)
            o.put("rules", JSONObject().put("abOff", ConnectionRules.ABL_OFF).put("abBody", ConnectionRules.ABL_BODY))
            return o
        }
        val d = store.load()
        val slackOn = d.slackToken.isNotBlank()
        val teamsOn = d.teamsAccessToken.isNotBlank() || d.teamsRefreshToken.isNotBlank()
        val xOn = d.xApiKey.isNotBlank() && d.xApiSecret.isNotBlank() && d.xAccessToken.isNotBlank() && d.xAccessSecret.isNotBlank()
        o.put("off", false)
        o.put("slack", JSONObject().put("connected", slackOn).put("workspace", d.slackWorkspace).put("hint", ConnectionRules.maskHint(d.slackToken)))
        o.put("teams", JSONObject().put("connected", teamsOn).put("clientId", d.teamsClientId).put("account", d.teamsAccount).put("hint", ConnectionRules.maskHint(d.teamsAccessToken)))
        o.put("x", JSONObject().put("connected", xOn).put("handle", d.xHandle).put("hint", ConnectionRules.maskHint(d.xAccessToken)))
        val line = listOf(
            if (slackOn) "Slack: connected" + (if (d.slackWorkspace.isNotBlank()) " to ${d.slackWorkspace}" else "") else "Slack: not connected",
            if (teamsOn) "Teams: connected" + (if (d.teamsAccount.isNotBlank()) " as ${d.teamsAccount}" else "") else "Teams: not connected",
            if (xOn) "X: connected" + (if (d.xHandle.isNotBlank()) " as @${d.xHandle}" else "") else "X: not connected"
        ).joinToString(" · ")
        o.put("line", line)
        return o
    }

    private suspend fun call(method: String, url: String, headers: Map<String, String> = emptyMap(), body: String? = null, form: Boolean = false): HttpResult =
        http.request(method, url, headers + ("Accept" to "application/json"), body, if (form) "application/x-www-form-urlencoded; charset=utf-8" else null)

    private fun json(res: HttpResult): JSONObject? = try { if (res.body.isNotBlank()) JSONObject(res.body) else null } catch (e: Exception) { null }

    private fun formEncode(pairs: List<Pair<String, String>>): String =
        pairs.joinToString("&") { ConnectionRules.enc(it.first) + "=" + ConnectionRules.enc(it.second) }

    // ---------- Slack ----------

    private fun slackError(error: String, status: Int): String {
        if (error == "network") return ConnectionRules.SLACK_NET
        if (error in listOf("invalid_auth", "not_authed", "account_inactive", "token_revoked", "token_expired") || status == 401) return ConnectionRules.SLACK_BAD_TOKEN
        if (error in listOf("missing_scope", "not_allowed_token_type", "not_allowed", "ekm_access_denied") || status == 403) return ConnectionRules.SLACK_SCOPE
        if (error == "channel_not_found") return ConnectionRules.SLACK_CHANNEL_MISSING
        if (error in listOf("user_not_found", "users_not_found")) return ConnectionRules.SLACK_PERSON_MISSING
        if (error == "ratelimited" || status == 429) return ConnectionRules.SLACK_RATE
        return "Slack returned an error" + (if (error.isNotBlank()) ": " + ConnectionRules.oneLine(error, 160) else ".") + " Try again."
    }

    private suspend fun slackCall(method: String, token: String, query: String = "", body: JSONObject? = null): ConnectorOut {
        if (token.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val url = "$slack/$method" + (if (query.isNotBlank()) "?" + query else "")
        val headers = mapOf("Authorization" to "Bearer $token")
        val res = if (body != null) call("POST", url, headers + ("Content-Type" to "application/json; charset=utf-8"), body.toString())
        else call("GET", url, headers)
        if (res.code == 0) return ConnectorOut(false, ConnectionRules.SLACK_NET)
        val data = json(res)
        if (data == null) return ConnectorOut(false, if (res.ok) "Slack sent a reply Rook could not read." else slackError("", res.code))
        if (!data.optBoolean("ok", false)) return ConnectorOut(false, slackError(data.optString("error"), res.code), data = data)
        return ConnectorOut(true, "", data = data)
    }

    suspend fun saveSlack(mode: Mode, token: String, workspace: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val tok = token.trim()
        if (tok.isEmpty()) return ConnectorOut(false, ConnectionRules.SLACK_TOKEN_MISSING)
        val auth = slackCall("auth.test", tok)
        if (!auth.ok) return auth
        val chans = slackCall("conversations.list", tok, "types=public_channel,private_channel&limit=1")
        if (!chans.ok) return chans
        val ws = workspace.trim().ifBlank { auth.data?.optString("team")?.ifBlank { auth.data?.optString("team_id") }.orEmpty() }.ifBlank { "your Slack workspace" }
        val saved = store.save(JSONObject().put("slackToken", tok).put("slackWorkspace", ws))
        if (!saved.optBoolean("ok", false)) return ConnectorOut(false, saved.optString("error", "Could not save Slack."))
        return ConnectorOut(true, ConnectionRules.SLACK_OK + " Workspace: $ws.", data = saved)
    }

    private suspend fun slackAuthTest(token: String): ConnectorOut {
        if (token.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val auth = slackCall("auth.test", token)
        if (!auth.ok) return auth
        val d = auth.data ?: JSONObject()
        val ws = d.optString("team").ifBlank { d.optString("team_id") }.ifBlank { "your Slack workspace" }
        val who = d.optString("user").ifBlank { d.optString("user_id") }.ifBlank { "Rook" }
        return ConnectorOut(true, "Slack is connected as $who in $ws.", data = d)
    }

    private suspend fun slackChannels(token: String): Pair<ConnectorOut, List<JSONObject>> {
        val r = slackCall("conversations.list", token, "types=public_channel,private_channel&limit=1000&exclude_archived=true")
        if (!r.ok) return r to emptyList()
        val out = ArrayList<JSONObject>()
        val arr = r.data?.optJSONArray("channels") ?: JSONArray()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { if (it.optString("id").isNotBlank()) out.add(it) }
        return r to out
    }

    private suspend fun slackUsers(token: String): Map<String, String> {
        val out = HashMap<String, String>()
        val r = slackCall("users.list", token, "limit=200")
        if (!r.ok) return out
        val arr = r.data?.optJSONArray("members") ?: return out
        for (i in 0 until arr.length()) {
            val u = arr.optJSONObject(i) ?: continue
            if (u.optBoolean("deleted", false)) continue
            val p = u.optJSONObject("profile") ?: JSONObject()
            val name = p.optString("display_name").ifBlank { p.optString("real_name") }.ifBlank { u.optString("real_name") }.ifBlank { u.optString("name") }.ifBlank { u.optString("id") }
            out[u.optString("id")] = name.trim()
        }
        return out
    }

    private fun slackText(raw: String, users: Map<String, String>): String {
        var s = Regex("<@([A-Z0-9]+)(?:\\|[^>]+)?>").replace(raw) { m -> "@" + (users[m.groupValues[1]] ?: m.groupValues[1]) }
        s = Regex("<#([A-Z0-9]+)(?:\\|([^>]+))?>").replace(s) { m -> "#" + (m.groupValues[2].ifBlank { m.groupValues[1] }) }
        s = Regex("<([^>|]+)\\|([^>]+)>").replace(s) { m -> m.groupValues[1] + " (" + m.groupValues[2] + ")" }
        s = Regex("<([^>]+)>").replace(s) { m -> m.groupValues[1] }
        return ConnectionRules.decodeHtml(s).replace(Regex("\\s+"), " ").trim()
    }

    private fun slackTime(ts: String): String {
        val n = ts.toDoubleOrNull() ?: return ts
        if (n <= 0.0) return ts
        return java.text.SimpleDateFormat("yyyy-MM-dd HH:mm 'UTC'", java.util.Locale.US).apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }.format(java.util.Date((n * 1000).toLong()))
    }

    private suspend fun resolveChannel(token: String, raw: String): Pair<String, String>? {
        val wanted = raw.trim().trimStart('#')
        if (wanted.isEmpty()) return null
        if (Regex("^[CGD][A-Z0-9]{5,}$").matches(wanted)) return wanted to wanted
        val (r, list) = slackChannels(token)
        if (!r.ok) return null
        val hit = list.firstOrNull { it.optString("name").equals(wanted, true) } ?: list.firstOrNull { it.optString("id") == wanted }
        return hit?.let { it.optString("id") to it.optString("name") }
    }

    private suspend fun slackWorkspace(): String {
        val d = store.load()
        if (d.slackWorkspace.isNotBlank()) return d.slackWorkspace
        val auth = slackAuthTest(d.slackToken)
        return if (auth.ok) auth.data?.optString("team").orEmpty().ifBlank { "your Slack workspace" } else "your Slack workspace"
    }

    private fun slackApproval(tool: String, workspace: String, what: String, targetLabel: String, text: String, extra: String = ""): ApprovalRequest {
        val detail = "Workspace: $workspace\nTo: $targetLabel\n\nMessage:\n$text\n\nThis message goes out as Rook from your Slack bot."
        return ApprovalRequest(
            tool = tool, action = what, target = "Slack · $workspace · $targetLabel", detail = detail,
            argsJson = JSONObject().put("text", text).put("target", targetLabel).toString()
        )
    }

    private suspend fun askSend(req: ApprovalRequest, approve: (suspend (ApprovalRequest) -> Boolean?)?, deniedLine: String): Boolean {
        val yes = if (approve != null) try { approve(req) } catch (e: Exception) { null } else null
        return yes == true
    }

    suspend fun slackListChannels(): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val (r, list) = slackChannels(d.slackToken)
        if (!r.ok) return r
        if (list.isEmpty()) return ConnectorOut(true, "No Slack channels are visible to this bot yet. Add the bot to a channel or check its channel scopes.")
        val ws = d.slackWorkspace.ifBlank { "Slack workspace" }
        val lines = list.take(50).map { c ->
            val bits = ArrayList<String>()
            bits.add("#${c.optString("name")} (${c.optString("id")})")
            if (c.optBoolean("is_private", false)) bits.add("private")
            val members = c.optInt("num_members", 0)
            if (members > 0) bits.add("$members members")
            "- " + bits.joinToString(" ")
        }
        return ConnectorOut(true, "Slack channels in $ws:\n" + lines.joinToString("\n"))
    }

    suspend fun slackReadChannel(channel: String, limit: Int = 10): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val ch = resolveChannel(d.slackToken, channel) ?: return ConnectorOut(false, ConnectionRules.SLACK_CHANNEL_MISSING)
        val n = limit.coerceIn(1, 50)
        val r = slackCall("conversations.history", d.slackToken, "channel=${ConnectionRules.enc(ch.first)}&limit=$n")
        if (!r.ok) return r
        val users = slackUsers(d.slackToken)
        val arr = r.data?.optJSONArray("messages") ?: JSONArray()
        val msgs = ArrayList<JSONObject>()
        for (i in arr.length() - 1 downTo 0) arr.optJSONObject(i)?.let { msgs.add(it) }
        if (msgs.isEmpty()) return ConnectorOut(true, "No recent messages in #${ch.second}.")
        val lines = msgs.map { m ->
            val who = users[m.optString("user")] ?: m.optString("username").ifBlank { m.optString("user").ifBlank { m.optString("bot_id").ifBlank { "someone" } } }
            "- $who (${slackTime(m.optString("ts"))}): ${slackText(m.optString("text"), users).ifBlank { "(no text)" }}"
        }
        return ConnectorOut(true, "Recent messages in #${ch.second}:\n" + lines.joinToString("\n"))
    }

    suspend fun slackReadThread(channel: String, ts: String, limit: Int = 30): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        if (ts.trim().isEmpty()) return ConnectorOut(false, "Error: slack_read_thread needs the message timestamp (ts) from the channel or search result.")
        val ch = resolveChannel(d.slackToken, channel) ?: return ConnectorOut(false, ConnectionRules.SLACK_CHANNEL_MISSING)
        val r = slackCall("conversations.replies", d.slackToken, "channel=${ConnectionRules.enc(ch.first)}&ts=${ConnectionRules.enc(ts.trim())}&limit=${limit.coerceIn(1, 100)}")
        if (!r.ok) return r
        val users = slackUsers(d.slackToken)
        val arr = r.data?.optJSONArray("messages") ?: JSONArray()
        if (arr.length() == 0) return ConnectorOut(true, "No messages found in that thread in #${ch.second}.")
        val lines = ArrayList<String>()
        for (i in 0 until arr.length()) {
            val m = arr.optJSONObject(i) ?: continue
            val who = users[m.optString("user")] ?: m.optString("username").ifBlank { m.optString("user").ifBlank { "someone" } }
            lines.add("- $who (${slackTime(m.optString("ts"))}): ${slackText(m.optString("text"), users).ifBlank { "(no text)" }}")
        }
        return ConnectorOut(true, "Thread in #${ch.second}:\n" + lines.joinToString("\n"))
    }

    suspend fun slackSearch(query: String, count: Int = 20): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val q = query.trim()
        if (q.isEmpty()) return ConnectorOut(false, "Error: slack_search needs a search phrase.")
        val r = slackCall("search.messages", d.slackToken, "query=${ConnectionRules.enc(q)}&count=${count.coerceIn(1, 100)}")
        if (!r.ok) return r
        val matches = r.data?.optJSONObject("messages")?.optJSONArray("matches") ?: JSONArray()
        if (matches.length() == 0) return ConnectorOut(true, "No Slack messages matched \"$q\".")
        val users = slackUsers(d.slackToken)
        val lines = ArrayList<String>()
        for (i in 0 until minOf(matches.length(), count.coerceIn(1, 100))) {
            val m = matches.optJSONObject(i) ?: continue
            val ch = m.optJSONObject("channel")?.optString("name").orEmpty().let { if (it.isNotBlank()) "#$it · " else "" }
            val who = users[m.optString("user")] ?: m.optString("username").ifBlank { m.optString("user").ifBlank { "someone" } }
            lines.add("- $ch$who (${slackTime(m.optString("ts"))}): ${slackText(m.optString("text"), users).ifBlank { "(no text)" }}")
        }
        return ConnectorOut(true, "Slack messages matching \"$q\":\n" + lines.joinToString("\n"))
    }

    suspend fun slackUnread(): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val auth = slackAuthTest(d.slackToken)
        if (!auth.ok) return auth
        val uid = auth.data?.optString("user_id").orEmpty()
        val r = slackCall("conversations.list", d.slackToken, "types=public_channel,private_channel&limit=100&exclude_archived=true")
        if (!r.ok) return r
        val chans = r.data?.optJSONArray("channels") ?: JSONArray()
        val users = slackUsers(d.slackToken)
        val unread = ArrayList<String>()
        val mentions = ArrayList<String>()
        for (i in 0 until minOf(chans.length(), 15)) {
            val c = chans.optJSONObject(i) ?: continue
            val cid = c.optString("id")
            if (cid.isBlank()) continue
            val hist = slackCall("conversations.history", d.slackToken, "channel=${ConnectionRules.enc(cid)}&limit=20")
            if (!hist.ok) continue
            val lastRead = c.optString("last_read").toDoubleOrNull() ?: 0.0
            val arr = hist.data?.optJSONArray("messages") ?: continue
            for (j in 0 until arr.length()) {
                val m = arr.optJSONObject(j) ?: continue
                val text = slackText(m.optString("text"), users)
                val who = users[m.optString("user")] ?: m.optString("username").ifBlank { m.optString("user").ifBlank { "someone" } }
                val line = "- #${c.optString("name")} · $who (${slackTime(m.optString("ts"))}): ${text.ifBlank { "(no text)" }}"
                val ts = m.optString("ts").toDoubleOrNull() ?: 0.0
                if (uid.isNotBlank() && m.optString("text").contains("<@$uid>")) mentions.add(line)
                if (lastRead > 0.0 && ts > lastRead) unread.add(line)
            }
        }
        val parts = ArrayList<String>()
        if (unread.isNotEmpty()) parts.add("Unread Slack messages:\n" + unread.take(20).joinToString("\n"))
        if (mentions.isNotEmpty()) parts.add("Slack mentions of you:\n" + mentions.take(20).joinToString("\n"))
        if (parts.isEmpty()) return ConnectorOut(true, "No unread Slack messages or mentions in recent channels.")
        return ConnectorOut(true, parts.joinToString("\n\n"))
    }

    suspend fun slackSend(channel: String, text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: slack_send needs the message text.")
        val ch = resolveChannel(d.slackToken, channel) ?: return ConnectorOut(false, ConnectionRules.SLACK_CHANNEL_MISSING)
        val ws = slackWorkspace()
        val req = slackApproval("slack_send", ws, "Send Slack message to #${ch.second}", "#${ch.second}", msg)
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this Slack send needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — Slack message to #${ch.second}.", denied = true)
        val r = slackCall("chat.postMessage", d.slackToken, body = JSONObject().put("channel", ch.first).put("text", msg))
        if (!r.ok) return r
        return ConnectorOut(true, "Sent the Slack message to #${ch.second} in $ws.", sent = true)
    }

    suspend fun slackReply(channel: String, ts: String, text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        if (ts.trim().isEmpty()) return ConnectorOut(false, "Error: slack_reply needs the thread timestamp (ts) from the message.")
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: slack_reply needs the reply text.")
        val ch = resolveChannel(d.slackToken, channel) ?: return ConnectorOut(false, ConnectionRules.SLACK_CHANNEL_MISSING)
        val ws = slackWorkspace()
        val req = slackApproval("slack_reply", ws, "Reply in the #${ch.second} thread", "#${ch.second} thread", msg, "Thread: " + ts.trim())
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this Slack reply needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — Slack reply in #${ch.second}.", denied = true)
        val r = slackCall("chat.postMessage", d.slackToken, body = JSONObject().put("channel", ch.first).put("thread_ts", ts.trim()).put("text", msg))
        if (!r.ok) return r
        return ConnectorOut(true, "Replied in the #${ch.second} thread in $ws.", sent = true)
    }

    suspend fun slackDm(person: String, text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.slackToken.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_MISSING)
        val wanted = person.trim().trimStart('@').lowercase()
        if (wanted.isEmpty()) return ConnectorOut(false, "Error: slack_dm needs the person's name.")
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: slack_dm needs the message text.")
        val raw = slackCall("users.list", d.slackToken, "limit=500")
        if (!raw.ok) return raw
        val arr = raw.data?.optJSONArray("members") ?: JSONArray()
        var hit: JSONObject? = null
        for (i in 0 until arr.length()) {
            val u = arr.optJSONObject(i) ?: continue
            if (u.optString("id").isBlank() || u.optBoolean("deleted", false) || u.optBoolean("is_bot", false)) continue
            val p = u.optJSONObject("profile") ?: JSONObject()
            val names = listOf(u.optString("name"), u.optString("real_name"), p.optString("display_name"), p.optString("real_name"), p.optString("real_name_normalized"), p.optString("display_name_normalized"))
                .map { it.trim().lowercase() }.filter { it.isNotEmpty() }
            if (wanted in names) { hit = u; break }
        }
        if (hit == null) return ConnectorOut(false, ConnectionRules.SLACK_PERSON_MISSING)
        val p = hit.optJSONObject("profile") ?: JSONObject()
        val label = p.optString("display_name").ifBlank { hit.optString("real_name") }.ifBlank { hit.optString("name") }.ifBlank { person }.trim()
        val open = slackCall("conversations.open", d.slackToken, body = JSONObject().put("users", hit.optString("id")))
        if (!open.ok) return open
        val channelId = open.data?.optJSONObject("channel")?.optString("id").orEmpty()
        if (channelId.isBlank()) return ConnectorOut(false, ConnectionRules.SLACK_PERSON_MISSING)
        val ws = slackWorkspace()
        val req = slackApproval("slack_dm", ws, "Send a Slack DM to $label", "DM to $label", msg)
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this Slack DM needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — Slack DM to $label.", denied = true)
        val r = slackCall("chat.postMessage", d.slackToken, body = JSONObject().put("channel", channelId).put("text", msg))
        if (!r.ok) return r
        return ConnectorOut(true, "Sent the Slack DM to $label in $ws.", sent = true)
    }

    // ---------- Microsoft Teams (documented device code + Graph endpoints) ----------

    private fun teamsError(status: Int, data: JSONObject?): String {
        if (status == 0) return ConnectionRules.TEAMS_NET
        val err = data?.opt("error")
        val detail = when (err) {
            is JSONObject -> err.optString("message").ifBlank { err.optString("code") }
            is String -> data.optString("error_description").ifBlank { err }
            else -> data?.optString("error_description").orEmpty()
        }
        if (status == 401) return ConnectionRules.TEAMS_BAD_TOKEN
        if (status == 403) return ConnectionRules.TEAMS_SCOPE + (if (detail.isNotBlank()) " (" + ConnectionRules.oneLine(detail, 120) + ")" else "")
        if (status == 404) return ConnectionRules.TEAMS_NOT_FOUND
        if (status == 429) return ConnectionRules.TEAMS_RATE
        return "Microsoft Teams returned an error" + (if (detail.isNotBlank()) ": " + ConnectionRules.oneLine(detail, 140) else "") + ". Try again later."
    }

    suspend fun teamsDeviceStart(mode: Mode, clientId: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val cid = clientId.trim().ifBlank { store.load().teamsClientId }
        if (cid.isBlank()) return ConnectorOut(false, ConnectionRules.TEAMS_CLIENT_MISSING)
        val res = call("POST", "$teamsAuth/devicecode", body = formEncode(listOf("client_id" to cid, "scope" to ConnectionRules.TEAMS_SCOPES.joinToString(" "))), form = true)
        if (res.code == 0) return ConnectorOut(false, ConnectionRules.TEAMS_NET)
        val d = json(res)
        if (!res.ok || d == null || d.optString("device_code").isBlank()) return ConnectorOut(false, teamsError(res.code, d))
        store.save(JSONObject().put("teamsClientId", cid))
        val uri = d.optString("verification_uri").ifBlank { d.optString("verification_url").ifBlank { "https://microsoft.com/devicelogin" } }
        val code = d.optString("user_code")
        val info = JSONObject()
            .put("deviceCode", d.optString("device_code")).put("userCode", code).put("verificationUri", uri)
            .put("interval", d.optInt("interval", 5).coerceAtLeast(3)).put("expiresIn", d.optInt("expires_in", 900).coerceAtLeast(60))
        return ConnectorOut(true, "Open $uri and enter code $code. Then tap I finished signing in.", data = info)
    }

    suspend fun teamsDevicePoll(mode: Mode, clientId: String, deviceCode: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val cid = clientId.trim().ifBlank { store.load().teamsClientId }
        if (cid.isBlank()) return ConnectorOut(false, ConnectionRules.TEAMS_CLIENT_MISSING)
        if (deviceCode.isBlank()) return ConnectorOut(false, "Start Connect Teams first to get a sign-in code.")
        val res = call("POST", "$teamsAuth/token", body = formEncode(listOf(
            "grant_type" to "urn:ietf:params:oauth:grant-type:device_code",
            "client_id" to cid,
            "device_code" to deviceCode
        )), form = true)
        if (res.code == 0) return ConnectorOut(false, ConnectionRules.TEAMS_NET)
        val d = json(res)
        val err = d?.optString("error").orEmpty()
        if (err == "authorization_pending" || err == "slow_down") return ConnectorOut(false, ConnectionRules.TEAMS_WAIT, pending = true)
        if (err == "authorization_declined") return ConnectorOut(false, "Microsoft sign-in was cancelled. Tap Connect Teams to try again.")
        if (err == "expired_token") return ConnectorOut(false, "The Microsoft sign-in code expired. Tap Connect Teams for a new code.")
        if (!res.ok || d == null || d.optString("access_token").isBlank()) return ConnectorOut(false, teamsError(res.code, d))
        val access = d.optString("access_token")
        val refresh = d.optString("refresh_token")
        val expiresIn = d.optLong("expires_in", 3600L)
        val me = graph("/me", accessToken = access)
        if (!me.ok) return me
        val u = me.data ?: JSONObject()
        val account = u.optString("displayName").ifBlank { u.optString("userPrincipalName").ifBlank { u.optString("mail").ifBlank { "your Microsoft account" } } }
        val saved = store.save(JSONObject()
            .put("teamsClientId", cid).put("teamsAccessToken", access).put("teamsRefreshToken", refresh)
            .put("teamsExpiresAt", clock() + expiresIn * 1000L).put("teamsAccount", account))
        if (!saved.optBoolean("ok", false)) return ConnectorOut(false, saved.optString("error", "Could not save Teams."))
        return ConnectorOut(true, "Teams connected as $account.", data = JSONObject().put("account", account))
    }

    private suspend fun teamsToken(): Pair<String?, String?> {
        val d = store.load()
        if (d.teamsAccessToken.isBlank() && d.teamsRefreshToken.isBlank()) return null to (if (d.teamsClientId.isBlank()) ConnectionRules.TEAMS_CLIENT_MISSING else ConnectionRules.TEAMS_MISSING)
        if (d.teamsAccessToken.isNotBlank() && clock() < d.teamsExpiresAt - 60_000L) return d.teamsAccessToken to null
        if (d.teamsRefreshToken.isBlank()) return null to ConnectionRules.TEAMS_BAD_TOKEN
        if (d.teamsClientId.isBlank()) return null to ConnectionRules.TEAMS_CLIENT_MISSING
        val res = call("POST", "$teamsAuth/token", body = formEncode(listOf(
            "grant_type" to "refresh_token", "client_id" to d.teamsClientId,
            "refresh_token" to d.teamsRefreshToken, "scope" to ConnectionRules.TEAMS_SCOPES.joinToString(" ")
        )), form = true)
        if (res.code == 0) return null to ConnectionRules.TEAMS_NET
        val j = json(res)
        if (!res.ok || j == null || j.optString("access_token").isBlank()) return null to teamsError(res.code, j)
        val access = j.optString("access_token")
        val refresh = j.optString("refresh_token").ifBlank { d.teamsRefreshToken }
        val expiresIn = j.optLong("expires_in", 3600L)
        store.save(JSONObject().put("teamsAccessToken", access).put("teamsRefreshToken", refresh).put("teamsExpiresAt", clock() + expiresIn * 1000L))
        return access to null
    }

    private suspend fun graph(path: String, accessToken: String? = null, method: String = "GET", body: JSONObject? = null): ConnectorOut {
        var tok = accessToken
        if (tok.isNullOrBlank()) {
            val (t, err) = teamsToken()
            if (t.isNullOrBlank()) return ConnectorOut(false, err ?: ConnectionRules.TEAMS_MISSING)
            tok = t
        }
        val headers = mapOf("Authorization" to "Bearer $tok")
        val url = graphBaseUrl + path
        val res = if (body != null) call(method, url, headers + ("Content-Type" to "application/json; charset=utf-8"), body.toString())
        else call(method, url, headers)
        if (res.code == 0) return ConnectorOut(false, ConnectionRules.TEAMS_NET)
        if (!res.ok) return ConnectorOut(false, teamsError(res.code, json(res)))
        return ConnectorOut(true, "", data = json(res) ?: JSONObject())
    }

    suspend fun test(mode: Mode, service: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val d = store.load()
        return when (service) {
            "slack" -> {
                if (d.slackToken.isBlank()) ConnectorOut(false, ConnectionRules.SLACK_MISSING) else slackAuthTest(d.slackToken)
            }
            "teams" -> {
                if (d.teamsAccessToken.isBlank() && d.teamsRefreshToken.isBlank()) return ConnectorOut(false, if (d.teamsClientId.isBlank()) ConnectionRules.TEAMS_CLIENT_MISSING else ConnectionRules.TEAMS_MISSING)
                val me = graph("/me")
                if (!me.ok) me else {
                    val u = me.data ?: JSONObject()
                    val name = u.optString("displayName").ifBlank { u.optString("userPrincipalName").ifBlank { d.teamsAccount.ifBlank { "your Microsoft account" } } }
                    ConnectorOut(true, "Teams is connected as $name.", data = JSONObject().put("account", name))
                }
            }
            "x" -> {
                if (d.xApiKey.isBlank() || d.xApiSecret.isBlank() || d.xAccessToken.isBlank() || d.xAccessSecret.isBlank()) ConnectorOut(false, ConnectionRules.X_MISSING)
                else {
                    val me = xRequest("GET", "/users/me")
                    if (!me.ok) me else {
                        val u = me.data?.optJSONObject("data") ?: JSONObject()
                        ConnectorOut(true, "X is connected as @${u.optString("username").ifBlank { "your X account" }}.")
                    }
                }
            }
            else -> ConnectorOut(false, "Unknown connection.")
        }
    }

    suspend fun disconnect(mode: Mode, service: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val r = when (service) {
            "slack" -> store.clear("slack").put("line", "Slack disconnected. The saved token was removed.")
            "teams" -> store.clear("teams").put("line", "Teams disconnected. The saved Microsoft sign-in was removed.")
            "x" -> store.clear("x").put("line", "X disconnected. The saved keys were removed.")
            else -> JSONObject().put("ok", false).put("line", "Unknown connection.")
        }
        return ConnectorOut(r.optBoolean("ok", false), r.optString("line", r.optString("error", "Could not disconnect.")))
    }

    private suspend fun teamsJoinedTeams(): Pair<ConnectorOut, List<JSONObject>> {
        val r = graph("/me/joinedTeams")
        if (!r.ok) return r to emptyList()
        val out = ArrayList<JSONObject>()
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { if (it.optString("id").isNotBlank()) out.add(it) }
        return r to out
    }

    private suspend fun resolveTeam(raw: String): Pair<JSONObject?, String?> {
        val wanted = raw.trim().trimStart('#').lowercase()
        if (wanted.isEmpty()) return null to "Say which Teams team to use. Call teams_list_teams first."
        if (Regex("^[0-9a-f-]{20,}$").matches(wanted)) return JSONObject().put("id", raw.trim()).put("displayName", raw.trim()) to null
        val (r, list) = teamsJoinedTeams()
        if (!r.ok) return null to r.line
        val hit = list.firstOrNull { it.optString("displayName").equals(wanted, true) }
            ?: list.firstOrNull { it.optString("displayName").lowercase().contains(wanted) }
            ?: list.firstOrNull { it.optString("id") == raw.trim() }
        if (hit == null) return null to "Teams could not find a team named \"$raw\". Call teams_list_teams to see the real names."
        return hit to null
    }

    private suspend fun resolveTeamChannel(teamId: String, raw: String): Pair<JSONObject?, String?> {
        val wanted = raw.trim().trimStart('#').lowercase()
        if (wanted.isEmpty()) return null to "Say which Teams channel to use."
        val r = graph("/teams/${ConnectionRules.enc(teamId)}/channels")
        if (!r.ok) return null to r.line
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        val list = ArrayList<JSONObject>()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { if (it.optString("id").isNotBlank()) list.add(it) }
        val hit = list.firstOrNull { it.optString("id") == raw.trim() }
            ?: list.firstOrNull { it.optString("displayName").equals(wanted, true) }
            ?: list.firstOrNull { it.optString("displayName").lowercase().contains(wanted) }
        if (hit == null) return null to "Teams could not find a channel named \"$raw\". Call teams_list_channels for that team first."
        return hit to null
    }

    private suspend fun teamsChats(): Pair<ConnectorOut, List<JSONObject>> {
        val r = graph("/me/chats?\$top=50&\$expand=members")
        if (!r.ok) return r to emptyList()
        val out = ArrayList<JSONObject>()
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val c = arr.optJSONObject(i) ?: continue
            val id = c.optString("id")
            if (id.isBlank()) continue
            val names = ArrayList<String>()
            val members = c.optJSONArray("members") ?: JSONArray()
            for (j in 0 until members.length()) {
                val n = members.optJSONObject(j)?.optString("displayName").orEmpty().ifBlank { members.optJSONObject(j)?.optString("email").orEmpty() }.trim()
                if (n.isNotBlank()) names.add(n)
            }
            val topic = c.optString("topic").trim()
            val label = topic.ifBlank { if (names.isNotEmpty()) names.joinToString(", ") else c.optString("chatType").ifBlank { "chat" } }
            out.add(JSONObject().put("id", id).put("topic", topic).put("chatType", c.optString("chatType")).put("label", label).put("members", JSONArray(names)))
        }
        return r to out
    }

    private suspend fun resolveChat(raw: String): Pair<JSONObject?, String?> {
        val wanted = raw.trim().lowercase()
        if (wanted.isEmpty()) return null to "Say which Teams chat or person to use. Call teams_list_chats first."
        if (Regex("^[0-9a-f:-]{20,}$").matches(wanted) && !wanted.contains(' ')) return JSONObject().put("id", raw.trim()).put("label", "chat") to null
        val (r, list) = teamsChats()
        if (!r.ok) return null to r.line
        val hit = list.firstOrNull { it.optString("id") == raw.trim() }
            ?: list.firstOrNull { it.optString("label").equals(wanted, true) || it.optString("topic").equals(wanted, true) }
            ?: list.firstOrNull { c ->
                if (c.optString("label").lowercase().contains(wanted)) true else {
                    val m = c.optJSONArray("members") ?: JSONArray()
                    var ok = false
                    for (i in 0 until m.length()) if (m.optString(i).lowercase().contains(wanted)) ok = true
                    ok
                }
            }
        if (hit == null) return null to "Teams could not find a chat with \"$raw\". Call teams_list_chats first."
        return hit to null
    }

    private fun graphMessage(m: JSONObject): String {
        val from = m.optJSONObject("from")
        val user = from?.optJSONObject("user") ?: from?.optJSONObject("application")
        val who = user?.optString("displayName").orEmpty().ifBlank { user?.optString("userPrincipalName").orEmpty() }.ifBlank { user?.optString("id").orEmpty() }.ifBlank { "someone" }
        val bodyObj = m.optJSONObject("body")
        val raw = bodyObj?.optString("content").orEmpty()
        val text = if (raw.isNotBlank() && bodyObj?.optString("contentType") != "text") ConnectionRules.stripTags(raw) else raw.trim()
        val whenText = m.optString("createdDateTime").ifBlank { m.optString("lastModifiedDateTime") }.replace("T", " ").take(16)
        return "- $who" + (if (whenText.isNotBlank()) " ($whenText)" else "") + ": " + text.ifBlank { "(no text)" }
    }

    suspend fun teamsListTeams(): ConnectorOut {
        val (r, list) = teamsJoinedTeams()
        if (!r.ok) return r
        if (list.isEmpty()) return ConnectorOut(true, "No Teams teams were found for this Microsoft account.")
        val lines = list.map { t ->
            "- ${t.optString("displayName")} (${t.optString("id")})" + (if (t.optString("description").isNotBlank()) " — " + ConnectionRules.oneLine(t.optString("description"), 120) else "")
        }
        return ConnectorOut(true, "Teams teams:\n" + lines.joinToString("\n"))
    }

    suspend fun teamsListChannels(team: String): ConnectorOut {
        val (t, err) = resolveTeam(team)
        if (t == null) return ConnectorOut(false, err ?: "Teams could not find that team.")
        val r = graph("/teams/${ConnectionRules.enc(t.optString("id"))}/channels")
        if (!r.ok) return r
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        val lines = ArrayList<String>()
        for (i in 0 until arr.length()) {
            val c = arr.optJSONObject(i) ?: continue
            if (c.optString("id").isBlank()) continue
            lines.add("- #${c.optString("displayName").ifBlank { c.optString("id") }} (${c.optString("id")})" + (if (c.optString("description").isNotBlank()) " — " + ConnectionRules.oneLine(c.optString("description"), 100) else ""))
        }
        if (lines.isEmpty()) return ConnectorOut(true, "No channels found in the Teams team ${t.optString("displayName")}.")
        return ConnectorOut(true, "Teams channels in ${t.optString("displayName")}:\n" + lines.joinToString("\n"))
    }

    suspend fun teamsReadChannel(team: String, channel: String, limit: Int = 15): ConnectorOut {
        val (t, terr) = resolveTeam(team)
        if (t == null) return ConnectorOut(false, terr ?: "Teams could not find that team.")
        val (ch, cerr) = resolveTeamChannel(t.optString("id"), channel)
        if (ch == null) return ConnectorOut(false, cerr ?: "Teams could not find that channel.")
        val r = graph("/teams/${ConnectionRules.enc(t.optString("id"))}/channels/${ConnectionRules.enc(ch.optString("id"))}/messages?\$top=${limit.coerceIn(1, 50)}")
        if (!r.ok) return r
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        val lines = ArrayList<String>()
        for (i in arr.length() - 1 downTo 0) arr.optJSONObject(i)?.let { lines.add(graphMessage(it)) }
        if (lines.isEmpty()) return ConnectorOut(true, "No recent messages in ${t.optString("displayName")} / #${ch.optString("displayName")}.")
        return ConnectorOut(true, "Recent Teams messages in ${t.optString("displayName")} / #${ch.optString("displayName")}:\n" + lines.joinToString("\n"))
    }

    suspend fun teamsListChats(): ConnectorOut {
        val (r, list) = teamsChats()
        if (!r.ok) return r
        if (list.isEmpty()) return ConnectorOut(true, "No Teams chats were found for this Microsoft account.")
        val lines = list.take(30).map { c ->
            "- ${c.optString("label")} (${c.optString("id")})" + (if (c.optString("chatType").isNotBlank()) " · ${c.optString("chatType")}" else "")
        }
        return ConnectorOut(true, "Teams chats:\n" + lines.joinToString("\n"))
    }

    suspend fun teamsReadChat(chat: String, limit: Int = 15): ConnectorOut {
        val (c, err) = resolveChat(chat)
        if (c == null) return ConnectorOut(false, err ?: "Teams could not find that chat.")
        val r = graph("/chats/${ConnectionRules.enc(c.optString("id"))}/messages?\$top=${limit.coerceIn(1, 50)}")
        if (!r.ok) return r
        val arr = r.data?.optJSONArray("value") ?: JSONArray()
        val lines = ArrayList<String>()
        for (i in arr.length() - 1 downTo 0) arr.optJSONObject(i)?.let { lines.add(graphMessage(it)) }
        if (lines.isEmpty()) return ConnectorOut(true, "No recent messages in the Teams chat ${c.optString("label")}.")
        return ConnectorOut(true, "Recent Teams messages in ${c.optString("label")}:\n" + lines.joinToString("\n"))
    }

    suspend fun teamsSend(team: String, channel: String, chat: String, text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.teamsAccessToken.isBlank() && d.teamsRefreshToken.isBlank()) return ConnectorOut(false, if (d.teamsClientId.isBlank()) ConnectionRules.TEAMS_CLIENT_MISSING else ConnectionRules.TEAMS_MISSING)
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: teams_send needs the message text.")
        val account = d.teamsAccount.ifBlank { "your Microsoft account" }
        val url: String
        val targetLabel: String
        val req: ApprovalRequest
        if (chat.trim().isNotEmpty()) {
            val (c, err) = resolveChat(chat)
            if (c == null) return ConnectorOut(false, err ?: "Teams could not find that chat.")
            val label = c.optString("label")
            targetLabel = "chat with $label"
            url = "/chats/${ConnectionRules.enc(c.optString("id"))}/messages"
            req = ApprovalRequest(
                tool = "teams_send", action = "Send a Teams message to $label",
                target = "Teams · $account · chat with $label",
                detail = "Account: $account\nChat: $label\n\nMessage:\n$msg\n\nThis message goes out as Rook from your Microsoft account.",
                argsJson = JSONObject().put("chat", chat).put("text", msg).toString()
            )
        } else {
            val (t, terr) = resolveTeam(team)
            if (t == null) return ConnectorOut(false, terr ?: "Teams could not find that team.")
            val (ch, cerr) = resolveTeamChannel(t.optString("id"), channel)
            if (ch == null) return ConnectorOut(false, cerr ?: "Teams could not find that channel.")
            val tname = t.optString("displayName")
            val cname = ch.optString("displayName")
            targetLabel = "$tname / #$cname"
            url = "/teams/${ConnectionRules.enc(t.optString("id"))}/channels/${ConnectionRules.enc(ch.optString("id"))}/messages"
            req = ApprovalRequest(
                tool = "teams_send", action = "Send a Teams message to $tname / #$cname",
                target = "Teams · $account · $tname / #$cname",
                detail = "Account: $account\nTeam: $tname\nChannel: #$cname\n\nMessage:\n$msg\n\nThis message goes out as Rook from your Microsoft account.",
                argsJson = JSONObject().put("team", team).put("channel", channel).put("text", msg).toString()
            )
        }
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this Teams send needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — Teams message to $targetLabel.", denied = true)
        val body = JSONObject().put("body", JSONObject().put("contentType", "text").put("content", msg))
        val r = graph(url, method = "POST", body = body)
        if (!r.ok) return r
        return ConnectorOut(true, "Sent the Teams message to $targetLabel as $account.", sent = true)
    }

    // ---------- X ----------

    private suspend fun xRequest(method: String, pathWithQuery: String, creds: ConnectionsData? = null, body: JSONObject? = null, write: Boolean = false): ConnectorOut {
        val d = creds ?: store.load()
        if (d.xApiKey.isBlank() || d.xApiSecret.isBlank() || d.xAccessToken.isBlank() || d.xAccessSecret.isBlank()) return ConnectorOut(false, ConnectionRules.X_MISSING)
        val url = xb + pathWithQuery
        val nonce = UUID.randomUUID().toString().replace("-", "")
        val ts = (clock() / 1000L).toString()
        val auth = XOAuth1.header(method, url, d.xApiKey, d.xApiSecret, d.xAccessToken, d.xAccessSecret, nonce, ts)
        val headers = mapOf("Authorization" to auth)
        val res = if (body != null) call(method, url, headers + ("Content-Type" to "application/json; charset=utf-8"), body.toString())
        else call(method, url, headers)
        if (res.code == 0) return ConnectorOut(false, ConnectionRules.X_NET)
        val data = json(res)
        if (res.code == 401) return ConnectorOut(false, ConnectionRules.X_BAD_KEY)
        if (res.code == 403) return ConnectorOut(false, if (write) ConnectionRules.X_WRITE else ConnectionRules.X_SCOPE)
        if (res.code == 429) return ConnectorOut(false, ConnectionRules.X_RATE)
        val detail = data?.optJSONArray("errors")?.optJSONObject(0)?.optString("detail").orEmpty()
            .ifBlank { data?.optJSONArray("errors")?.optJSONObject(0)?.optString("message").orEmpty() }
            .ifBlank { data?.optString("detail").orEmpty() }.ifBlank { data?.optString("title").orEmpty() }
        if (!res.ok) return ConnectorOut(false, "X returned an error" + (if (detail.isNotBlank()) ": " + ConnectionRules.oneLine(detail, 160) else "") + ". Try again later.")
        val errors = data?.optJSONArray("errors")
        if (errors != null && errors.length() > 0 && (data.optJSONObject("data") == null)) {
            val e = errors.optJSONObject(0) ?: JSONObject()
            val msg = e.optString("detail").ifBlank { e.optString("message") }
            if (msg.lowercase().contains("permission") || write) return ConnectorOut(false, if (write) ConnectionRules.X_WRITE else ConnectionRules.X_SCOPE)
            return ConnectorOut(false, "X returned an error: " + ConnectionRules.oneLine(msg.ifBlank { e.optString("title").ifBlank { "unknown error" } }, 160))
        }
        return ConnectorOut(true, "", data = data ?: JSONObject())
    }

    suspend fun saveX(mode: Mode, apiKey: String, apiSecret: String, accessToken: String, accessSecret: String): ConnectorOut {
        if (isOff(mode)) return ConnectorOut(false, ConnectionRules.ABL_OFF)
        val c = ConnectionsData(xApiKey = apiKey.trim(), xApiSecret = apiSecret.trim(), xAccessToken = accessToken.trim(), xAccessSecret = accessSecret.trim())
        if (c.xApiKey.isBlank() || c.xApiSecret.isBlank() || c.xAccessToken.isBlank() || c.xAccessSecret.isBlank()) return ConnectorOut(false, ConnectionRules.X_MISSING)
        val me = xRequest("GET", "/users/me", creds = c)
        if (!me.ok) return me
        val handle = me.data?.optJSONObject("data")?.optString("username").orEmpty().trim()
        val saved = store.save(JSONObject().put("xApiKey", c.xApiKey).put("xApiSecret", c.xApiSecret).put("xAccessToken", c.xAccessToken).put("xAccessSecret", c.xAccessSecret).put("xHandle", handle))
        if (!saved.optBoolean("ok", false)) return ConnectorOut(false, saved.optString("error", "Could not save X."))
        return ConnectorOut(true, ConnectionRules.X_OK + (if (handle.isNotBlank()) " Signed in as @$handle." else ""), data = JSONObject().put("handle", handle))
    }

    private suspend fun xMe(creds: ConnectionsData? = null): ConnectorOut {
        val r = xRequest("GET", "/users/me", creds = creds)
        if (!r.ok) return r
        val u = r.data?.optJSONObject("data") ?: JSONObject()
        return ConnectorOut(true, "", data = JSONObject().put("id", u.optString("id")).put("username", u.optString("username")).put("name", u.optString("name")))
    }

    private fun xFormatPosts(data: JSONObject?, heading: String): ConnectorOut {
        val arr = data?.optJSONArray("data") ?: JSONArray()
        if (arr.length() == 0) return ConnectorOut(true, "No X posts were found.")
        val users = HashMap<String, String>()
        val inc = data?.optJSONObject("includes")?.optJSONArray("users") ?: JSONArray()
        for (i in 0 until inc.length()) {
            val u = inc.optJSONObject(i) ?: continue
            users[u.optString("id")] = u.optString("username").ifBlank { u.optString("name").ifBlank { u.optString("id") } }
        }
        val lines = ArrayList<String>()
        for (i in 0 until arr.length()) {
            val p = arr.optJSONObject(i) ?: continue
            val author = users[p.optString("author_id")] ?: "someone"
            val whenText = p.optString("created_at").replace("T", " ").take(16)
            lines.add("- @$author (${p.optString("id")}${if (whenText.isNotBlank()) ", $whenText" else ""}): ${ConnectionRules.oneLine(p.optString("text"), 280)}")
        }
        return ConnectorOut(true, heading + ":\n" + lines.joinToString("\n"))
    }

    suspend fun xHomeTimeline(max: Int = 15): ConnectorOut {
        val me = xMe()
        if (!me.ok) return me
        val id = me.data?.optString("id").orEmpty()
        if (id.isBlank()) return ConnectorOut(false, ConnectionRules.X_BAD_KEY)
        val n = max.coerceIn(5, 100)
        val r = xRequest("GET", "/users/${ConnectionRules.enc(id)}/timelines/reverse_chronological?max_results=$n&tweet.fields=created_at,public_metrics&expansions=author_id&user.fields=username,name")
        if (!r.ok) return r
        return xFormatPosts(r.data, "Your X home timeline")
    }

    suspend fun xSearchPosts(query: String, max: Int = 15): ConnectorOut {
        val q = query.trim()
        if (q.isEmpty()) return ConnectorOut(false, "Error: x_search_posts needs a search phrase.")
        val n = max.coerceIn(10, 100)
        val r = xRequest("GET", "/tweets/search/recent?query=${ConnectionRules.enc(q)}&max_results=$n&tweet.fields=created_at,public_metrics&expansions=author_id&user.fields=username,name")
        if (!r.ok) return r
        return xFormatPosts(r.data, "X posts matching \"$q\"")
    }

    suspend fun xReadPost(id: String): ConnectorOut {
        val postId = id.trim()
        if (postId.isEmpty()) return ConnectorOut(false, "Error: x_read_post needs the post id.")
        val r = xRequest("GET", "/tweets/${ConnectionRules.enc(postId)}?tweet.fields=created_at,public_metrics,author_id&expansions=author_id&user.fields=username,name")
        if (!r.ok) return r
        val users = HashMap<String, String>()
        val inc = r.data?.optJSONObject("includes")?.optJSONArray("users") ?: JSONArray()
        for (i in 0 until inc.length()) {
            val u = inc.optJSONObject(i) ?: continue
            users[u.optString("id")] = u.optString("username").ifBlank { u.optString("name").ifBlank { u.optString("id") } }
        }
        val p = r.data?.optJSONObject("data") ?: JSONObject()
        val author = users[p.optString("author_id")] ?: "someone"
        val m = p.optJSONObject("public_metrics") ?: JSONObject()
        val whenText = p.optString("created_at").replace("T", " ").take(16)
        val head = "Post ${p.optString("id").ifBlank { postId }} by @$author" + (if (whenText.isNotBlank()) " ($whenText)" else "") +
            ":\n${p.optString("text").trim()}\nLikes: ${m.optInt("like_count", 0)} · Reposts: ${m.optInt("retweet_count", 0)} · Replies: ${m.optInt("reply_count", 0)}"
        val rep = xRequest("GET", "/tweets/search/recent?query=${ConnectionRules.enc("conversation_id:" + p.optString("id").ifBlank { postId } + " -is:retweet")}&max_results=20&tweet.fields=created_at,author_id&expansions=author_id&user.fields=username,name")
        if (!rep.ok) return ConnectorOut(true, head + "\n\nCould not read the replies: " + rep.line)
        val ru = HashMap<String, String>()
        val ri = rep.data?.optJSONObject("includes")?.optJSONArray("users") ?: JSONArray()
        for (i in 0 until ri.length()) {
            val u = ri.optJSONObject(i) ?: continue
            ru[u.optString("id")] = u.optString("username").ifBlank { u.optString("name").ifBlank { u.optString("id") } }
        }
        val arr = rep.data?.optJSONArray("data") ?: JSONArray()
        if (arr.length() == 0) return ConnectorOut(true, head + "\n\nNo replies yet.")
        val lines = ArrayList<String>()
        for (i in 0 until arr.length()) {
            val x = arr.optJSONObject(i) ?: continue
            lines.add("- @${ru[x.optString("author_id")] ?: "someone"} (${x.optString("id")}): ${ConnectionRules.oneLine(x.optString("text"), 240)}")
        }
        return ConnectorOut(true, head + "\n\nReplies:\n" + lines.joinToString("\n"))
    }

    private fun xApproval(tool: String, handle: String, text: String, replyTo: String = ""): ApprovalRequest {
        val count = ConnectionRules.charCount(text)
        val target = if (handle.isNotBlank()) "@$handle" else "X"
        val detail = (if (replyTo.isNotBlank()) "Reply to post: $replyTo\n\n" else "") +
            "Post text:\n$text\n\nCharacters: $count / ${ConnectionRules.X_CHAR_LIMIT}\n\nThis goes out on X as ${if (handle.isNotBlank()) "@$handle" else "your X account"} only after you tap Approve."
        return ApprovalRequest(
            tool = tool, action = if (replyTo.isNotBlank()) "Reply on X to post $replyTo" else "Post on X",
            target = "X · $target" + (if (replyTo.isNotBlank()) " · reply" else " · new post"),
            detail = detail,
            argsJson = JSONObject().put("text", text).put("characters", count).put("limit", ConnectionRules.X_CHAR_LIMIT).apply { if (replyTo.isNotBlank()) put("reply_to", replyTo) }.toString()
        )
    }

    suspend fun xPost(text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.xApiKey.isBlank() || d.xApiSecret.isBlank() || d.xAccessToken.isBlank() || d.xAccessSecret.isBlank()) return ConnectorOut(false, ConnectionRules.X_MISSING)
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: x_post needs the post text.")
        val count = ConnectionRules.charCount(msg)
        if (count > ConnectionRules.X_CHAR_LIMIT) return ConnectorOut(false, ConnectionRules.X_TOO_LONG + " ($count characters.)")
        val me = xMe()
        if (!me.ok) return me
        val handle = me.data?.optString("username").orEmpty().ifBlank { d.xHandle }
        val req = xApproval("x_post", handle, msg)
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this X post needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — X post.", denied = true)
        val r = xRequest("POST", "/tweets", body = JSONObject().put("text", msg), write = true)
        if (!r.ok) return r
        val postedId = r.data?.optJSONObject("data")?.optString("id").orEmpty()
        return ConnectorOut(true, "Posted on X as @${handle.ifBlank { "your account" }}" + (if (postedId.isNotBlank()) " (post $postedId)" else "") + ".", sent = true)
    }

    suspend fun xReply(id: String, text: String, approve: (suspend (ApprovalRequest) -> Boolean?)?): ConnectorOut {
        val d = store.load()
        if (d.xApiKey.isBlank() || d.xApiSecret.isBlank() || d.xAccessToken.isBlank() || d.xAccessSecret.isBlank()) return ConnectorOut(false, ConnectionRules.X_MISSING)
        val postId = id.trim()
        if (postId.isEmpty()) return ConnectorOut(false, "Error: x_reply needs the post id to reply to.")
        val msg = text.trim()
        if (msg.isEmpty()) return ConnectorOut(false, "Error: x_reply needs the reply text.")
        val count = ConnectionRules.charCount(msg)
        if (count > ConnectionRules.X_CHAR_LIMIT) return ConnectorOut(false, ConnectionRules.X_TOO_LONG + " ($count characters.)")
        val me = xMe()
        if (!me.ok) return me
        val handle = me.data?.optString("username").orEmpty().ifBlank { d.xHandle }
        val req = xApproval("x_reply", handle, msg, postId)
        val yes = if (approve == null) null else try { approve(req) } catch (e: Exception) { null }
        if (yes == null) return ConnectorOut(false, "Error: this X reply needs approval, but approvals are not available here.")
        if (!yes) return ConnectorOut(false, "Denied: cancelled — X reply.", denied = true)
        val r = xRequest("POST", "/tweets", body = JSONObject().put("text", msg).put("reply", JSONObject().put("in_reply_to_tweet_id", postId)), write = true)
        if (!r.ok) return r
        val postedId = r.data?.optJSONObject("data")?.optString("id").orEmpty()
        return ConnectorOut(true, "Replied on X as @${handle.ifBlank { "your account" }}" + (if (postedId.isNotBlank()) " (post $postedId)" else "") + ".", sent = true)
    }

    /** Current Slack token, only for the trigger system on this device. Never log or show it. */
    fun slackTokenValue(): String = store.load().slackToken

    /** Saves (or clears) the Slack token from the Triggers screen in the same encrypted store. */
    fun saveSlackRawToken(token: String): Boolean {
        val clean = token.trim()
        val patch = if (clean.isEmpty()) JSONObject().put("clearSlack", true) else JSONObject().put("slackToken", clean)
        val r = store.save(patch)
        return r.optBoolean("ok", false)
    }

    /** Runs one connection tool for the agent. Approval cards gate every write. Abliterated sends nothing. */
    suspend fun runTool(name: String, a: JSONObject, approve: (suspend (ApprovalRequest) -> Boolean?)?, incognito: Boolean): ToolResult {
        if (incognito) {
            val off = when {
                name.startsWith("slack_") -> ConnectionRules.ABL_SLACK
                name.startsWith("teams_") -> ConnectionRules.ABL_TEAMS
                name.startsWith("x_") -> ConnectionRules.ABL_X
                else -> ConnectionRules.ABL_OFF
            }
            return ToolResult(off, false)
        }
        val out: ConnectorOut = try {
            when (name) {
                "slack_list_channels" -> slackListChannels()
                "slack_read_channel" -> slackReadChannel(a.optString("channel"), a.optInt("limit", 10))
                "slack_read_thread" -> slackReadThread(a.optString("channel"), a.optString("ts"), a.optInt("limit", 30))
                "slack_search" -> slackSearch(a.optString("query"), a.optInt("count", 20))
                "slack_unread" -> slackUnread()
                "slack_send" -> slackSend(a.optString("channel"), a.optString("text"), approve)
                "slack_reply" -> slackReply(a.optString("channel"), a.optString("ts"), a.optString("text"), approve)
                "slack_dm" -> slackDm(a.optString("person", a.optString("to")), a.optString("text"), approve)
                "teams_list_teams" -> teamsListTeams()
                "teams_list_channels" -> teamsListChannels(a.optString("team"))
                "teams_read_channel" -> teamsReadChannel(a.optString("team"), a.optString("channel"), a.optInt("limit", 15))
                "teams_list_chats" -> teamsListChats()
                "teams_read_chat" -> teamsReadChat(a.optString("chat"), a.optInt("limit", 15))
                "teams_send" -> teamsSend(a.optString("team"), a.optString("channel"), a.optString("chat"), a.optString("text"), approve)
                "x_home_timeline" -> xHomeTimeline(a.optInt("max", 15))
                "x_search_posts" -> xSearchPosts(a.optString("query"), a.optInt("max", 15))
                "x_read_post" -> xReadPost(a.optString("id"))
                "x_post" -> xPost(a.optString("text"), approve)
                "x_reply" -> xReply(a.optString("id"), a.optString("text"), approve)
                else -> ConnectorOut(false, "Error: unknown connection tool.")
            }
        } catch (e: Exception) {
            ConnectorOut(false, "That connection action failed. Check the connection in Settings > Connections and try again.")
        }
        return ToolResult(out.line.trim().ifBlank { if (out.ok) "Done." else "That connection action did not work." }, out.ok)
    }
}

/** One shared service per app process, backed by encrypted vault_meta. */
object ConnectionsRuntime {
    @Volatile private var service: ConnectionsService? = null

    fun init(context: Context) {
        if (service != null) return
        synchronized(this) {
            if (service == null) {
                val db = MemoryDb(context.applicationContext)
                service = ConnectionsService(ConnectionsStore(PrefsConnectionsBackend(db), AndroidVaultCipher()))
            }
        }
    }

    fun service(): ConnectionsService {
        service?.let { return it }
        synchronized(this) {
            if (service == null) {
                val ctx = JobApp.context
                service = if (ctx != null) ConnectionsService(ConnectionsStore(PrefsConnectionsBackend(MemoryDb(ctx.applicationContext)), AndroidVaultCipher()))
                else ConnectionsService(ConnectionsStore(MemoryConnectionsBackend(), AndroidVaultCipher()))
            }
        }
        return service!!
    }

    /** For unit tests and previews: install a service with a memory backend and fake cipher. */
    fun installForTest(s: ConnectionsService?) {
        service = s
    }
}
