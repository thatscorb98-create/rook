package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 70: Slack, Microsoft Teams and X connections. Token-missing, bad-scope, send-approval, encryption, Abliterated. */
class Piece70Test {
    private class FakeCipher : VaultCipher {
        override fun encrypt(plain: String): String = "E" + plain.reversed()
        override fun decrypt(encoded: String): String = if (encoded.startsWith("E")) encoded.drop(1).reversed() else ""
    }

    private data class Call(val method: String, val url: String, val headers: Map<String, String>, val body: String?, val contentType: String?)

    private class FakeHttp : ConnectorHttp {
        val calls = ArrayList<Call>()
        var handler: (Call) -> HttpResult = { HttpResult(200, "{}") }
        override suspend fun request(method: String, url: String, headers: Map<String, String>, body: String?, contentType: String?): HttpResult {
            val c = Call(method, url, headers, body, contentType)
            calls.add(c)
            return handler(c)
        }
    }

    private fun svc(off: Boolean = false): Triple<ConnectionsService, ConnectionsStore, Pair<FakeHttp, MemoryConnectionsBackend>> {
        val backend = MemoryConnectionsBackend()
        val store = ConnectionsStore(backend, FakeCipher())
        val http = FakeHttp()
        val s = ConnectionsService(
            store = store,
            http = http,
            clock = { 1700000000000L },
            slackBase = "http://slack.local",
            teamsAuthBase = "http://ms.local/auth",
            graphBase = "http://graph.local",
            xBase = "http://x.local"
        )
        return Triple(s, store, http to backend)
    }

    @Test
    fun missingTokenAndBadTokenAndMissingScopeAreOnePlainLineAndNotSaved() = runBlocking {
        val (s, store, pair) = svc()
        val (http, backend) = pair
        val empty = s.saveSlack(Mode.NORMAL, "", "Acme")
        assertFalse(empty.ok)
        assertEquals(ConnectionRules.SLACK_TOKEN_MISSING, empty.line)
        assertTrue(http.calls.isEmpty())
        assertTrue(backend.snapshot().isEmpty())

        http.handler = { c -> if (c.url.contains("auth.test")) HttpResult(200, """{"ok":false,"error":"invalid_auth"}""") else HttpResult(200, """{"ok":true}""") }
        val bad = s.saveSlack(Mode.NORMAL, "xoxb-secret-bad", "Acme")
        assertFalse(bad.ok)
        assertEquals(ConnectionRules.SLACK_BAD_TOKEN, bad.line)
        assertFalse(store.load().slackToken.isNotEmpty())

        http.handler = { c ->
            if (c.url.contains("auth.test")) HttpResult(200, """{"ok":true,"team":"Acme","user":"rook","user_id":"U1"}""")
            else HttpResult(200, """{"ok":false,"error":"missing_scope","needed":"channels:read"}""")
        }
        val scope = s.saveSlack(Mode.NORMAL, "xoxb-scope", "Acme")
        assertFalse(scope.ok)
        assertEquals(ConnectionRules.SLACK_SCOPE, scope.line)
        assertFalse(store.load().slackToken.isNotEmpty())
        assertTrue(backend.snapshot().isEmpty())
    }

    @Test
    fun slackTokenIsEncryptedAtRestAndMaskedInState() = runBlocking {
        val (s, store, pair) = svc()
        val (http, backend) = pair
        val token = "xoxb-super-secret-token-12345"
        http.handler = { c ->
            if (c.url.contains("auth.test")) HttpResult(200, """{"ok":true,"team":"Acme","user":"rook","user_id":"U1"}""")
            else HttpResult(200, """{"ok":true,"channels":[]}""")
        }
        val r = s.saveSlack(Mode.NORMAL, token, "Acme")
        assertTrue(r.line, r.ok)
        assertFalse(backend.snapshot().values.any { it.contains(token) })
        val state = s.state(Mode.NORMAL).toString()
        assertFalse(state.contains(token))
        assertTrue(state.contains("Acme"))
        assertTrue(state.contains("2345"))
        assertEquals(token, store.load().slackToken)

        val tested = s.test(Mode.NORMAL, "slack")
        assertTrue(tested.ok)
        assertTrue(tested.line.contains("rook"))
        assertTrue(tested.line.contains("Acme"))
    }

