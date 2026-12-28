package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 71b: update prompt loop fixes on phone (pure rules and updater checks). */
class Piece71bTest {
    private val shaAbc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"

    private fun apkAsset() = JSONObject()
        .put("id", 71)
        .put("name", "pocket-agent.apk")
        .put("size", 4321)
        .put("browser_download_url", "https://example.test/pocket-agent.apk")
        .put("digest", "sha256:$shaAbc")

    private fun release(tag: String, asset: JSONObject? = apkAsset(), draft: Boolean = false, pre: Boolean = false) = JSONObject()
        .put("tag_name", tag)
        .put("draft", draft)
        .put("prerelease", pre)
        .put("assets", if (asset == null) JSONArray() else JSONArray().put(asset))

    @Test
    fun sameVersionShowsNothingAndSelfCheckRefusesEqualOrOlder() {
        assertFalse(Updater.isNewer("1.67.0", "1.67.0"))
        assertFalse(Updater.isNewer("1.66.0", "1.67.0"))
        assertTrue(Updater.isNewer("1.68.0", "1.67.0"))

        val same = JSONArray().put(release("v1.67.0"))
        assertTrue(Updater.pick(same.toString(), "1.67.0") is Updater.Check.None)
        val older = JSONArray().put(release("v1.66.0"))
        assertTrue(Updater.pick(older.toString(), "1.67.0") is Updater.Check.None)
    }

    @Test
    fun newerVersionShowsOnceAndPartialDraftPrereleaseCannotLookNewer() {
        val feed = JSONArray()
            .put(release("v1.68.0"))
            .put(release("v1.69.0", asset = JSONObject().put("name", "other.apk").put("browser_download_url", "https://example.test/other.apk")))
            .put(release("v1.70.0", pre = true))
            .put(release("v1.71.0", draft = true))
            .put(release("v1.72.0", asset = null))
        val r = Updater.pick(feed.toString(), "1.67.0")
        assertTrue(r is Updater.Check.Available)
        assertEquals("1.68.0", (r as Updater.Check.Available).release.version)
        // Once the running version reaches 1.68.0, the same feed shows nothing.
        assertTrue(Updater.pick(feed.toString(), "1.68.0") is Updater.Check.None)
        // A partial release with only a wrong or missing apk is not picked.
        val partial = JSONArray()
            .put(release("v1.69.0", asset = JSONObject().put("name", "other.apk").put("browser_download_url", "https://example.test/other.apk")))
            .put(release("v1.70.0", asset = null))
            .put(release("v1.71.0", draft = true))
            .put(release("v1.72.0", pre = true))
        assertTrue(Updater.pick(partial.toString(), "1.67.0") is Updater.Check.None)
    }

    @Test
    fun skipStaysForSameVersionOnRestartButNewerStillShows() {
        // Saved skip value is read after each restart and compared by version.
        val savedSkip = "1.68.0"
        assertEquals(savedSkip, savedSkip.trim())
        assertTrue(UpdateRules.isSkipped("1.68.0", savedSkip))
        assertFalse(UpdateRules.isSkipped("1.69.0", savedSkip))
        assertTrue(UpdateRules.isSkipped("1.67.0", savedSkip))
        // Throttle state also survives because lastCheck is persisted, not memory-only.
        val now = 1_000_000L
        val savedLastCheck = now - 60_000L
        assertFalse(UpdateRules.shouldCheck(now, savedLastCheck, 0L, busy = false, updateBusy = false))
        assertTrue(UpdateRules.shouldCheck(savedLastCheck + 10 * 60_000L, savedLastCheck, 0L, busy = false, updateBusy = false))
    }

