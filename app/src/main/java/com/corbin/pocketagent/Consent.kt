package com.corbin.pocketagent

/**
 * Piece 61: strip common cookie / consent overlays before page text extraction, and
 * recognise a page that is still only a consent wall. Mirrors desktop/src/lib/consent.js.
 */
object Consent {
    private val CONSENT_MARK = Regex(
        "(cookie[-_ ]?(banner|consent|notice|settings|law|popup|modal|window|message|bar|manager)|" +
            "consent[-_ ]?(banner|wall|modal|popup|dialog|manager|overlay|blackbar|notice|container|content|track)|" +
            "cookieconsent|cookie-consent|onetrust|qc-cmp|truste|didomi|sp_message|osano-cm|usercentrics|" +
            "borlabs|klaro|iubenda|cc-window|cc-banner|cc-modal|cmp-container|cmpbox|cmp-wrapper|gdpr|" +
            "privacy-(banner|consent|popup|notice|modal|overlay)|sp-consent|axeptio|quantcast)",
        RegexOption.IGNORE_CASE
    )
    private val BUTTON_LABEL = Regex("(accept|allow|reject|decline|close|cookie|consent|privacy|manage|got it|i agree|^ok$)", RegexOption.IGNORE_CASE)
    private val VOID_TAGS = setOf("area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr")
    private val CONSENT_TEXT = Regex(
        "(we value your privacy|we use cookies|uses cookies|use of cookies|accept all( cookies)?|reject all|accept cookies|allow all cookies|" +
            "cookie settings|cookie preferences|manage consent|manage preferences|privacy preferences|privacy settings|" +
            "do not sell or share my personal information|do not process my personal information|by continuing to browse|by clicking (accept|agree|ok)|" +
            "i agree|consent to (our|the) use)",
        RegexOption.IGNORE_CASE
    )
    private val NOTICE_LINE = Regex(
        "^(we value your privacy|we use cookies|this site uses cookies|cookie policy|privacy policy|cookie settings|manage consent|manage preferences|accept all|reject all|by continuing to browse|by clicking)",
        RegexOption.IGNORE_CASE
    )
    private val TAG = Regex("<!--[\\s\\S]*?-->|<\\/?([a-zA-Z][a-zA-Z0-9:-]*)(?:\\s[^<>]*?)?\\/?>")
    private val ATTR = Regex("([a-zA-Z_:][-a-zA-Z0-9_:.]*)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+))")

    private data class Tok(val start: Int, val end: Int, val name: String, val closing: Boolean, val selfClose: Boolean, val attrs: Map<String, String>)

    private fun attrsOf(raw: String): Map<String, String> {
        val out = HashMap<String, String>()
        for (m in ATTR.findAll(raw)) {
            val v = m.groupValues[2].ifEmpty { m.groupValues[3].ifEmpty { m.groupValues[4] } }
            out[m.groupValues[1].lowercase()] = v
        }
        return out
    }

    private fun tokens(html: String): List<Tok> {
        val out = ArrayList<Tok>()
        for (m in TAG.findAll(html)) {
            val raw = m.value
            if (raw.startsWith("<!--") || raw.startsWith("<!")) continue
            val name = m.groupValues[1].lowercase()
            if (name.isEmpty()) continue
            val closing = raw.startsWith("</")
            val selfClose = raw.endsWith("/>") || name in VOID_TAGS
            out.add(Tok(m.range.first, m.range.last + 1, name, closing, selfClose, if (closing) emptyMap() else attrsOf(raw)))
        }
        return out
    }

    private fun isConsentElement(t: Tok): Boolean {
        if (t.closing) return false
        val a = t.attrs
        val blob = listOf(a["id"], a["class"], a["aria-label"], a["title"], a["role"], a["src"], a["data-testid"], a["name"])
            .filterNot { it.isNullOrBlank() }.joinToString(" ")
        if (CONSENT_MARK.containsMatchIn(blob)) return true
        if (t.name == "iframe") return true
        if ((t.name == "button" || t.name == "a" || t.name == "input") && BUTTON_LABEL.containsMatchIn(a["aria-label"].orEmpty())) return true
        return false
    }

