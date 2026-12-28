package com.corbin.pocketagent

import org.json.JSONObject
import org.json.JSONTokener

/**
 * Piece 69c: one parse-layer cleaner for raw model control text.
 * Mirrors desktop/src/lib/clean-text.js. Removes OFFER_SKILL markers, other ALL_CAPS boolean
 * control markers, raw function calls like make_image({...}) / run_command(...), function tags
 * and JSON arguments from visible text. Never show these in a reply or a step note.
 */
object CleanText {
    data class RawCall(val name: String, val args: JSONObject)
    data class Cleaned(val text: String, val offerSkill: Boolean, val calls: List<RawCall>)

    private val EXTRA_TOOL_NAMES = listOf("run_command", "run_shell", "shell", "terminal", "command", "list_folder")
    private val KNOWN_TOOLS = (BotPermissions.TOOL_NAMES + EXTRA_TOOL_NAMES).map { it.lowercase() }.toSet()
    private val TOOL_RE = Regex(
        "\\b(" + KNOWN_TOOLS.sortedByDescending { it.length }.joinToString("|") { Regex.escape(it) } + ")\\b",
        RegexOption.IGNORE_CASE
    )
    private val TAG_RE = Regex("""(?is)<function\s*=\s*([A-Za-z0-9_]+)\s*>([\s\S]*?)(?:</function>|$)""")
    private val PARAM_RE = Regex("""(?is)<parameter\s*=\s*([A-Za-z0-9_]+)\s*>([\s\S]*?)</parameter>""")
    private val OFFER_RE = Regex("""`?[*_~]*\bOFFER_SKILL\b[*_~]*`?\s*(?::\s*[*_~`]*\s*(yes|true|1|no|false|0)\b[*_~`]*)?""", RegexOption.IGNORE_CASE)
    private val CAPS_LINE_RE = Regex("""^[ \t]*[A-Z][A-Z0-9_]{2,}[ \t]*:[ \t]*(?:yes|true|1|no|false|0)[ \t]*$""", RegexOption.MULTILINE)
    private val PARTIAL_RE = Regex("""^[ \t]*PARTIAL:[ \t]*""", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE))
    private val BULLET_ONLY_RE = Regex("""^[ \t]*[-*•>]+[ \t]*$""")
    private val TICK_ONLY_RE = Regex("""^[ \t]*(?:[-*•>]+[ \t]*)?[`*_~]+[ \t]*$""")

    private fun matchingPair(text: String, start: Int, open: Char, close: Char): Int {
        var depth = 0
        var quote: Char? = null
        var escaped = false
        for (i in start until text.length) {
            val c = text[i]
            if (quote != null) {
                if (escaped) escaped = false
                else if (c == '\\') escaped = true
                else if (c == quote) quote = null
                continue
            }
            if (c == '"' || c == '\'' || c == '`') { quote = c; continue }
            if (c == open) depth++
            else if (c == close) {
                depth--
                if (depth == 0) return i
            }
        }
        return -1
    }

    private fun tryJsonObject(text: String): JSONObject? {
        return try {
            if (text.startsWith("{") && text.endsWith("}")) JSONObject(text) else null
        } catch (e: Exception) {
            null
        }
    }

    private fun defaultArgs(name: String, value: String): JSONObject? {
        val key = when (name) {
            "make_image" -> "prompt"
            "run_command", "run_shell", "shell", "terminal", "command" -> "command"
            "open_url" -> "url"
            "remember" -> "text"
            "web_search" -> "query"
            else -> return null
        }
        return JSONObject().put(key, value)
    }

    private fun parseArgs(raw: String, name: String): JSONObject? {
        val s = raw.trim()
        if (s.isEmpty()) return JSONObject()
        tryJsonObject(s)?.let { return it }
        try {
            val token = JSONTokener(s).nextValue()
            if (token is String) return defaultArgs(name, token)
        } catch (e: Exception) { /* not JSON */ }
        return null
    }

    private fun removeSpans(text: String, spans: List<Pair<Int, Int>>): String {
        if (spans.isEmpty()) return text
        val sorted = spans.sortedBy { it.first }
        val sb = StringBuilder()
        var last = 0
        for (sp in sorted) {
            if (sp.first < last) continue
            sb.append(text, last, sp.first)
            last = sp.second
        }
        sb.append(text, last, text.length)
        return sb.toString()
    }

    private fun extractTagCalls(text: String): Pair<String, List<RawCall>> {
        val spans = mutableListOf<Pair<Int, Int>>()
        val calls = mutableListOf<RawCall>()
        for (m in TAG_RE.findAll(text)) {
            val name = m.groupValues[1].lowercase()
            val inner = m.groupValues[2].trim()
            var args = if (inner.startsWith("{")) tryJsonObject(inner) else null
            if (args == null && inner.contains("<parameter")) {
                val obj = JSONObject()
                for (pm in PARAM_RE.findAll(inner)) obj.put(pm.groupValues[1], pm.groupValues[2].trim())
                if (obj.length() > 0) args = obj
            }
            if (name in KNOWN_TOOLS) {
                calls.add(RawCall(name, args ?: JSONObject()))
            }
            spans.add(m.range.first to (m.range.last + 1))
        }
        return removeSpans(text, spans) to calls
    }

    private fun extractRawCalls(text: String): Pair<String, List<RawCall>> {
        val spans = mutableListOf<Pair<Int, Int>>()
        val calls = mutableListOf<RawCall>()
        var skipUntil = -1
        for (m in TOOL_RE.findAll(text)) {
            if (m.range.first < skipUntil) continue
            val name = m.groupValues[1].lowercase()
            var p = m.range.last + 1
            while (p < text.length && text[p].isWhitespace()) p++
            if (p < text.length && text[p] == ':') {
                p++
                while (p < text.length && text[p].isWhitespace()) p++
            }
            if (p >= text.length) continue
            val close = when (text[p]) {
                '(' -> matchingPair(text, p, '(', ')')
                '{' -> matchingPair(text, p, '{', '}')
                else -> -1
            }
            if (close < 0) continue
            val raw = if (text[p] == '(') text.substring(p + 1, close) else text.substring(p, close + 1)
            val end = close + 1
            val args = parseArgs(raw, name)
            spans.add(m.range.first to end)
            skipUntil = end
            if (args != null) calls.add(RawCall(name, args))
        }
        return removeSpans(text, spans) to calls
    }

    private fun tidy(raw: String): String {
        val kept = mutableListOf<String>()
        for (line0 in raw.split(Regex("\\r?\\n"))) {
            val line = line0
                .replace(Regex("[ \\t]{2,}"), " ")
                .replace(Regex("\\*\\*\\s*\\*\\*|__\\s*__|`\\s*`"), "")
                .trimEnd()
            if (line.isBlank()) { kept.add(""); continue }
            if (TICK_ONLY_RE.matches(line) || BULLET_ONLY_RE.matches(line)) continue
            kept.add(line)
        }
        return kept.joinToString("\n").replace(Regex("\\n{3,}"), "\n\n").trim()
    }

    private fun stripLooseArgs(raw: String): String {
        val spans = mutableListOf<Pair<Int, Int>>()
        var idx = raw.indexOf('{')
        while (idx >= 0) {
            val end = matchingPair(raw, idx, '{', '}')
            if (end > idx) {
                val obj = tryJsonObject(raw.substring(idx, end + 1))
                if (obj != null && !obj.has("tool") && !obj.has("final")) {
                    val looksLikeArgs = obj.opt("prompt") is String || obj.opt("command") is String || obj.optJSONObject("args") != null
                    if (looksLikeArgs) {
                        spans.add(idx to end + 1)
                        idx = raw.indexOf('{', end + 1)
                        continue
                    }
                }
            }
            idx = raw.indexOf('{', idx + 1)
        }
        return removeSpans(raw, spans)
    }

    fun stripMarkers(raw: String?): Pair<String, Boolean> {
        var offer = false
        var text = raw.orEmpty()
        text = OFFER_RE.replace(text) { m ->
            val v = m.groupValues[1].lowercase()
            if (v == "yes" || v == "true" || v == "1") offer = true
            " "
        }
        text = CAPS_LINE_RE.replace(text, "")
        text = PARTIAL_RE.replace(text, "")
        return tidy(text) to offer
    }

    fun clean(raw: String?): Cleaned {
        var text = raw.orEmpty()
        val calls = mutableListOf<RawCall>()
        val tags = extractTagCalls(text)
        text = tags.first
        calls.addAll(tags.second)
        val rawCalls = extractRawCalls(text)
        text = rawCalls.first
        calls.addAll(rawCalls.second)
        text = stripLooseArgs(text)
        val marker = stripMarkers(text)
        text = Regex("""</?function[^>]*>""", RegexOption.IGNORE_CASE).replace(marker.first, " ")
        text = Regex("""</?parameter[^>]*>""", RegexOption.IGNORE_CASE).replace(text, " ")
        return Cleaned(tidy(text), marker.second, calls)
    }

    fun cleanVisible(raw: String?): String = clean(raw).text
}
