package com.corbin.pocketagent

import java.io.ByteArrayOutputStream
import java.util.zip.Inflater

/**
 * Piece 65: local PDF text-layer reader for the phone. No Android classes.
 * Reads real text from PDF content streams (uncompressed or FlateDecode) and
 * tells the caller when a PDF has no text layer (for example a scanned PDF).
 */
object PdfText {
    data class Result(val pageCount: Int, val pages: List<String>)

    fun pageCount(bytes: ByteArray): Int {
        return try {
            val raw = String(bytes, Charsets.ISO_8859_1)
            val direct = Regex("/Type\\s*/Page(?![A-Za-z])").findAll(raw).count()
            if (direct > 0) return direct
            val counts = Regex("/Count\\s+(\\d+)").findAll(raw).mapNotNull { it.groupValues[1].toIntOrNull() }
            counts.maxOrNull() ?: 0
        } catch (e: Exception) {
            0
        }
    }

    fun extract(bytes: ByteArray): Result {
        val total = pageCount(bytes)
        return try {
            val streams = contentStreams(bytes)
            val pages = ArrayList<String>()
            for (i in 0 until total) {
                val text = if (i < streams.size) textFromContent(streams[i]) else ""
                pages.add(text.trim())
            }
            Result(total, pages)
        } catch (e: Exception) {
            Result(total, List(total) { "" })
        }
    }

    fun extractText(bytes: ByteArray): String = try {
        extract(bytes).pages.filter { it.isNotBlank() }.joinToString("\n\n").trim()
    } catch (e: Exception) {
        ""
    }

    fun looksScanned(bytes: ByteArray): Boolean {
        val res = extract(bytes)
        return res.pageCount > 0 && res.pages.all { it.isBlank() }
    }

    /** Plain Rook voice summary for a PDF, with page count and what was really read. */
    fun pageSummary(
        pageCount: Int,
        readPages: List<Int>,
        unreadablePages: List<Int>,
        scanned: Boolean,
        lookedAtPictures: Boolean
    ): String {
        val pc = pageCount.coerceAtLeast(0)
        val pagesWord = if (pc == 1) "page" else "pages"
        if (scanned) {
            return if (lookedAtPictures) {
                "that pdf is $pc $pagesWord, i couldn't read the text layer, so i looked at the page pictures"
            } else {
                val have = if (pc == 1) "the page has" else "the pages have"
                val it = if (pc == 1) "it" else "them"
                "that pdf is $pc $pagesWord, but $have no text layer so i could not read $it."
            }
        }
        val read = readPages.size
        if (pc > 0 && unreadablePages.isEmpty() && read >= pc) {
            return if (pc == 1) "that pdf is 1 page, i read all of it" else "that pdf is $pc $pagesWord, i read all of them"
        }
        val what = when {
            read <= 0 -> "i couldn't read any of them"
            pc == 1 -> "i read all of it"
            else -> "i read $read of them"
        }
        val bad = unreadablePages.distinct().sorted()
        if (bad.isEmpty()) {
            return "that pdf is $pc $pagesWord, $what."
        }
        return "that pdf is $pc $pagesWord, $what. ${pageListLine(bad)}."
    }

    private fun pageListLine(pages: List<Int>): String {
        val nums = pages.map { it.toString() }
        val list = when (nums.size) {
            0 -> ""
            1 -> nums[0]
            2 -> "${nums[0]} and ${nums[1]}"
            else -> nums.dropLast(1).joinToString(", ") + " and " + nums.last()
        }
        val word = if (pages.size == 1) "page" else "pages"
        val tail = if (pages.size == 1) "could not be read" else "could not be read"
        return "$word $list $tail"
    }

    // ---- stream scanning ----