    @Test
    fun slackSendShowsApprovalCardAndSendsOnlyAfterYes() = runBlocking {
        val (s, store, pair) = svc()
        val (http, _) = pair
        store.save(JSONObject().put("slackToken", "xoxb-team-token").put("slackWorkspace", "Acme Workspace"))
        http.handler = { c ->
            when {
                c.url.contains("conversations.list") -> HttpResult(200, """{"ok":true,"channels":[{"id":"C1","name":"general"}]}""")
                c.url.contains("chat.postMessage") -> HttpResult(200, """{"ok":true,"ts":"1700000000.1","channel":"C1"}""")
                else -> HttpResult(200, """{"ok":true}""")
            }
        }
        val text = "Hello team!\nLine two."
        var asked: ApprovalRequest? = null
        val no = s.runTool("slack_send", JSONObject().put("channel", "general").put("text", text), { req -> asked = req; false }, false)
        assertFalse(no.ok)
        assertNotNull(asked)
        assertEquals("slack_send", asked!!.tool)
        val cardSlack = asked!!.action + " " + asked!!.target
        assertTrue(cardSlack.contains("Acme Workspace"))
        assertTrue(cardSlack.contains("#general"))
        assertTrue(asked!!.detail.contains(text))
        assertEquals(0, http.calls.count { it.url.contains("chat.postMessage") })

        var askedYes: ApprovalRequest? = null
        val yes = s.runTool("slack_send", JSONObject().put("channel", "general").put("text", text), { req -> askedYes = req; true }, false)
        assertTrue(yes.text, yes.ok)
        assertNotNull(askedYes)
        val post = http.calls.filter { it.url.contains("chat.postMessage") }
        assertEquals(1, post.size)
        assertEquals("POST", post[0].method)
        val body = JSONObject(post[0].body.orEmpty())
        assertEquals("C1", body.getString("channel"))
        assertEquals(text, body.getString("text"))
    }

    @Test
    fun slackReadToolsUseRealShapes() = runBlocking {
        val (s, store, pair) = svc()
        val (http, _) = pair
        store.save(JSONObject().put("slackToken", "xoxb-token").put("slackWorkspace", "Acme"))
        http.handler = { c ->
            when {
                c.url.contains("conversations.history") -> HttpResult(200, """{"ok":true,"messages":[{"ts":"1700000001.000100","user":"U2","text":"Ship it"}]}""")
                c.url.contains("users.list") -> HttpResult(200, """{"ok":true,"members":[{"id":"U2","name":"ada","real_name":"Ada Lovelace"}]}""")
                c.url.contains("search.messages") -> HttpResult(200, """{"ok":true,"messages":{"matches":[{"channel_name":"general","username":"ada","text":"invoice ready","ts":"1700000001"}]}}""")
                else -> HttpResult(200, """{"ok":true,"channels":[{"id":"C1","name":"general"}]}""")
            }
        }
        val chans = s.runTool("slack_list_channels", JSONObject(), { _: ApprovalRequest -> null }, false)
        assertTrue(chans.text, chans.ok)
        assertTrue(chans.text.contains("general"))
        val read = s.runTool("slack_read_channel", JSONObject().put("channel", "general").put("limit", 5), { _: ApprovalRequest -> null }, false)
        assertTrue(read.text, read.ok)
        assertTrue(read.text.contains("Ship it"))
        val search = s.runTool("slack_search", JSONObject().put("query", "invoice").put("count", 5), { _: ApprovalRequest -> null }, false)
        assertTrue(search.text, search.ok)
        assertTrue(search.text.contains("invoice ready"))
    }

