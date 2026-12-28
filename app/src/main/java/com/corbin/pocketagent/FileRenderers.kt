package com.corbin.pocketagent

import org.w3c.dom.Element
import org.xml.sax.InputSource
import java.io.ByteArrayInputStream
import java.io.StringReader
import java.util.zip.ZipInputStream
import javax.xml.parsers.DocumentBuilderFactory

enum class MdKind { H1, H2, H3, PARAGRAPH, BULLET, NUMBERED, CODE, QUOTE, TABLE }

data class MdSpan(
    val text: String,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val code: Boolean = false,
    val linkUrl: String? = null
)

data class MdBlock(val kind: MdKind, val spans: List<MdSpan>, val ordinal: Int = 0, val rows: List<List<String>> = emptyList())

/** Lightweight Markdown reader for the in-app viewer. Pure Kotlin, so tests can check it. */
object MarkdownViewer {
    private val numbered = Regex("^(\\d+)[.)]\\s+(.*)$")

    private fun isTableSeparator(line: String): Boolean {
        val t = line.trim()
        if (!t.contains('-') || !t.contains('|')) return false
        val parts = t.trim('|').split('|').map { it.trim() }
        if (parts.size < 2) return false
        return parts.all { Regex("^:?-{3,}:?$").matches(it) }
    }

    private fun splitTableRow(line: String): List<String> {
        val t = line.trim().removePrefix("|").removeSuffix("|")
        val out = mutableListOf<String>()
        val cur = StringBuilder()
        var escaped = false
        for (ch in t) {
            if (escaped) { cur.append(ch); escaped = false; continue }
            if (ch == '\\') { escaped = true; continue }
            if (ch == '|') { out.add(cur.toString().trim()); cur.setLength(0); continue }
            cur.append(ch)
        }
        out.add(cur.toString().trim())
        return out
    }

    private fun isTableStart(lines: List<String>, i: Int): Boolean =
        i + 1 < lines.size && lines[i].contains('|') && isTableSeparator(lines[i + 1])

    fun parse(content: String): List<MdBlock> {
        val lines = content.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        val out = mutableListOf<MdBlock>()
        var paragraph = StringBuilder()
        var code: StringBuilder? = null

        fun flushParagraph() {
            val text = paragraph.toString().trim()
            if (text.isNotEmpty()) out.add(MdBlock(MdKind.PARAGRAPH, inline(text)))
            paragraph = StringBuilder()
        }

        var i = 0
        while (i < lines.size) {
            val raw = lines[i]
            val trimmed = raw.trim()
            val inCode = code != null
            if (inCode) {
                if (trimmed.startsWith("```")) {
                    out.add(MdBlock(MdKind.CODE, listOf(MdSpan(code.toString().trimEnd('\n')))))
                    code = null
                } else {
                    code!!.append(raw).append('\n')
                }
                i++
                continue
            }
            when {
                trimmed.startsWith("```") -> {
                    flushParagraph()
                    code = StringBuilder()
                    i++
                }
                trimmed.isEmpty() -> {
                    flushParagraph()
                    i++
                }
                isTableStart(lines, i) -> {
                    flushParagraph()
                    val header = splitTableRow(lines[i])
                    val rows = mutableListOf<List<String>>()
                    var j = i + 2
                    while (j < lines.size) {
                        val rowLine = lines[j]
                        if (rowLine.trim().isEmpty() || !rowLine.contains('|') || isTableSeparator(rowLine)) break
                        rows.add(splitTableRow(rowLine))
                        j++
                    }
                    val width = maxOf(header.size, rows.maxOfOrNull { it.size } ?: 0)
                    val paddedHeader = header + List(width - header.size) { "" }
                    val paddedRows = rows.map { r -> r + List(width - r.size) { "" } }
                    out.add(MdBlock(MdKind.TABLE, emptyList(), rows = listOf(paddedHeader) + paddedRows))
                    i = j
                }
                trimmed.startsWith("# ") -> {
                    flushParagraph()
                    out.add(MdBlock(MdKind.H1, inline(trimmed.removePrefix("# ").trim())))
                    i++
                }
                trimmed.startsWith("## ") -> {
                    flushParagraph()
                    out.add(MdBlock(MdKind.H2, inline(trimmed.removePrefix("## ").trim())))
                    i++
                }
                trimmed.startsWith("### ") || trimmed.startsWith("#### ") -> {
                    flushParagraph()
                    out.add(MdBlock(MdKind.H3, inline(trimmed.substringAfter("#").trimStart('#').trim())))
                    i++
                }
                trimmed.startsWith("- ") || trimmed.startsWith("* ") || trimmed.startsWith("+ ") -> {
                    flushParagraph()
                    out.add(MdBlock(MdKind.BULLET, inline(trimmed.substring(2).trim())))
                    i++
                }
                numbered.matches(trimmed) -> {
                    flushParagraph()
                    val m = numbered.matchEntire(trimmed)!!
                    out.add(MdBlock(MdKind.NUMBERED, inline(m.groupValues[2].trim()), m.groupValues[1].toIntOrNull() ?: 1))
                    i++
                }
                trimmed.startsWith("> ") -> {
                    flushParagraph()
                    out.add(MdBlock(MdKind.QUOTE, inline(trimmed.removePrefix("> ").trim())))
                    i++
                }
                else -> {
                    if (paragraph.isNotEmpty()) paragraph.append(' ')
                    paragraph.append(trimmed)
                    i++
                }
            }
        }
        if (code != null) out.add(MdBlock(MdKind.CODE, listOf(MdSpan(code.toString().trimEnd('\n')))))
        flushParagraph()
        return out
    }