    private fun contentStreams(bytes: ByteArray): List<String> {
        val raw = String(bytes, Charsets.ISO_8859_1)
        val out = ArrayList<String>()
        var from = 0
        val streamRe = Regex("stream(\\r\\n|\\n|\\r)")
        while (from < raw.length) {
            val m = streamRe.find(raw, from) ?: break
            val dataStart = m.range.last + 1
            val end = raw.indexOf("endstream", dataStart)
            if (end < 0) break
            from = end + "endstream".length
            val streamStart = m.range.first
            val dictStart = raw.lastIndexOf("<<", streamStart)
            val dict = if (dictStart >= 0 && dictStart < streamStart) raw.substring(dictStart, streamStart) else raw.substring(maxOf(0, streamStart - 300), streamStart)
            if (Regex("/Subtype\\s*/Image").containsMatchIn(dict)) continue
            if (Regex("/Length1\\b|/Type\\s*/(Metadata|ObjStm|XRef|EmbeddedFile)").containsMatchIn(dict)) continue
            if (Regex("/Subtype\\b").containsMatchIn(dict)) continue
            var dataEnd = end
            while (dataEnd > dataStart && (raw[dataEnd - 1] == '\n' || raw[dataEnd - 1] == '\r')) dataEnd--
            val data = raw.substring(dataStart, dataEnd).toByteArray(Charsets.ISO_8859_1)
            val decoded: ByteArray = when {
                Regex("/FlateDecode").containsMatchIn(dict) -> inflate(data) ?: continue
                Regex("/Filter\\b").containsMatchIn(dict) -> continue
                else -> data
            }
            val text = String(decoded, Charsets.ISO_8859_1)
            // Keep only streams that look like page content (text or drawing operators), so metadata
            // streams do not shift page alignment.
            if (looksLikeContent(text)) out.add(text)
        }
        return out
    }

    private fun looksLikeContent(text: String): Boolean {
        if (text.isBlank()) return false
        return Regex("\\b(BT|ET|Tj|TJ|Td|TD|T\\*|Tm|Do|rg|RG|cm|q|Q|'|\")\\b").containsMatchIn(text) ||
            Regex("(^|\\s)(BT|ET|Tj|TJ|Td|TD|Tm|Do|rg|RG|cm|q|Q)\\s").containsMatchIn(text)
    }

    private fun inflate(data: ByteArray): ByteArray? {
        var attempt = data
        for (i in 0..3) {
            try {
                val inf = Inflater()
                inf.setInput(attempt)
                val out = ByteArrayOutputStream()
                val buf = ByteArray(4096)
                var guard = 0
                while (!inf.finished() && guard < 100000) {
                    val n = inf.inflate(buf)
                    if (n > 0) out.write(buf, 0, n)
                    else if (inf.needsInput() || inf.needsDictionary()) break
                    guard++
                }
                inf.end()
                if (out.size() > 0 || inf.finished()) return out.toByteArray()
            } catch (e: Exception) {
                // try again without leading whitespace/bytes
            }
            if (i == 3) break
            attempt = if (attempt.isNotEmpty()) attempt.copyOfRange(1, attempt.size) else attempt
        }
        return null
    }

    // ---- content text operators ----

    private sealed class Item {
        data class Text(val value: String) : Item()
        data class Num(val value: Double) : Item()
        data class ArrayItem(val items: List<Item>) : Item()
    }

