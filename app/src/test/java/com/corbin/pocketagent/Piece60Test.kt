package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class Piece60Test {
    private val shaAbc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"

    @Test
    fun versionCompareHandlesNewerEqualOlderAndTags() {
        assertTrue(Updater.isNewer("1.53.0", "1.52.0"))
        assertTrue(Updater.isNewer("1.52.1", "1.52.0"))
        assertFalse(Updater.isNewer("1.52.0", "1.52.0"))
        assertFalse(Updater.isNewer("1.51.9", "1.52.0"))
        assertFalse(Updater.isNewer("bad", "1.52.0"))
        assertEquals(listOf(1, 52, 0), Updater.parts("v1.52.0")!!.toList())
        assertEquals(Updater.releaseUrl("1.52.0"), "https://github.com/thatscorb98-create/rook/releases/tag/v1.52.0")
    }

    @Test
    fun checkUsesTheRookRepoAndReadsTheDigestFromTheAssetOrAssetApi() {
        val seen = mutableListOf<String>()
        val assetDigest = "sha256:$shaAbc"
        val direct = JSONArray().put(
            JSONObject()
                .put("tag_name", "v1.53.0").put("draft", false)
                .put("assets", JSONArray().put(JSONObject().put("id", 55).put("name", "pocket-agent.apk").put("size", 1234).put("browser_download_url", "https://example.test/pocket-agent.apk").put("digest", assetDigest)))
        ).toString()
        val http: (String) -> Pair<Int, String> = { url -> seen.add(url); 200 to direct }
        val r = Updater.checkForUpdate("1.52.0", "https://api.test", http)
        assertTrue(r is Updater.Check.Available)
        val rel = (r as Updater.Check.Available).release
        assertEquals("1.53.0", rel.version)
        assertEquals(shaAbc, rel.sha256)
        assertTrue(seen.single().startsWith("https://api.test/repos/thatscorb98-create/rook/releases?"))

        // No digest in the list: fetch the asset API.
        val noDigest = JSONArray().put(
            JSONObject().put("tag_name", "v1.53.0").put("assets", JSONArray().put(JSONObject().put("id", 77).put("name", "pocket-agent.apk").put("browser_download_url", "https://example.test/p.apk")))
        ).toString()
        val calls = mutableListOf<String>()
        val http2: (String) -> Pair<Int, String> = { url ->
            calls.add(url)
            if (url.endsWith("/releases/assets/77")) 200 to JSONObject().put("digest", assetDigest).toString()
            else 200 to noDigest
        }
        val r2 = Updater.checkForUpdate("1.52.0", "https://api.test/", http2)
        assertTrue(r2 is Updater.Check.Available)
        assertEquals(shaAbc, (r2 as Updater.Check.Available).release.sha256)
        assertEquals(2, calls.size)
        assertTrue(calls[1].endsWith("/repos/thatscorb98-create/rook/releases/assets/77"))

        // No digest anywhere: plain failure, never install unverified.
        val r3 = Updater.checkForUpdate("1.52.0", "https://api.test") { url ->
            if (url.endsWith("/releases/assets/77")) 200 to "{}"
            else 200 to noDigest
        }
        assertTrue(r3 is Updater.Check.Failed)
        assertTrue((r3 as Updater.Check.Failed).error.contains("sha256"))
    }

    @Test
    fun versionPickIgnoresDraftPrereleaseAndDesktopTagsAndUsesNewest() {
        val arr = JSONArray()
            .put(JSONObject().put("tag_name", "desktop-v9.9.9").put("assets", JSONArray()))
            .put(JSONObject().put("tag_name", "v1.60.0").put("draft", true))
            .put(JSONObject().put("tag_name", "v1.55.0").put("prerelease", true).put("assets", JSONArray().put(JSONObject().put("name", "pocket-agent.apk"))))
            .put(JSONObject().put("tag_name", "v1.53.0").put("assets", JSONArray().put(JSONObject().put("id", 9).put("name", "pocket-agent.apk").put("browser_download_url", "https://example.test/a.apk").put("digest", "sha256:$shaAbc"))))
            .put(JSONObject().put("tag_name", "v1.54.0").put("assets", JSONArray()))
            .put(JSONObject().put("tag_name", "v1.52.0").put("assets", JSONArray().put(JSONObject().put("name", "pocket-agent.apk"))))
        val r = Updater.pick(arr.toString(), "1.52.0")
        assertTrue(r is Updater.Check.Available)
        assertEquals("1.53.0", (r as Updater.Check.Available).release.version)
        assertTrue(Updater.pick(arr.toString(), "1.53.0") is Updater.Check.None)
    }

    @Test
    fun hashCheckAcceptsTheRightSha256AndRejectsAWrongOrMissingFile() {
        val dir = Files.createTempDirectory("p60-hash").toFile()
        try {
            val f = File(dir, "pocket-agent.apk")
            f.writeBytes("abc".toByteArray())
            assertEquals(shaAbc, Updater.sha256(f))
            assertTrue(Updater.verify(f, shaAbc))
            assertTrue(Updater.verify(f, "sha256:$shaAbc"))
            assertFalse(Updater.verify(f, "0".repeat(64)))
            assertFalse(Updater.verify(f, "sha256:not-a-hash"))
            val missing = File(dir, "missing.apk")
            assertFalse(Updater.verify(missing, shaAbc))
            assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", Updater.sha256(File(dir, "empty").apply { writeBytes(ByteArray(0)) }))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun throttleIsAtMostOnceEveryTenMinutesAndNeverWhileBusy() {
        val now = 1_000_000_000L
        assertTrue(UpdateRules.shouldCheck(now, 0L, 0L, busy = false, updateBusy = false))
        assertFalse(UpdateRules.shouldCheck(now, now - 60_000L, 0L, busy = false, updateBusy = false))
        // Returning after 30 seconds does not bypass the 10-minute throttle.
        assertFalse(UpdateRules.shouldCheck(now, now - 60_000L, now - 30_000L, busy = false, updateBusy = false))
        assertTrue(UpdateRules.shouldCheck(now, now - 10 * 60_000L, 0L, busy = false, updateBusy = false))
        assertFalse(UpdateRules.shouldCheck(now, now - 20 * 60_000L, 0L, busy = true, updateBusy = false))
        assertFalse(UpdateRules.shouldCheck(now, now - 20 * 60_000L, 0L, busy = false, updateBusy = true))
    }

    @Test
    fun skipCardAndPermissionWiringArePresent() {
        val root = listOf(File("src/main"), File("app/src/main"), File("repo46/app/src/main")).firstOrNull { it.exists() }!!
        val updater = File(root, "java/com/corbin/pocketagent/Updater.kt").readText()
        val main = File(root, "java/com/corbin/pocketagent/MainActivity.kt").readText()
        val layout = File(root, "res/layout/activity_main.xml").readText()
        assertTrue(updater.contains("thatscorb98-create/rook"))
        assertTrue(updater.contains("ACTION_MANAGE_UNKNOWN_APP_SOURCES"))
        assertTrue(updater.contains("expectedSha256"))
        assertTrue(main.contains("Allow installs"))
        assertTrue(main.contains("whatsNewRelease"))
        assertTrue(layout.contains("android:id=\"@+id/whatsNewRelease\""))
        assertTrue(UpdateRules.isSkipped("1.53.0", "1.53.0"))
        assertFalse(UpdateRules.isSkipped("1.54.0", "1.53.0"))
    }
}
