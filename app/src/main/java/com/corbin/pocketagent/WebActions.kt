package com.corbin.pocketagent

import java.net.URI
import java.util.Locale

/**
 * Piece 66: shared web-action rules. Same words and order as desktop/src/lib/web-actions.js.
 * Locator order: visible label text, aria label, placeholder, name, id, CSS selector.
 */
object WebActions {
    val LOCATOR_ORDER = listOf("label", "aria-label", "placeholder", "name", "id", "css")
    val DANGER_WORDS = listOf("pay", "buy", "submit", "send", "order", "book", "confirm", "delete", "unsubscribe", "post")
    val ACTIONS = listOf("click", "type_into", "select_option", "toggle_checkbox", "scroll", "wait_for", "go_back", "read_page", "describe_screen", "screenshot")
    val WEB_TOOLS = listOf("open_url", "read_page", "describe_screen", "click", "type_into", "select_option", "toggle_checkbox", "scroll", "wait_for", "go_back", "screenshot")

    const val SIGN_IN_PROMPT = "i need you to sign in, i'll wait"
    const val SIGN_IN_DONE = "I'm done"
    const val SIGN_IN_CONTINUE = "thanks. i'll carry on from here."
    const val PAYMENT_PAGE_LINE = "This looks like a payment page, so I stopped before anything goes out."
    const val CAPTCHA_LINE = "the page wants a captcha or bot check, so i stopped and didn't try to get around it."
    const val BLOCKED_PAGE_LINE = "the page refused or blocked the request, so i stopped here."

    fun notFound(what: String?): String = "i couldn't find ${what?.takeIf { it.isNotBlank() } ?: "that"} on that page"
    fun manyMatch(what: String?): String = "i found more than one ${what?.takeIf { it.isNotBlank() } ?: "match"} on that page, so i didn't pick one"

    fun clean(s: String?, max: Int = 160): String {
        val t = s.orEmpty().replace(Regex("\\s+"), " ").trim()
        return if (t.length <= max) t else t.take(max - 1).trimEnd() + "…"
    }

    fun norm(s: String?): String = clean(s, 200).lowercase(Locale.US)

    fun looksLikeCss(value: String?): Boolean {
        val v = value.orEmpty().trim()
        if (v.isEmpty()) return false
        return v.startsWith("#") || v.startsWith(".") || v.startsWith("[") || v.startsWith(">") ||
            (Regex("[#.\\[>+~]").containsMatchIn(v) && !Regex("^[a-z0-9_-]+$", RegexOption.IGNORE_CASE).matches(v))
    }