    private fun textFromContent(content: String): String {
        val sb = StringBuilder()
        val pending = ArrayList<Item>()
        var i = 0
        val n = content.length
        fun appendText(t: String) {
            if (t.isEmpty()) return
            if (sb.isNotEmpty()) {
                val last = sb[sb.length - 1]
                if (last != '\n' && last != ' ' && t[0] != '\n' && t[0] != ' ' && last != ')' && false) {
                    // keep exact text; no automatic space unless PDF says so
                }
            }
            sb.append(t)
        }
        fun arrayText(items: List<Item>): String {
            val s = StringBuilder()
            var prevWasText = false
            for (it in items) {
                when (it) {
                    is Item.Text -> {
                        s.append(it.value)
                        prevWasText = true
                    }
                    is Item.Num -> {
                        if (it.value <= -120.0) s.append(' ')
                        prevWasText = false
                    }
                    is Item.ArrayItem -> {
                        s.append(arrayText(it.items))
                        prevWasText = true
                    }
                }
            }
            return s.toString()
        }
        while (i < n) {
            val c = content[i]
            when {
                c == '%' -> {
                    while (i < n && content[i] != '\n' && content[i] != '\r') i++
                }
                c == '(' -> {
                    val parsed = parseLiteral(content, i)
                    pending.add(Item.Text(parsed.first))
                    i = parsed.second
                }
                c == '<' && i + 1 < n && content[i + 1] == '<' -> {
                    i += 2
                }
                c == '<' -> {
                    val close = content.indexOf('>', i + 1)
                    if (close < 0) { i = n; }
                    else {
                        val hex = content.substring(i + 1, close).filter { it.isLetterOrDigit() }
                        val txt = decodeHex(hex)
                        if (txt.isNotEmpty()) pending.add(Item.Text(txt))
                        i = close + 1
                    }
                }
                c == '[' -> {
                    val close = findArrayEnd(content, i + 1)
                    val inner = content.substring(i + 1, close)
                    pending.add(Item.ArrayItem(parseArrayItems(inner)))
                    i = close + 1
                }
                c == ']' -> i++
                c.isWhitespace() -> i++
                c == '/' -> {
                    // Name object: skip its token.
                    i++
                    while (i < n && !content[i].isWhitespace() && content[i] !in "[]()<>/") i++
                }
                c == '+' || c == '-' || c == '.' || c.isDigit() -> {
                    val start = i
                    i++
                    while (i < n && (content[i].isDigit() || content[i] == '.' || content[i] == '-' || content[i] == '+')) i++
                    content.substring(start, i).toDoubleOrNull()?.let { pending.add(Item.Num(it)) }
                }
                c.isLetter() || c == '\'' || c == '"' || c == '*' -> {
                    val start = i
                    if (c == '\'' || c == '"') {
                        i++
                    } else {
                        while (i < n && (content[i].isLetter() || content[i] == '*' || content[i] == '\'' || content[i] == '"')) i++
                    }
                    val op = content.substring(start, i)
                    when (op) {
                        "Tj" -> {
                            for (p in pending) if (p is Item.Text) appendText(p.value) else if (p is Item.ArrayItem) appendText(arrayText(p.items))
                        }
                        "TJ" -> {
                            for (p in pending) {
                                if (p is Item.ArrayItem) appendText(arrayText(p.items))
                                else if (p is Item.Text) appendText(p.value)
                            }
                        }
                        "'", "\"" -> {
                            appendText("\n")
                            for (p in pending) if (p is Item.Text) appendText(p.value)
                        }
                        "T*" -> appendText("\n")
                        "Td", "TD" -> {
                            val nums = pending.filterIsInstance<Item.Num>()
                            if (nums.size >= 2) {
                                if (kotlin.math.abs(nums.last().value) > 0.001) appendText("\n") else appendText(" ")
                            } else appendText(" ")
                        }
                        "Tm" -> appendText("\n")
                        "ET" -> if (sb.isNotEmpty() && sb.last() != '\n') appendText("\n")
                    }
                    pending.clear()
                }
                else -> i++
            }
        }
        return sb.toString().replace(Regex("[ \\t]+"), " ").replace(Regex(" *\\n *"), "\n").replace(Regex("\\n{3,}"), "\n\n").trim()
    }

    private fun findArrayEnd(content: String, from: Int): Int {
        var depth = 1
        var i = from
        while (i < content.length) {
            val c = content[i]
            when (c) {
                '(' -> {
                    val p = parseLiteral(content, i)
                    i = p.second
                    continue
                }
                '[' -> depth++
                ']' -> {
                    depth--
                    if (depth == 0) return i
                }
            }
            i++
        }
        return content.length
    }