    fun hasTable(content: String): Boolean = parse(content).any { it.kind == MdKind.TABLE }

    fun hasMarkdown(content: String): Boolean = parse(content).any { it.kind != MdKind.PARAGRAPH }

    /** Splits inline **bold**, *italic*, `code` and [label](url) into spans. */
    fun inline(line: String): List<MdSpan> {
        val out = mutableListOf<MdSpan>()
        val plain = StringBuilder()
        var i = 0
        // An odd number of ** markers means the first one is literal, not bold.
        var skipBoldAt = -1
        val first = line.indexOf("**")
        if (first >= 0) {
            var count = 0
            var p = first
            while (p >= 0) {
                count++
                p = line.indexOf("**", p + 2)
            }
            if (count % 2 == 1) skipBoldAt = first
        }
        fun flush() {
            if (plain.isNotEmpty()) {
                out.add(MdSpan(plain.toString()))
                plain.setLength(0)
            }
        }
        while (i < line.length) {
            if (line.startsWith("**", i)) {
                if (i == skipBoldAt) {
                    plain.append("**")
                    i += 2
                    continue
                }
                val end = line.indexOf("**", i + 2)
                if (end > i + 2) {
                    flush()
                    out.add(MdSpan(line.substring(i + 2, end), bold = true))
                    i = end + 2
                    continue
                }
            }
            if (line.startsWith("`", i)) {
                val end = line.indexOf('`', i + 1)
                if (end > i + 1) {
                    flush()
                    out.add(MdSpan(line.substring(i + 1, end), code = true))
                    i = end + 1
                    continue
                }
            }
            if (line.startsWith("[", i)) {
                val close = line.indexOf("](", i + 1)
                if (close > i + 1) {
                    val end = line.indexOf(')', close + 2)
                    if (end > close + 2) {
                        val label = line.substring(i + 1, close)
                        val url = line.substring(close + 2, end).trim()
                        if (url.startsWith("http://") || url.startsWith("https://")) {
                            flush()
                            out.add(MdSpan(label, linkUrl = url))
                            i = end + 1
                            continue
                        }
                    }
                }
            }
            if (line[i] == '*' || line[i] == '_') {
                val marker = line[i]
                val end = line.indexOf(marker, i + 1)
                if (end > i + 1 && !line[i + 1].isWhitespace()) {
                    flush()
                    out.add(MdSpan(line.substring(i + 1, end), italic = true))
                    i = end + 1
                    continue
                }
            }
            plain.append(line[i])
            i++
        }
        flush()
        return out
    }
}