    @Test
    fun teamsDeviceFlowAndSendApproval() = runBlocking {
        val (s, store, pair) = svc()
        val (http, backend) = pair
        var polls = 0
        http.handler = { c ->
            when {
                c.url.endsWith("/devicecode") -> HttpResult(200, """{"device_code":"dev-123","user_code":"ABCD-EFGH","verification_uri":"https://microsoft.com/devicelogin","interval":5,"expires_in":900}""")
                c.url.endsWith("/token") -> {
                    polls++
                    if (polls == 1) HttpResult(400, """{"error":"authorization_pending"}""")
                    else HttpResult(200, """{"access_token":"ms-access-secret","refresh_token":"ms-refresh-secret","expires_in":3600}""")
                }
                c.url.endsWith("/me") -> HttpResult(200, """{"displayName":"Corbin J"}""")
                c.url.contains("/me/joinedTeams") -> HttpResult(200, """{"value":[{"id":"team1","displayName":"Engineering"}]}""")
                c.url.contains("/teams/team1/channels/ch1/messages") && c.method == "POST" -> HttpResult(201, """{"id":"msg1"}""")
                c.url.contains("/teams/team1/channels/ch1/messages") -> HttpResult(200, """{"value":[{"id":"m0","body":{"content":"Hello from Teams"},"from":{"user":{"displayName":"Ada"}}}]}""")
                c.url.contains("/teams/team1/channels") -> HttpResult(200, """{"value":[{"id":"ch1","displayName":"General"}]}""")
                c.url.contains("/me/chats") -> HttpResult(200, """{"value":[{"id":"chat1","chatType":"oneOnOne","members":[{"displayName":"Ada Lovelace"}]}]}""")
                else -> HttpResult(200, "{}")
            }
        }
        val start = s.teamsDeviceStart(Mode.NORMAL, "client-123")
        assertTrue(start.line, start.ok)
        val info = start.data!!
        assertEquals("ABCD-EFGH", info.optString("userCode"))
        assertTrue(start.line.contains("microsoft.com/devicelogin"))
        val p1 = s.teamsDevicePoll(Mode.NORMAL, "client-123", info.optString("deviceCode"))
        assertFalse(p1.ok)
        assertTrue(p1.pending)
        val p2 = s.teamsDevicePoll(Mode.NORMAL, "client-123", info.optString("deviceCode"))
        assertTrue(p2.line, p2.ok)
        assertTrue(s.state(Mode.NORMAL).getJSONObject("teams").getBoolean("connected"))
        assertEquals("Corbin J", store.load().teamsAccount)
        assertFalse(backend.snapshot().values.any { it.contains("ms-access-secret") })

        val text = "Standup moved to 9:30."
        var req: ApprovalRequest? = null
        val deny = s.runTool("teams_send", JSONObject().put("team", "Engineering").put("channel", "General").put("text", text), { r -> req = r; false }, false)
        assertFalse(deny.ok)
        assertNotNull(req)
        assertEquals("teams_send", req!!.tool)
        val cardTeams = req!!.action + " " + req!!.target
        assertTrue(cardTeams.contains("Corbin J"))
        assertTrue(cardTeams.contains("Engineering"))
        assertTrue(cardTeams.contains("#General"))
        assertTrue(req!!.detail.contains(text))
        assertEquals(0, http.calls.count { it.url.contains("/channels/ch1/messages") && it.method == "POST" })

        val yes = s.runTool("teams_send", JSONObject().put("team", "Engineering").put("channel", "General").put("text", text), { true }, false)
        assertTrue(yes.text, yes.ok)
        val post = http.calls.filter { it.url.contains("/channels/ch1/messages") && it.method == "POST" }
        assertEquals(1, post.size)
        assertEquals(text, JSONObject(post[0].body.orEmpty()).getJSONObject("body").getString("content"))
        val read = s.runTool("teams_read_channel", JSONObject().put("team", "Engineering").put("channel", "General"), { _: ApprovalRequest -> null }, false)
        assertTrue(read.text, read.ok)
        assertTrue(read.text.contains("Hello from Teams"))
    }

    @Test
    fun xConnectReadPostApprovalAndNoWriteLine() = runBlocking {
        val (s, store, pair) = svc()
        val (http, backend) = pair
        var writeStatus = 403
        http.handler = { c ->
            when {
                c.url.contains("/users/me") -> HttpResult(200, """{"data":{"id":"u1","username":"corbin","name":"Corbin"}}""")
                c.url.contains("/timelines/reverse_chronological") -> HttpResult(200, """{"data":[{"id":"p1","text":"Home post","author_id":"u2"}],"includes":{"users":[{"id":"u2","username":"ada"}]}}""")
                c.url.contains("/tweets/search/recent") -> HttpResult(200, """{"data":[{"id":"p2","text":"A search hit","author_id":"u2"}],"includes":{"users":[{"id":"u2","username":"ada"}]}}""")
                c.url.endsWith("/tweets") && c.method == "POST" -> if (writeStatus == 403) HttpResult(403, """{"title":"Forbidden","detail":"You currently have access to a subset of X API V2 endpoints."}""") else HttpResult(201, """{"data":{"id":"new1","text":"Hello X world"}}""")
                else -> HttpResult(200, "{}")
            }
        }
        val missing = s.runTool("x_post", JSONObject().put("text", "hi"), { true }, false)
        assertFalse(missing.ok)
        assertEquals(ConnectionRules.X_MISSING, missing.text)
        val saved = s.saveX(Mode.NORMAL, "ak-secret", "as-secret", "at-secret", "ats-secret")
        assertTrue(saved.line, saved.ok)
        assertTrue(s.state(Mode.NORMAL).getJSONObject("x").getBoolean("connected"))
        assertEquals("corbin", store.load().xHandle)
        for (secret in listOf("ak-secret", "as-secret", "at-secret", "ats-secret")) {
            assertFalse(backend.snapshot().values.any { it.contains(secret) })
        }
        val home = s.runTool("x_home_timeline", JSONObject().put("max", 5), { _: ApprovalRequest -> null }, false)
        assertTrue(home.text, home.ok)
        assertTrue(home.text.contains("@ada"))
        assertTrue(home.text.contains("Home post"))
        val search = s.runTool("x_search_posts", JSONObject().put("query", "rook").put("max", 10), { _: ApprovalRequest -> null }, false)
        assertTrue(search.text, search.ok)
        assertTrue(search.text.contains("A search hit"))

        val tooLong = s.runTool("x_post", JSONObject().put("text", "x".repeat(281)), { true }, false)
        assertFalse(tooLong.ok)
        assertTrue(tooLong.text.contains("280"))

        val text = "Hello X world"
        var req: ApprovalRequest? = null
        val deny = s.runTool("x_post", JSONObject().put("text", text), { r -> req = r; false }, false)
        assertFalse(deny.ok)
        assertNotNull(req)
        assertEquals("x_post", req!!.tool)
        val cardX = req!!.action + " " + req!!.target
        assertTrue(cardX.contains("@corbin"))
        assertTrue(req!!.detail.contains(text))
        assertTrue(req!!.detail.contains("13 / 280"))
        assertEquals(0, http.calls.count { it.url.endsWith("/tweets") && it.method == "POST" })

        writeStatus = 403
        val noWrite = s.runTool("x_post", JSONObject().put("text", text), { true }, false)
        assertFalse(noWrite.ok)
        assertEquals(ConnectionRules.X_WRITE, noWrite.text)

        writeStatus = 201
        http.calls.clear()
        val yes = s.runTool("x_post", JSONObject().put("text", text), { true }, false)
        assertTrue(yes.text, yes.ok)
        val post = http.calls.filter { it.url.endsWith("/tweets") && it.method == "POST" }
        assertEquals(1, post.size)
        assertEquals(text, JSONObject(post[0].body.orEmpty()).getString("text"))
        val auth = post[0].headers["Authorization"].orEmpty()
        assertTrue(auth.startsWith("OAuth "))
        assertTrue(auth.contains("oauth_signature="))
    }