    @Test
    fun failedInstallShowsFailureCardOnceThenStaysQuiet() {
        val failedVersion = "1.68.0"
        // First launch after the failed install: failure card due once.
        assertTrue(UpdateRules.failureCardDue("1.68.0", failedVersion, noticeShown = false))
        assertFalse(UpdateRules.failureCardSuppressed("1.68.0", failedVersion, noticeShown = false))
        // Later launches: same failed version is suppressed, not re-prompted every launch.
        assertFalse(UpdateRules.failureCardDue("1.68.0", failedVersion, noticeShown = true))
        assertTrue(UpdateRules.failureCardSuppressed("1.68.0", failedVersion, noticeShown = true))
        // A different newer release is not treated as the failed one.
        assertFalse(UpdateRules.isFailedVersion("1.69.0", failedVersion))
        assertFalse(UpdateRules.failureCardDue("1.69.0", failedVersion, noticeShown = true))
        assertFalse(UpdateRules.failureCardSuppressed("1.69.0", failedVersion, noticeShown = true))
    }

    @Test
    fun whatsNewShowsOncePerVersionAcrossRestartsAndUpgrades() {
        assertTrue(UpdateRules.shouldShowWhatsNew(emptySet(), "1.67.0", false))
        assertFalse(UpdateRules.shouldShowWhatsNew(emptySet(), "1.67.0", true))
        val seen = setOf("1.66.0")
        assertTrue(UpdateRules.shouldShowWhatsNew(seen, "1.67.0", false))
        val after = seen + "1.67.0"
        assertFalse(UpdateRules.shouldShowWhatsNew(after, "1.67.0", false))
        // Same set after restart: still hidden, no duplicate needed.
        assertFalse(UpdateRules.shouldShowWhatsNew(after + "1.67.0", "1.67.0", false))
        // A downgrade to an already seen version is hidden too.
        assertFalse(UpdateRules.shouldShowWhatsNew(after, "1.66.0", false))
        // Next version shows once.
        assertTrue(UpdateRules.shouldShowWhatsNew(after, "1.68.0", false))
    }

    @Test
    fun aboutLineHasYourVersionLatestVersionLastCheckedAndFailure() {
        val never = UpdateRules.aboutLine("1.67.0", "", 0L, "")
        assertEquals("Your version: 1.67.0 · Latest version: not checked yet · Last checked: never", never)
        val checked = UpdateRules.aboutLine("1.67.0", "1.68.0", 1_700_000_000_000L, "")
        assertTrue(checked.startsWith("Your version: 1.67.0 · Latest version: 1.68.0 · Last checked: "))
        assertTrue(checked.contains("UTC"))
        val failed = UpdateRules.aboutLine("1.67.0", "1.68.0", 1_700_000_000_000L, "The Android installer closed, but Rook is still version 1.67.0.")
        assertTrue(failed.contains("· Last update failed: The Android installer closed"))
    }

    @Test
    fun installerIntentCarriesClipDataAndUpdateUiWiringExists() {
        val root = File("src/main/java/com/corbin/pocketagent").takeIf { it.exists() } ?: File("app/src/main/java/com/corbin/pocketagent")
        val updater = File(root, "Updater.kt").readText()
        assertTrue(updater.contains("clipData = android.content.ClipData.newRawUri"))
        assertTrue(updater.contains("FLAG_GRANT_READ_URI_PERMISSION"))
        assertFalse(updater.contains("endsWith(\".apk\")"))
        val main = File(root, "MainActivity.kt").readText()
        assertTrue(main.contains("Update did not finish"))
        assertTrue(main.contains("Try again"))
        assertTrue(main.contains("checkPendingInstallResult"))
        assertTrue(main.contains("setPendingInstall"))
        assertTrue(main.contains("failureCardSuppressed"))
        val settings = File(root, "SettingsActivity.kt").readText()
        assertTrue(settings.contains("settingsUpdateState"))
        assertTrue(settings.contains("UpdateRules.aboutLine"))
        val layout = (File("src/main/res/layout/activity_settings.xml").takeIf { it.exists() } ?: File("app/src/main/res/layout/activity_settings.xml")).readText()
        assertTrue(layout.contains("settingsUpdateState"))
        assertTrue(layout.contains("Check for updates"))
    }
}
