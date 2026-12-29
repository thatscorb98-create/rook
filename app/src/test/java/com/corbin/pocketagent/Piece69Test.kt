package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Piece 69: video rules, documented provider shapes, honest missing-key and Abliterated lines. */
class Piece69Test {
    private fun tempDir(): File = Files.createTempDirectory("rook-p69").toFile()

    @Test
    fun wordingMatchesDesktopExactly() {
        assertEquals("no video provider set up", VideoRules.NO_PROVIDER)
        assertEquals("making the clip now, this takes a minute", VideoRules.PROGRESS)
        assertEquals("the clip is ready", VideoRules.DONE)
        assertEquals("this video provider key has no video access", VideoRules.REFUSED)
        assertTrue(VideoRules.ABL_OFF.startsWith("Abliterated mode"))
        assertEquals(VideoRules.ABL_OFF, VideoRules.cardLine("failed", VideoRules.ABL_OFF))
        assertEquals("5 seconds", VideoRules.lengthLine(5))
        assertEquals("16:9 · 720p", VideoRules.sizeFor(VideoRules.GEMINI))
        assertEquals("1280x720", VideoRules.sizeFor(VideoRules.OPENAI))
        assertEquals(8, VideoRules.maxSecondsFor(VideoRules.GEMINI))
        assertEquals(12, VideoRules.maxSecondsFor(VideoRules.OPENAI))
        assertEquals(5, VideoRules.planSeconds(VideoRules.GEMINI, 5))
        assertEquals(8, VideoRules.planSeconds(VideoRules.GEMINI, 30))
        assertEquals(5, VideoRules.planSeconds(VideoRules.GEMINI, 2))
        assertEquals(4, VideoRules.planSeconds(VideoRules.OPENAI, 5))
        assertEquals(8, VideoRules.planSeconds(VideoRules.OPENAI, 8))
        assertEquals(12, VideoRules.planSeconds(VideoRules.OPENAI, 12))
        assertEquals("Max 8 seconds · 1 clip at a time per bot", VideoRules.limitLine(VideoRules.GEMINI, 1))
        assertEquals("Max 12 seconds · 2 clips at a time per bot", VideoRules.limitLine(VideoRules.OPENAI, 2))
        assertEquals("Cost: not reported by provider", VideoRules.costLineFor(""))
        assertEquals("Cost: 0.50 USD", VideoRules.costFrom(JSONObject("{\"cost\":\"0.50 USD\"}")))
        assertEquals("Cost: 0.40", VideoRules.costFrom(JSONObject("{\"usage\":{\"cost\":0.40}}")))
        assertEquals("the clip failed", VideoRules.cardLine("failed", ""))
        assertEquals("line one line two", VideoRules.cardLine("failed", "line one\n line two"))
    }

    @Test
    fun geminiDocumentedPredictLongRunningShapeParses() {
        val submit = VideoRules.parseSubmitResponse(VideoRules.GEMINI, JSONObject("{\"name\":\"models/veo-2.0-generate-001/operations/abc\"}"))
        assertTrue(submit.ok)
        assertEquals("queued", submit.status)
        assertEquals("models/veo-2.0-generate-001/operations/abc", submit.operationId)
        val running = VideoRules.parsePollResponse(VideoRules.GEMINI, JSONObject("{\"name\":\"models/veo-2.0-generate-001/operations/abc\",\"done\":false,\"metadata\":{\"progressPercent\":50}}"))
        assertTrue(running.ok); assertFalse(running.done); assertEquals("running", running.status)
        val doneJson = JSONObject("{\"name\":\"models/veo-2.0-generate-001/operations/abc\",\"done\":true,\"response\":{\"generateVideoResponse\":{\"generatedSamples\":[{\"video\":{\"uri\":\"https://generativelanguage.googleapis.com/v1beta/files/abc:download?alt=media\"}}]}},\"cost\":\"0.50 USD\"}")
        val done = VideoRules.parsePollResponse(VideoRules.GEMINI, doneJson)
        assertTrue(done.ok); assertTrue(done.done); assertEquals("done", done.status)
        assertTrue(done.uri.contains("files/abc:download"))
        assertEquals("Cost: 0.50 USD", done.cost)
        val failed = VideoRules.parsePollResponse(VideoRules.GEMINI, JSONObject("{\"name\":\"op\",\"error\":{\"code\":403,\"message\":\"The caller does not have permission\"}}"))
        assertTrue(failed.failed)
        assertTrue(VideoRules.isRefusalText(failed.error))
        val noName = VideoRules.parseSubmitResponse(VideoRules.GEMINI, JSONObject("{}"))
        assertFalse(noName.ok)
    }

    @Test
    fun openAiDocumentedVideosShapeParsesIncludingFailure() {
        val submit = VideoRules.parseSubmitResponse(VideoRules.OPENAI, JSONObject("{\"id\":\"video_123\",\"object\":\"video\",\"status\":\"queued\",\"progress\":0,\"size\":\"1280x720\",\"seconds\":\"4\"}"))
        assertTrue(submit.ok); assertEquals("queued", submit.status); assertEquals("video_123", submit.operationId)
        val running = VideoRules.parsePollResponse(VideoRules.OPENAI, JSONObject("{\"id\":\"video_123\",\"status\":\"in_progress\",\"progress\":60}"))
        assertTrue(running.ok); assertFalse(running.done); assertEquals("running", running.status)
        val done = VideoRules.parsePollResponse(VideoRules.OPENAI, JSONObject("{\"id\":\"video_123\",\"status\":\"completed\",\"progress\":100}"))
        assertTrue(done.done); assertEquals("done", done.status)
        val failed = VideoRules.parsePollResponse(VideoRules.OPENAI, JSONObject("{\"id\":\"video_123\",\"status\":\"failed\",\"error\":{\"message\":\"prompt rejected\\nchange it\"}}"))
        assertTrue(failed.failed); assertEquals("prompt rejected change it", failed.error)
        val bad = VideoRules.parsePollResponse(VideoRules.OPENAI, JSONObject("{\"id\":\"video_123\",\"status\":\"weird\"}"))
        assertFalse(bad.ok)
    }