    @Test
    fun abliteratedTurnsEverythingOffAndSavesNothing() = runBlocking {
        val (s, store, pair) = svc()
        val (http, backend) = pair
        http.handler = { error("must not make a request") }
        val state = s.state(Mode.ABLITERATED)
        assertTrue(state.optBoolean("off"))
        assertEquals(ConnectionRules.ABL_OFF, state.optString("line"))
        assertFalse(s.saveSlack(Mode.ABLITERATED, "xoxb-abc", "Acme").ok)
        assertFalse(s.saveX(Mode.ABLITERATED, "a", "b", "c", "d").ok)
        assertFalse(s.teamsDeviceStart(Mode.ABLITERATED, "client").ok)
        assertFalse(s.test(Mode.ABLITERATED, "slack").ok)
        val run = s.runTool("slack_send", JSONObject().put("channel", "general").put("text", "hi"), { true }, true)
        assertFalse(run.ok)
        assertEquals(ConnectionRules.ABL_SLACK, run.text)
        val xrun = s.runTool("x_post", JSONObject().put("text", "hi"), { true }, true)
        assertFalse(xrun.ok)
        assertEquals(ConnectionRules.ABL_X, xrun.text)
        assertTrue(backend.snapshot().isEmpty())
        assertTrue(store.load().slackToken.isEmpty())
        assertTrue(http.calls.isEmpty())
    }

    @Test
    fun wordingAndTriggerMentionAndLabelsAreWired() {
        val prompt = AgentPrompt.SYSTEM
        assertTrue(prompt.contains("slack_send"))
        assertTrue(prompt.contains("teams_send"))
        assertTrue(prompt.contains("x_post"))
        val abl = AgentPrompt.abliterated()
        assertTrue(abl.contains("Slack, Microsoft Teams and X are off"))
        assertTrue(ApprovalRules.needsApproval("slack_send"))
        assertTrue(ApprovalRules.needsApproval("teams_send"))
        assertTrue(ApprovalRules.needsApproval("x_post"))
        assertEquals("Send Slack message", ApprovalRules.label("slack_send"))
        assertEquals("Post on X", ApprovalRules.label("x_post"))
        assertEquals("medium", ApprovalInboxRules.riskFor("teams_send"))
        assertTrue(ApprovalRules.NOT_BUILT_LINE.contains("Notion"))
        assertFalse(ApprovalRules.NOT_BUILT_LINE.contains("Slack"))
        val n = EventTriggerRules.normalize(JSONObject().put("kind", "slack").put("channel", "general").put("event", "mention").put("prompt", "Tell me").put("botId", 1), 1L)
        assertEquals("mention", n.event)
        assertEquals(null, EventTriggerRules.validate(n))
        assertTrue(EventTriggerRules.defaultName("slack", event = "mention", channel = "general").contains("mention"))
        assertTrue(EventTriggerRules.fireLine("slack", channel = "general", event = "mention").contains("mentioned me"))
    }
}