    private fun parseArrayItems(inner: String): List<Item> {
        val items = ArrayList<Item>()
        var i = 0
        val n = inner.length
        while (i < n) {
            val c = inner[i]
            when {
                c.isWhitespace() -> i++
                c == '(' -> {
                    val p = parseLiteral(inner, i)
                    items.add(Item.Text(p.first))
                    i = p.second
                }
                c == '<' -> {
                    val close = inner.indexOf('>', i + 1)
                    if (close < 0) i = n else {
                        val hex = inner.substring(i + 1, close).filter { it.isLetterOrDigit() }
                        items.add(Item.Text(decodeHex(hex)))
                        i = close + 1
                    }
                }
                c == '[' -> {
                    val close = findArrayEnd(inner, i + 1)
                    items.add(Item.ArrayItem(parseArrayItems(inner.substring(i + 1, close))))
                    i = close + 1
                }
                c.isDigit() || c == '-' || c == '+' || c == '.' -> {
                    val start = i
                    i++
                    while (i < n && (inner[i].isDigit() || inner[i] == '.' || inner[i] == '-' || inner[i] == '+')) i++
                    inner.substring(start, i).toDoubleOrNull()?.let { items.add(Item.Num(it)) }
                }
                else -> i++
            }
        }
        return items
    }

    /** Parses a PDF literal string starting at s[start] == '('; returns text and index after the closing ')'. */
    private fun parseLiteral(s: String, start: Int): Pair<String, Int> {
        val sb = StringBuilder()
        var i = start + 1
        var depth = 1
        while (i < s.length && depth > 0) {
            val c = s[i]
            when (c) {
                '(' -> {
                    depth++
                    sb.append(c)
                    i++
                }
                ')' -> {
                    depth--
                    if (depth > 0) sb.append(c)
                    i++
                }
                '\\' -> {
                    i++
                    if (i >= s.length) break
                    val e = s[i]
                    when (e) {
                        'n' -> { sb.append('\n'); i++ }
                        'r' -> { sb.append('\r'); i++ }
                        't' -> { sb.append('\t'); i++ }
                        'b' -> { sb.append('\b'); i++ }
                        'f' -> { sb.append('\u000C'); i++ }
                        '(', ')', '\\' -> { sb.append(e); i++ }
                        '\r' -> {
                            i++
                            if (i < s.length && s[i] == '\n') i++
                        }
                        '\n' -> i++
                        in '0'..'7' -> {
                            var oct = ""
                            var k = 0
                            while (i < s.length && k < 3 && s[i] in '0'..'7') {
                                oct += s[i]
                                i++
                                k++
                            }
                            val code = oct.toIntOrNull(8) ?: 0
                            sb.append(code.toChar())
                        }
                        else -> { sb.append(e); i++ }
                    }
                }
                else -> {
                    sb.append(c)
                    i++
                }
            }
        }
        return sb.toString() to i
    }

    private fun decodeHex(hex: String): String {
        if (hex.isEmpty()) return ""
        val padded = if (hex.length % 2 == 1) hex + "0" else hex
        val out = ByteArrayOutputStream()
        var i = 0
        // If it starts with FEFF it is UTF-16BE.
        val bytes = ByteArray(padded.length / 2)
        while (i + 1 < padded.length) {
            val v = padded.substring(i, i + 2).toIntOrNull(16) ?: 0
            bytes[i / 2] = v.toByte()
            i += 2
        }
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) {
            var j = 2
            while (j + 1 < bytes.size) {
                val ch = ((bytes[j].toInt() and 0xFF) shl 8) or (bytes[j + 1].toInt() and 0xFF)
                out.write(ch)
                j += 2
            }
            return String(out.toByteArray(), Charsets.UTF_16BE)
        }
        return String(bytes, Charsets.ISO_8859_1).trim()
    }
}