    @Test
    fun videoBytesAndRefusalChecksAreReal() {
        val mp4 = byteArrayOf(0, 0, 0, 0x18, 'f'.code.toByte(), 't'.code.toByte(), 'y'.code.toByte(), 'p'.code.toByte()) + ByteArray(20)
        val webm = byteArrayOf(0x1a, 0x45, 0xdf.toByte(), 0xa3.toByte()) + ByteArray(20)
        assertTrue(VideoRules.looksLikeVideo(mp4, "video/mp4"))
        assertTrue(VideoRules.looksLikeVideo(webm, ""))
        assertFalse(VideoRules.looksLikeVideo("<html>not video</html>".toByteArray(), "text/html"))
        assertFalse(VideoRules.looksLikeVideo(ByteArray(0), ""))
        assertTrue(VideoRules.isRefusalStatus(401)); assertTrue(VideoRules.isRefusalStatus(403)); assertFalse(VideoRules.isRefusalStatus(500))
        assertTrue(VideoRules.isRefusalText("This API key has no video access"))
        assertTrue(VideoRules.isRefusalText("not authorized to use video"))
        assertFalse(VideoRules.isRefusalText("server busy"))
        assertEquals("5 seconds · 16:9 · 720p · Google Gemini / Veo · 2.0 KB", VideoRules.videoMetaLine(5, "16:9 · 720p", VideoRules.GEMINI, 2048))
    }

    @Test
    fun makeVideoToolHonestWhenMissingKeyAndUsesCallbackWhenSet() = runBlocking {
        val files = FileStore(File(tempDir(), "docs"), File(tempDir(), "tmp")) { false }
        val memory = MemoryService(InMemoryBackend())
        val plain = ToolRunner(memory = memory, files = files)
        val missing = plain.run(ToolCall("make_video", JSONObject("{\"prompt\":\"a neon highway at night\",\"seconds\":5}")))
        assertFalse(missing.ok)
        assertEquals("no video provider set up", missing.text)
        var gotPrompt = ""; var gotSeconds = 0; var gotSource = ""
        val tools = ToolRunner(
            memory = memory, files = files,
            videoStart = { p, s, src ->
                gotPrompt = p; gotSeconds = s; gotSource = src
                VideoStartResult(true, "video", VideoRules.PROGRESS, VideoRules.PROGRESS, "{}", 7L)
            }
        )
        val ok = tools.run(ToolCall("make_video", JSONObject("{\"prompt\":\"turn that picture into a video\",\"seconds\":5,\"source\":\"pic.jpg\"}")))
        assertTrue(ok.ok)
        assertEquals("making the clip now, this takes a minute", ok.text)
        assertEquals("turn that picture into a video", gotPrompt)
        assertEquals(5, gotSeconds)
        assertEquals("pic.jpg", gotSource)
        val empty = tools.run(ToolCall("make_video", JSONObject("{}")))
        assertFalse(empty.ok)
        assertTrue(empty.text.contains("needs a prompt"))
    }

    @Test
    fun phoneStorageAndUiWiringCarryVideoJobFields() {
        val root = File("src/main/java/com/corbin/pocketagent")
        val db = File(root, "MemoryDb.kt").readText()
        assertTrue(db.contains("private const val VERSION = 36"))
        assertTrue(db.contains("video_json"))
        assertTrue(db.contains("kind TEXT NOT NULL DEFAULT 'run'"))
        assertTrue(db.contains("addVideoRun"))
        assertTrue(db.contains("activeVideoRuns"))
        val lib = File(root, "Bots.kt").readText()
        assertTrue(lib.contains("const val VIDEO = \"video\""))
        val video = File(root, "Video.kt").readText()
        assertTrue(video.contains("predictLongRunning"))
        assertTrue(video.contains("/videos"))
        assertTrue(video.contains("VideoPollWorker"))
        assertTrue(video.contains("vault_meta"))
        val settings = File(root, "SettingsActivity.kt").readText()
        assertTrue(settings.contains("addVideoSection"))
        assertTrue(settings.contains("Save video settings"))
        val adapter = File(root, "ChatAdapter.kt").readText()
        assertTrue(adapter.contains("UiItem.VideoCard"))
        assertTrue(adapter.contains("R.id.videoSave"))
        assertTrue(adapter.contains("R.id.videoOpenSettings"))
        val layout = File("src/main/res/layout/item_video_card.xml").readText()
        assertTrue(layout.contains("Save to Library"))
        assertTrue(layout.contains("Open Video Settings"))
        val prompt = File(root, "Agent.kt").readText()
        assertTrue(prompt.contains("make_video"))
        val notes = ReleaseNotes.notes("1.62.0").joinToString(" ")
        assertTrue(notes.contains("1.62.0"))
        assertTrue(notes.contains("video provider"))
        val gradle = File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 105"))
        assertTrue(gradle.contains("versionName = \"1.80.0\""))
    }
}