    /** Friendly name for chat. Never show a raw selector, URL query or JSON. */
    fun friendly(value: String?, fallback: String = "that"): String {
        val v = clean(value, 60)
        if (v.isEmpty()) return fallback
        if (looksLikeCss(v)) return fallback
        if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(v)) return "the page"
        return v
    }

    fun pageNameFromUrl(raw: String?): String {
        val s = raw.orEmpty().trim()
        if (s.isEmpty()) return "page"
        return try {
            val u = URI(if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) s else "https://$s")
            val seg = u.path.orEmpty().split('/').firstOrNull { it.isNotBlank() }.orEmpty()
            val slug = seg.replace(Regex("\\.(html?|php|aspx?)$", RegexOption.IGNORE_CASE), "")
                .replace(Regex("[-_]+"), " ").trim()
            if (slug.isNotEmpty() && slug.length <= 32) slug
            else (u.host.orEmpty().ifBlank { "page" }).replace(Regex("^www\\.", RegexOption.IGNORE_CASE), "").substringBefore('.').ifBlank { "page" }
        } catch (e: Exception) {
            "page"
        }
    }

    fun isPaymentPage(page: WebPageInfo?): Boolean {
        val url = page?.url.orEmpty().lowercase(Locale.US)
        val title = page?.title.orEmpty().lowercase(Locale.US)
        val text = page?.text.orEmpty().lowercase(Locale.US)
        if (Regex("/(?:pay|payment|payments|checkout|billing|card|pay-now|make-payment)(?:[/?#.-]|$)", RegexOption.IGNORE_CASE).containsMatchIn(url)) return true
        if (Regex("\\b(?:payment|checkout|billing|pay now|card details|credit card|debit card|pay securely)\\b", RegexOption.IGNORE_CASE).containsMatchIn(title)) return true
        if (Regex("\\b(?:payment page|card number|credit card|debit card|cvv|billing address|pay securely)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) return true
        return false
    }

    fun isCaptchaPage(page: WebPageInfo?): Boolean {
        val text = page?.text.orEmpty().lowercase(Locale.US)
        val url = page?.url.orEmpty().lowercase(Locale.US)
        if (page?.hasCaptcha == true) return true
        if (Regex("\\b(?:captcha|recaptcha|hcaptcha|i'?m not a robot|verify you are human|bot check|are you a robot|cloudflare)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) return true
        return Regex("/(?:captcha|challenge)(?:[/?#.-]|$)", RegexOption.IGNORE_CASE).containsMatchIn(url)
    }

    fun dangerWordsIn(text: String?): List<String> {
        val s = text.orEmpty().lowercase(Locale.US)
        return DANGER_WORDS.filter { Regex("\\b${Regex.escape(it)}\\b", RegexOption.IGNORE_CASE).containsMatchIn(s) }
    }

    fun dangerReasonForWord(word: String): String = when (word) {
        "pay", "buy" -> "paying or buying on the page"
        "submit" -> "submitting a form"
        "send" -> "sending a message or email"
        "order", "book" -> "ordering or booking on the page"
        "delete", "unsubscribe" -> "deleting data or unsubscribing"
        "confirm", "post" -> "confirming or posting on the page"
        else -> ""
    }

    data class ActionDetail(
        val elementType: String = "",
        val inForm: Boolean = false,
        val href: String = "",
        val page: WebPageInfo? = null
    )

    /** Plain reason the action must stop for approval, or "" when it may run. */
    fun stopReason(action: String, target: String, detail: ActionDetail = ActionDetail()): String {
        val act = action.trim()
        val page = detail.page
        if (act == "open_url") {
            if (isPaymentPage(WebPageInfo(url = target, title = "", text = ""))) return "entering a payment page"
            return ""
        }
        if (act == "click") {
            val words = dangerWordsIn(target)
            if (words.isNotEmpty()) return dangerReasonForWord(words.first())
            val type = detail.elementType.lowercase(Locale.US)
            if (type == "submit") return "submitting a form"
            if (detail.href.isNotBlank() && isPaymentPage(WebPageInfo(url = detail.href, title = "", text = ""))) return "entering a payment page"
            if (isPaymentPage(page)) return "using a payment page"
            if (detail.inForm && (type == "button" || type == "submit" || type.isEmpty())) return "submitting a form"
            return ""
        }
        if (act == "type_into" || act == "select_option" || act == "toggle_checkbox") {
            if (isPaymentPage(page)) return "using a payment page"
            if (Regex("\\b(?:card number|credit card|debit card|name on card|cardholder|card holder|cvv|cvc|security code|expiry|expiration|exp date|billing)\\b", RegexOption.IGNORE_CASE).containsMatchIn(target)) return "entering payment details"
            val words = dangerWordsIn(target)
            if (words.isNotEmpty()) return dangerReasonForWord(words.first())
            return ""
        }
        return ""
    }


    data class LocatorCandidate(
        val rid: Int,
        val label: String = "",
        val aria: String = "",
        val placeholder: String = "",
        val name: String = "",
        val id: String = "",
        val cssMatch: Boolean = false,
        val visible: Boolean = true,
        val elementType: String = "",
        val inForm: Boolean = false,
        val href: String = "",
        val isPassword: Boolean = false
    )

    data class LocatorResult(val found: Boolean, val many: Boolean = false, val candidate: LocatorCandidate? = null, val tier: String = "", val count: Int = 0)

    /** Picks one candidate in the same order as desktop. Never guesses a position. */
    fun pickLocator(candidates: List<LocatorCandidate>, locator: String): LocatorResult {
        val list = candidates.filter { it.visible }
        val want = norm(locator)
        if (want.isEmpty()) return LocatorResult(false)
        val tiers: List<Pair<String, (LocatorCandidate) -> String>> = listOf(
            "label" to { c -> c.label },
            "aria-label" to { c -> c.aria },
            "placeholder" to { c -> c.placeholder },
            "name" to { c -> c.name },
            "id" to { c -> c.id }
        )
        for ((tier, getter) in tiers) {
            val hits = list.filter { norm(getter(it)) == want }
            if (hits.size == 1) return LocatorResult(true, false, hits[0], tier, 1)
            if (hits.size > 1) return LocatorResult(true, true, null, tier, hits.size)
        }
        val css = list.filter { it.cssMatch }
        if (css.size == 1) return LocatorResult(true, false, css[0], "css", 1)
        if (css.size > 1) return LocatorResult(true, true, null, "css", css.size)
        return LocatorResult(false)
    }

    fun formatReadPage(page: WebPageInfo?): String {
        val p = page ?: return ""
        val lines = ArrayList<String>()
        lines.add("URL: ${p.url}")
        lines.add("Title: ${p.title}")
        lines.add("Visible text:")
        lines.add(clean(p.text.replace(Regex("\\r"), "").replace(Regex("\\n{3,}"), "\\n\\n"), 2400).ifBlank { "(the page has no visible text)" })
        if (p.fields.isNotEmpty()) {
            lines.add("Fields:")
            for (f in p.fields) {
                val bits = ArrayList<String>()
                if (f.label.isNotBlank()) bits.add("label \"${clean(f.label, 60)}\"")
                if (f.placeholder.isNotBlank()) bits.add("placeholder \"${clean(f.placeholder, 60)}\"")
                if (f.name.isNotBlank()) bits.add("name \"${clean(f.name, 40)}\"")
                if (f.id.isNotBlank()) bits.add("id \"${clean(f.id, 40)}\"")
                if (f.type.isNotBlank()) bits.add("type ${f.type}")
                if (f.type == "checkbox" || f.type == "radio") bits.add(if (f.checked) "ticked" else "not ticked")
                else if (f.value.isNotBlank() && f.type != "password") bits.add("value \"${clean(f.value, 40)}\"")
                lines.add("- " + bits.joinToString(", "))
            }
        }
        if (p.buttons.isNotEmpty()) {
            lines.add("Buttons:")
            p.buttons.take(20).forEach { lines.add("- ${clean(it, 80)}") }
        }
        if (p.links.isNotEmpty()) {
            lines.add("Links:")
            p.links.take(20).forEach { lines.add("- ${clean(it, 100)}") }
        }
        return lines.joinToString("\n")
    }

    fun requiresApproval(action: String, target: String, detail: ActionDetail = ActionDetail()): Boolean =
        stopReason(action, target, detail).isNotEmpty()

    data class TypedValue(val label: String, val value: String)
    data class ApprovalCopy(val title: String, val address: String, val button: String, val actionLine: String, val detail: String, val what: String, val reason: String)

    fun approvalDetails(action: String, target: String, page: WebPageInfo?, typed: List<TypedValue>, reason: String): ApprovalCopy {
        val title = clean(page?.title?.takeIf { it.isNotBlank() } ?: "this page", 120)
        val address = clean(page?.url, 300)
        val button = clean(target, 120)
        val lines = ArrayList<String>()
        lines.add("Page: $title")
        lines.add("Address: ${address.ifBlank { "(no address)" }}")
        val what = when (action) {
            "click" -> "Click \"${button.ifBlank { "button" }}\" on $title"
            "open_url" -> "Open the payment page on $title"
            else -> "Use \"${button.ifBlank { "the page" }}\" on $title"
        }
        when (action) {
            "click" -> lines.add("Button: ${button.ifBlank { "(unnamed button)" }}")
            "open_url" -> lines.add("Button: Open the payment page")
            "type_into" -> lines.add("Action: Type into ${button.ifBlank { "the page" }}")
            "select_option" -> lines.add("Action: Choose an option in ${button.ifBlank { "the page" }}")
            "toggle_checkbox" -> lines.add("Action: Tick ${button.ifBlank { "the page" }}")
            else -> lines.add("Action: Use ${button.ifBlank { "the page" }}")
        }
        if (reason.isNotBlank()) lines.add("Why it waits: ${clean(reason, 120)}")
        val vals = typed.filter { it.value.isNotEmpty() }
        if (vals.isEmpty()) {
            lines.add("Values typed by the bot: none")
        } else {
            lines.add("Values typed by the bot:")
            for (v in vals) {
                val secret = BookingRules.sensitiveLabel(v.label)
                lines.add("- ${clean(v.label.ifBlank { "Field" }, 60)}: ${if (secret) "(hidden)" else clean(v.value, 180)}")
            }
        }
        return ApprovalCopy(title, address, button, what, lines.joinToString("\n"), what, reason)
    }

    fun signInNeeded(page: WebPageInfo?): Boolean = page?.hasPassword == true

    fun signInPrompt(): String = SIGN_IN_PROMPT
    fun signInDone(): String = SIGN_IN_DONE

    /** Person-voice narration. Same wording as desktop WebActions.narration. */
    fun narration(action: String, args: Map<String, String> = emptyMap(), actualLabel: String = ""): String {
        val a = args
        return when (action.trim()) {
            "open_url" -> "opening the ${pageNameFromUrl(a["url"].orEmpty())} page"
            "read_page", "describe_screen" -> "reading what's on the screen now"
            "click" -> "tapping ${friendly(actualLabel.ifBlank { a["target"] ?: a["text"] }, "the button")}"
            "type_into" -> {
                val label = friendly(actualLabel.ifBlank { a["field"] ?: a["name"] }, "the box")
                when {
                    Regex("\\bemail\\b", RegexOption.IGNORE_CASE).containsMatchIn(label) -> "typing your email"
                    Regex("\\bname\\b", RegexOption.IGNORE_CASE).containsMatchIn(label) -> "typing your name in the ${label.lowercase(Locale.US)} box"
                    else -> "typing in the ${label.lowercase(Locale.US)} box"
                }
            }
            "select_option" -> "picking ${friendly(a["option"] ?: a["value"] ?: a["text"], "an option")} in ${friendly(actualLabel.ifBlank { a["field"] ?: a["name"] }, "the option")}"
            "toggle_checkbox" -> {
                val off = a["checked"] == "false" || a["tick"] == "false"
                "${if (off) "unticking" else "ticking"} ${friendly(actualLabel.ifBlank { a["field"] ?: a["name"] }, "the box")}"
            }
            "scroll" -> if ((a["direction"].orEmpty().lowercase(Locale.US)).let { it == "up" || it == "top" }) "scrolling up the page" else "scrolling down the page"
            "wait_for" -> if (!a["text"].isNullOrBlank()) "waiting for \"${clean(a["text"], 40)}\" to appear" else "waiting a moment for the page"
            "go_back" -> "going back a page"
            "screenshot" -> "taking a fresh look at the page"
            else -> "working on the page"
        }
    }

    fun resultLine(action: String, ok: Boolean, text: String): String {
        if (!ok) return text
        return when (action) {
            "open_url" -> {
                val items = text.lines().count { it.trimStart().startsWith("- ") }
                if (items >= 2) "Found $items items"
                else Regex("Title:\\s*([^\\n]+)").find(text)?.groupValues?.get(1)?.let { "Page loaded: ${clean(it, 44)}" } ?: "Page loaded"
            }
            "read_page", "describe_screen" -> "Read what is on the screen now"
            "click" -> Regex("Clicked \"([^\"]+)\"").find(text)?.groupValues?.get(1)?.let { "Tapped ${clean(it, 44)}" } ?: "Tapped the element"
            "type_into" -> Regex("Typed into ([^.]+)").find(text)?.groupValues?.get(1)?.let { "Typed in ${clean(it, 44)}" } ?: "Typed in the field"
            "select_option" -> "Picked the option"
            "toggle_checkbox" -> "Ticked the box"
            "scroll" -> "Scrolled the page"
            "wait_for" -> "The page was ready"
            "go_back" -> "Went back a page"
            "screenshot" -> "Took a fresh screenshot of the page"
            else -> "Done"
        }
    }
}

/** Small page snapshot used by pure rules and tests. */
data class WebField(
    val label: String = "",
    val placeholder: String = "",
    val name: String = "",
    val id: String = "",
    val type: String = "text",
    val value: String = "",
    val checked: Boolean = false
)

data class WebPageInfo(
    val url: String,
    val title: String,
    val text: String = "",
    val hasPassword: Boolean = false,
    val hasCaptcha: Boolean = false,
    val fields: List<WebField> = emptyList(),
    val buttons: List<String> = emptyList(),
    val links: List<String> = emptyList()
)
