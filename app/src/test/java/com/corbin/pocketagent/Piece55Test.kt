package com.corbin.pocketagent

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class Piece55Test {
    private fun call(name: String, args: String = "{}") = ToolCall(name, JSONObject(args))

    @Test
    fun namedToolsGetExactPlainOneLineWording() {
        assertEquals(
            "Searching the web for small auto repair shops in Cleveland",
            StepRules.label(call("web_search", """{"query":"small auto repair shops in Cleveland"}"""))
        )
        assertEquals(
            "Opening clevelandauto.com",
            StepRules.label(call("open_url", """{"url":"https://www.clevelandauto.com"}"""))
        )
        assertEquals(
            "Writing the file cleveland-auto-shops-dossier.md",
            StepRules.label(call("make_file", """{"name":"cleveland-auto-shops-dossier.md"}"""))
        )
        assertEquals(
            "Running check the websites",
            StepRules.label(call("run_command", """{"description":"check the websites"}"""))
        )
        assertEquals(
            "Running npm test",
            StepRules.label(call("run_command", """{"command":"npm test"}"""))
        )
        assertEquals(
            "Asking Helper 2 to check the websites",
            StepRules.label(call("spawn_agent", """{"name":"Helper 2","brief":"check the websites"}"""))
        )
        assertEquals("Asking Helper 2 to check the websites", StepRules.helperLabel("helper2", "check the websites"))
    }

    @Test
    fun unknownToolStillGetsOnePlainLineWithoutRawJson() {
        val line = StepRules.label(call("mystery_tool", """{"secret":123}"""))
        assertEquals("Working on mystery_tool", line)
        assertFalse(line.contains("{"))
        assertFalse(line.contains("secret"))
        assertTrue(line.isNotBlank())
        for (args in listOf(
            """{"query":"shops"}""", """{"url":"https://x.com"}""", """{"name":"a.md"}""",
            """{"name":"Helper 2","brief":"check the websites"}"""
        )) {
            val tools = listOf("web_search", "open_url", "make_file", "spawn_agent")
            for (tool in tools) {
                val l = StepRules.label(call(tool, args))
                assertFalse(l.contains("{"))
                assertFalse(l.contains("\"args\""))
            }
        }
    }

    @Test
    fun thinkingIsShortPlainTextAndNeverRawJson() {
        assertEquals("I need the shop address", StepRules.thinkingLine("I need the shop address"))
        assertEquals("Check each shop site", StepRules.thinkingLine("""{"thinking":"Check each shop site"}"""))
        assertEquals("", StepRules.thinkingLine("""{"why":"hidden"}"""))
        assertTrue(StepRules.thinkingLine("word ".repeat(60)).length <= 90)
    }

    @Test
    fun failedStepShowsAShortReasonAndJsonOutputGetsSummaryWithRawKept() {
        val reason = StepRules.resultLine("open_url", false, "Error: HTTP 404 from the shop site")
        assertTrue(reason.contains("HTTP 404"))
        val raw = """{"ok":true,"items":[{"name":"A"},{"name":"B"}]}"""
        assertTrue(StepRules.isJsonText(raw))
        val summary = StepRules.resultLine("mystery_tool", true, raw)
        assertEquals("Found 2 items.", summary)
        assertFalse(summary.contains("{"))
        assertEquals("Got a JSON list with 3 items.", StepRules.jsonSummary("""[{"a":1},{"a":2},{"a":3}]"""))
        assertEquals("Got a JSON object with 2 fields.", StepRules.jsonSummary("""{"a":1,"b":2}"""))
        assertFalse(StepRules.isJsonText("plain text"))
    }

    @Test
    fun markdownTableParsesAsTableAndRawTextStillMatches() {
        val raw = listOf(
            "# Shop list",
            "",
            "| Shop | Phone | Notes |",
            "| --- | --- | --- |",
            "| Alpha Auto | (216) 555-0100 | Long note that wraps inside the card on a phone screen without leaving the card |",
            "| Beta Repair | (216) 555-0199 | Short note |",
            "",
            "- first bullet",
            "1. first step"
        ).joinToString("\n")
        assertTrue(MarkdownViewer.hasMarkdown(raw))
        assertTrue(MarkdownViewer.hasTable(raw))
        val blocks = MarkdownViewer.parse(raw)
        assertEquals(MdKind.H1, blocks[0].kind)
        val table = blocks.first { it.kind == MdKind.TABLE }
        assertEquals(listOf("Shop", "Phone", "Notes"), table.rows[0])
        assertEquals(3, table.rows.size)
        assertEquals("Alpha Auto", table.rows[1][0])
        assertTrue(table.rows[1][2].contains("wraps inside the card"))
        assertTrue(blocks.any { it.kind == MdKind.BULLET })
        assertTrue(blocks.any { it.kind == MdKind.NUMBERED })
        // Show raw must get the exact source text; rendering never edits it.
        assertEquals("| Shop | Phone | Notes |", raw.lines()[2])
        assertEquals("Shop|Phone|Notes", table.rows[0].joinToString("|"))
    }

    @Test
    fun plainTextStaysPlainAndFileCardsWorkForTextAndNonText() {
        assertFalse(MarkdownViewer.hasMarkdown("Hello, here is a plain answer with no table."))
        assertTrue(MarkdownViewer.hasMarkdown("## Heading\nText"))

        val dir: File = Files.createTempDirectory("piece55").toFile()
        val md = File(dir, "cleveland-auto-shops-dossier.md").apply { writeText("# Shops\n| Shop | Phone |\n| --- | --- |\n| Alpha | 555 |") }
        val pm = MediaRules.previewFor(md)
        assertEquals("Markdown document", pm.kind)
        assertTrue(pm.size.isNotBlank())
        assertTrue(pm.preview.isBlank()) // the file body is not pasted on the card
        assertFalse(FileViewerRules.tooBigToFormat(md.name, md.length()))

        val png = File(dir, "shop-photo.png").apply { writeBytes(byteArrayOf(1, 2, 3, 4)) }
        val pp = MediaRules.previewFor(png)
        assertEquals("Image", pp.kind)
        assertEquals("4 bytes", pp.size)
        assertTrue(pp.preview.isBlank())

        val txt = File(dir, "notes.txt").apply { writeText("plain notes") }
        val pt = MediaRules.previewFor(txt)
        assertEquals("Text file", pt.kind)
        assertTrue(pt.size.isNotBlank())

        val huge = File(dir, "huge.md")
        assertTrue(FileViewerRules.tooBigToFormat(huge.name, FileViewerRules.MAX_FORMAT_BYTES + 1L))
        assertFalse(FileViewerRules.tooBigToFormat("photo.png", FileViewerRules.MAX_FORMAT_BYTES + 1L))
        assertTrue(FileViewerRules.infoText("notes.txt", 12, 0L).contains("Type: TXT"))
        dir.deleteRecursively()
    }
}