    private fun removeMarked(html: String): String {
        val toks = tokens(html)
        val ranges = ArrayList<Pair<Int, Int>>()
        var i = 0
        while (i < toks.size) {
            val t = toks[i]
            if (!isConsentElement(t)) { i++; continue }
            if (t.selfClose) {
                ranges.add(t.start to t.end)
                i++
                continue
            }
            var depth = 1
            var j = i + 1
            while (j < toks.size) {
                val u = toks[j]
                if (u.name == t.name) {
                    if (u.closing) {
                        depth--
                        if (depth == 0) break
                    } else if (!u.selfClose) depth++
                }
                j++
            }
            if (j < toks.size) {
                ranges.add(t.start to toks[j].end)
                i = j + 1
            } else {
                ranges.add(t.start to t.end)
                i++
            }
        }
        if (ranges.isEmpty()) return html
        ranges.sortBy { it.first }
        val sb = StringBuilder()
        var at = 0
        for ((s, e) in ranges) {
            if (s < at) continue
            sb.append(html, at, s)
            at = e
        }
        sb.append(html, at, html.length)
        return sb.toString()
    }

    /** Remove scripts/styles/comments and common consent overlays, iframes and consent buttons. */
    fun cleanHtml(html: String): String {
        var s = html.replace(Regex("<!--[\\s\\S]*?-->"), " ")
        s = s.replace(Regex("(?is)<(script|style|noscript|svg|template)\\b[^>]*>[\\s\\S]*?</\\1>"), " ")
        s = removeMarked(s)
        s = removeMarked(s)
        return s
    }

    /** Drop leftover lines that are only a cookie notice, never a page's real content. */
    fun cleanText(raw: String): String {
        val kept = ArrayList<String>()
        for (line0 in raw.split("\n")) {
            val line = line0.replace(Regex("\\s+"), " ").trim()
            if (line.isEmpty()) continue
            if (line.length <= 420 && CONSENT_TEXT.containsMatchIn(line)) {
                val sentences = line.split(Regex("[.!?]\\s+")).count { it.trim().length > 2 }
                if (sentences < 3) continue
            }
            kept.add(line)
        }
        return kept.joinToString("\n")
    }

    /** True when the extracted text is only (or mostly) a consent wall. */
    fun looksLikeConsentWall(text: String): Boolean {
        val t = text.replace(Regex("\\s+"), " ").trim()
        if (t.isEmpty()) return false
        if (!CONSENT_TEXT.containsMatchIn(t)) return false
        var words = CONSENT_TEXT.replace(t.lowercase(), " ")
        words = words.replace(
            Regex("\\b(accept|reject|allow|decline|manage|settings|preferences|save|close|ok|cookies?|consent|privacy|policy|agree|partners?|personal|information|data|optional|necessary|website|site|use|uses|using|experience|browse|browsing|continue|clicking|more|learn|here)\\b"),
            " "
        ).replace(Regex("[^a-z0-9]+"), " ").trim()
        if (words.length < 130) return true
        return t.length < 700 && Regex("^(we value your privacy|we use cookies|this site uses cookies|do not (sell|process)|before you continue|privacy|cookie)", RegexOption.IGNORE_CASE).containsMatchIn(t)
    }

    fun withPrintParam(url: String): String = addParam(url, "print=1")

    fun withReaderParam(url: String): String = addParam(url, "reader=1")

    private fun addParam(url: String, pair: String): String {
        val hash = url.indexOf('#')
        val base = if (hash >= 0) url.substring(0, hash) else url
        val tail = if (hash >= 0) url.substring(hash) else ""
        return base + (if (base.contains('?')) "&" else "?") + pair + tail
    }

    fun readerUrl(url: String): String = "https://r.jina.ai/$url"

    fun consentWallNote(url: String): String =
        "Error: could not read $url, consent wall. I skipped it and did not use it as a source. Try another search result."
}