enum class DocxKind { TITLE, HEADING, LIST, PARAGRAPH }

data class DocxRun(val text: String, val bold: Boolean = false)
data class DocxBlock(val kind: DocxKind, val runs: List<DocxRun>)

/** Unzips word/document.xml inside the app and reads headings, paragraphs, lists and bold runs. */
object DocxReader {
    private const val W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"

    fun parse(bytes: ByteArray): List<DocxBlock> {
        var xml: String? = null
        ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.name == "word/document.xml") {
                    xml = zip.readBytes().toString(Charsets.UTF_8)
                    break
                }
                zip.closeEntry()
            }
        }
        val document = xml ?: throw IllegalArgumentException("This DOCX file has no word/document.xml part.")
        return parseXml(document)
    }

    fun parseXml(xml: String): List<DocxBlock> {
        val factory = DocumentBuilderFactory.newInstance()
        factory.isNamespaceAware = true
        runCatching { factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true) }
        runCatching { factory.setFeature("http://xml.org/sax/features/external-general-entities", false) }
        runCatching { factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false) }
        factory.isExpandEntityReferences = false
        val doc = factory.newDocumentBuilder().parse(InputSource(StringReader(xml)))
        val bodies = doc.getElementsByTagNameNS(W_NS, "body")
        val body = bodies.item(0) as? Element ?: return emptyList()
        val out = mutableListOf<DocxBlock>()
        val children = body.childNodes
        for (i in 0 until children.length) {
            val node = children.item(i)
            if (node !is Element || node.localName != "p") continue
            val p = node
            val pPr = directChild(p, "pPr")
            val style = pPr?.let { directChild(it, "pStyle") }?.getAttributeNS(W_NS, "val").orEmpty()
            val hasNumbering = pPr?.let { directChild(it, "numPr") } != null
            val runs = mutableListOf<DocxRun>()
            val runNodes = p.childNodes
            for (j in 0 until runNodes.length) {
                val rn = runNodes.item(j)
                if (rn !is Element || rn.localName != "r") continue
                val rPr = directChild(rn, "rPr")
                val b = rPr?.let { directChild(it, "b") }
                val bold = b != null && b.getAttributeNS(W_NS, "val") !in listOf("0", "false", "off")
                val sb = StringBuilder()
                val parts = rn.childNodes
                for (k in 0 until parts.length) {
                    val part = parts.item(k)
                    if (part !is Element) continue
                    when (part.localName) {
                        "t" -> sb.append(part.textContent)
                        "br" -> sb.append('\n')
                        "tab" -> sb.append('\t')
                    }
                }
                if (sb.isNotEmpty()) {
                    val last = runs.lastOrNull()
                    if (last != null && last.bold == bold) {
                        runs[runs.lastIndex] = DocxRun(last.text + sb.toString(), bold)
                    } else {
                        runs.add(DocxRun(sb.toString(), bold))
                    }
                }
            }
            if (runs.joinToString("") { it.text }.isBlank()) continue
            val lower = style.lowercase()
            val kind = when {
                lower == "title" -> DocxKind.TITLE
                lower.startsWith("heading") -> DocxKind.HEADING
                lower.startsWith("list") || hasNumbering -> DocxKind.LIST
                else -> DocxKind.PARAGRAPH
            }
            out.add(DocxBlock(kind, runs))
        }
        return out
    }

    private fun directChild(parent: Element, localName: String): Element? {
        val nodes = parent.childNodes
        for (i in 0 until nodes.length) {
            val n = nodes.item(i)
            if (n is Element && n.localName == localName) return n
        }
        return null
    }
}
