package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** Piece 68: bookings, My details, payment card and payment approvals. Same words as desktop bookings.js. */
object BookingRules {
    const val MY_DETAILS_TITLE = "My details"
    const val MY_DETAILS_HELP = "Fill this once. Rook uses it to fill booking and reservation forms. Plain fields you can edit any time."
    const val MY_DETAILS_SAVE = "Save my details"
    const val MY_DETAILS_SAVED = "My details saved."
    const val MY_DETAILS_REQUIRED = "My details need a full name, email and phone."

    const val PAYMENT_TITLE = "Payment card"
    const val PAYMENT_HELP = "Save a card once for payment forms. It is encrypted like the Vault. Only the last 4 digits are shown; the full number, expiry and CVC are never shown back."
    const val PAYMENT_SAVE = "Save payment card"
    const val PAYMENT_SAVED = "Payment card saved."
    const val PAYMENT_REQUIRED = "Payment card needs name on card, card number, expiry and CVC."
    fun paymentCardLine(last4: String) = "Card: •••• $last4"
    fun paymentNameLine(name: String) = "Name on card: ${name.trim()}"
    const val PAYMENT_NO_CARD = "no payment card saved"
    const val PAYMENT_OFFER_LINE = "no payment card saved"
    const val PAYMENT_HANDOFF = "no payment card saved. I stopped and left the payment page open for you to pay yourself."
    const val PAYMENT_FILLED_LINE = "filled payment details (hidden)"
    const val PAYMENT_DENIED_LINE = "You said no, so I didn't fill the payment details."
    const val PAYMENT_FILL_FAILED = "Could not fill the payment details on this page."
    const val PAYMENT_NOT_PAYMENT_PAGE = "This page does not look like a payment page, so I did not fill a card."
    const val PAYMENT_APPROVE = "Approve payment"
    const val PAYMENT_HANDOFF_APPROVE = "Leave page open"
    const val PAYMENT_OFF = "Payment: off"
    const val PAYMENT_OFF_BODY = "Abliterated mode: no payment card is read, filled or saved."

    const val BOOKING_TOOL = "booking_fill"
    const val PAYMENT_TOOL = "payment_use"
    const val BOOKING_FILLED_LINE = "filled booking details"
    const val BOOKING_NO_DETAILS = "No saved My details yet. Add your details in Settings first."
    const val BOOKING_NO_FIELDS = "I did not find booking fields to fill on this page."
    const val BOOKING_DENIED_LINE = "You said no, so I didn't book that."
    fun bookingConfirmedLine(place: String) = "booked on ${place.trim().ifBlank { "the page" }}"
    const val PRICE_NOT_SHOWN = "price not shown on this page"
    const val NO_CHARGE = "no charge"
    const val WARNING_RECURRING = "Warning: the page mentions refund, subscription, renewal or recurring charges."
    const val PAYMENT_APPROVAL_ACTION = "Approve payment on a page"
    const val PAYMENT_HANDOFF_ACTION = "no payment card saved"
    const val CANCEL_HANDOFF = "cancel this booking on the page, i'll wait"
    const val CANCEL_OPENED = "Opened the booking page. Ask Rook in chat to cancel it, or cancel it yourself on the page."

    const val BOOKINGS_TITLE = "Bookings"
    const val BOOKINGS_LEAD = "What Rook booked with your approval. Open the page to cancel it."
    const val BOOKINGS_EMPTY = "No bookings yet. When Rook books something with your approval, it shows here."
    const val CANCEL_BOOKING = "Cancel this booking"
    const val STATUS_BOOKED = "booked"
    const val STATUS_CANCELLED = "cancelled"
    const val PAYMENTS_TITLE = "Payments"
    const val PAYMENTS_LEAD = "Payments you approved. Rook only filled the form; check the site for the final charge."
    const val PAYMENTS_EMPTY = "No payments yet. When you approve a payment card fill, it shows here."
    const val PAYMENT_STATUS_APPROVED = "approved"
    const val ABL_OFF = "Bookings and payments: off"
    const val ABL_OFF_BODY = "Abliterated mode: saved details and payment cards are off here. Nothing is read, written or filled."

    fun clean(s: String?, max: Int = 160): String {
        val t = s.orEmpty().replace(Regex("\\s+"), " ").trim()
        return if (t.length <= max) t else t.take(max - 1).trimEnd() + "…"
    }

    fun cleanMultiline(s: String?, max: Int = 2000): String {
        val t = s.orEmpty().replace("\r", "").replace(Regex("[ \\t]+\\n"), "\n").replace(Regex("\\n{3,}"), "\n\n").trim()
        return if (t.length <= max) t else t.take(max - 1) + "…"
    }

    fun normalizeDetails(raw: BookingDetails?): BookingDetails {
        val d = raw ?: BookingDetails()
        return BookingDetails(
            clean(d.name, 100), clean(d.email, 120), clean(d.phone, 40),
            clean(d.date, 40), clean(d.time, 20), clean(d.partySize, 10)
        )
    }

    fun validDetails(raw: BookingDetails?): Pair<Boolean, BookingDetails> {
        val d = normalizeDetails(raw)
        if (d.name.isBlank() || d.email.isBlank() || d.phone.isBlank()) return Pair(false, d)
        if (!Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$").matches(d.email)) return Pair(false, d)
        return Pair(true, d)
    }

    fun normalizeExpiry(raw: String?): String? {
        val t = raw.orEmpty().trim().replace(Regex("\\s+"), "")
        val m = Regex("^(\\d{1,2})[/-](\\d{2}|\\d{4})$").matchEntire(t) ?: return null
        val month = m.groupValues[1].toIntOrNull() ?: return null
        if (month < 1 || month > 12) return null
        return String.format(Locale.US, "%02d", month) + "/" + m.groupValues[2]
    }

    fun validateCard(raw: PaymentCard?): Pair<Boolean, PaymentCard> {
        val d = raw ?: PaymentCard()
        val name = clean(d.nameOnCard, 80)
        val digits = d.number.replace(Regex("[^\\d]"), "")
        val expiry = normalizeExpiry(d.expiry)
        val cvc = d.cvc.replace(Regex("[^\\d]"), "")
        if (name.isBlank() || digits.length !in 12..19 || expiry == null || cvc.length !in 3..4) return Pair(false, PaymentCard())
        return Pair(true, PaymentCard(name, digits, expiry, cvc, digits.takeLast(4)))
    }

    fun publicCard(card: PaymentCard?): PaymentCardPublic? {
        if (card == null || card.last4.isBlank()) return null
        return PaymentCardPublic(clean(card.nameOnCard, 80), card.last4, paymentCardLine(card.last4), paymentNameLine(card.nameOnCard))
    }

    fun sensitiveLabel(label: String?): Boolean =
        Regex("\\b(?:card number|name on card|cardholder|card holder|credit card|debit card|cvv|cvc|security code|expiry|expiration|exp date|billing)\\b", RegexOption.IGNORE_CASE).containsMatchIn(label.orEmpty())

    data class Labeled(
        val merchant: MutableList<String> = ArrayList(),
        val item: MutableList<String> = ArrayList(),
        val amount: MutableList<String> = ArrayList(),
        val price: MutableList<String> = ArrayList(),
        val deposit: MutableList<String> = ArrayList(),
        val tax: MutableList<String> = ArrayList(),
        val fee: MutableList<String> = ArrayList(),
        val total: MutableList<String> = ArrayList()
    )

    private val GROUPS = listOf(
        "merchant" to Regex("^(merchant|seller|pay to|business)$", RegexOption.IGNORE_CASE),
        "item" to Regex("^(item|service|description)$", RegexOption.IGNORE_CASE),
        "amount" to Regex("^(amount|subtotal)$", RegexOption.IGNORE_CASE),
        "price" to Regex("^(price)$", RegexOption.IGNORE_CASE),
        "deposit" to Regex("^(deposit)$", RegexOption.IGNORE_CASE),
        "tax" to Regex("^(tax|taxes)$", RegexOption.IGNORE_CASE),
        "fee" to Regex("^(fee|fees|service fee|booking fee|reservation fee|processing fee)$", RegexOption.IGNORE_CASE),
        "total" to Regex("^(total|total due|order total|grand total|amount due)$", RegexOption.IGNORE_CASE)
    )

    fun parseLabeled(text: String): Labeled {
        val out = Labeled()
        val splitter = Regex("\\s+(?=(?:merchant|seller|pay to|business|item|service|description|amount|subtotal|price|deposit|tax|taxes|fee|fees|total|total due|order total|grand total|amount due)\\s*[:\\-])", RegexOption.IGNORE_CASE)
        for (rawLine in text.split(Regex("\\r?\\n"))) {
            val line = rawLine.replace(Regex("\\s+"), " ").trim()
            if (line.isEmpty()) continue
            for (part in line.split(splitter)) {
                val m = Regex("^([A-Za-z][A-Za-z ]{1,28}?)\\s*[:\\-]\\s*(.+)$").matchEntire(part.trim()) ?: continue
                val key = m.groupValues[1].trim().lowercase(Locale.US)
                val value = clean(m.groupValues[2], 120)
                if (value.isEmpty()) continue
                for ((name, re) in GROUPS) {
                    if (re.matches(key)) {
                        when (name) {
                            "merchant" -> out.merchant.add(value)
                            "item" -> out.item.add(value)
                            "amount" -> out.amount.add(value)
                            "price" -> out.price.add(value)
                            "deposit" -> out.deposit.add(value)
                            "tax" -> out.tax.add(value)
                            "fee" -> out.fee.add(value)
                            "total" -> out.total.add(value)
                        }
                        break
                    }
                }
            }
        }
        return out
    }

    private val CURRENCY_RE = Regex("(?:[$€£]\\s?\\d[\\d,]*(?:\\.\\d{2})?|\\d[\\d,]*(?:\\.\\d{2})?\\s?(?:USD|EUR|GBP))", RegexOption.IGNORE_CASE)
    private val NO_CHARGE_RE = Regex("\\b(?:no charge|no cost|free of charge)\\b|(?:[$€£]\\s?0(?:\\.00)?)\\b", RegexOption.IGNORE_CASE)

    private fun first(list: List<String>): String = list.firstOrNull().orEmpty()

    fun priceLines(page: WebPageInfo?): List<String> {
        val text = cleanMultiline(page?.text, 8000)
        val p = parseLabeled(text)
        val lines = ArrayList<String>()
        fun add(label: String, v: String) {
            val val0 = clean(v, 80)
            if (val0.isEmpty()) return
            val line = "$label: $val0"
            if (line !in lines) lines.add(line)
        }
        add("Price", first(p.amount).ifBlank { first(p.price) })
        add("Deposit", first(p.deposit))
        add("Total", first(p.total))
        if (lines.isNotEmpty()) return lines.take(4)
        if (NO_CHARGE_RE.containsMatchIn(text)) return listOf("Price: $NO_CHARGE")
        val m = CURRENCY_RE.find(text)
        if (m != null) return listOf("Price: ${clean(m.value, 60)}")
        return listOf("Price: $PRICE_NOT_SHOWN")
    }

    fun isPaymentLike(page: WebPageInfo?): Boolean = WebActions.isPaymentPage(page)

    fun isBookingAction(action: String, target: String, page: WebPageInfo?, typed: List<WebActions.TypedValue>, reason: String = ""): Boolean {
        if (action.trim() != "click") return false
        if (isPaymentLike(page)) return false
        val t = target
        val targetBooking = Regex("\\b(?:book|booking|reserve|reservation|appointment|schedule|confirm)\\b", RegexOption.IGNORE_CASE).containsMatchIn(t)
        val pageBooking = Regex("\\b(?:book|booking|reserve|reservation|appointment|party size|guests?)\\b", RegexOption.IGNORE_CASE).containsMatchIn("${page?.title.orEmpty()}\n${page?.text.orEmpty()}\n${page?.url.orEmpty()}")
        val typedBooking = typed.any { Regex("\\b(?:date|day|time|party|guests?|people|size)\\b", RegexOption.IGNORE_CASE).containsMatchIn(it.label) }
        val whyBooking = Regex("\\b(?:ordering|booking|confirming|submitting)\\b", RegexOption.IGNORE_CASE).containsMatchIn(reason)
        return (targetBooking && (pageBooking || whyBooking || typedBooking)) || (typedBooking && pageBooking)
    }

    fun typedValueLines(typed: List<WebActions.TypedValue>): List<String> {
        val vals = typed.filter { it.value.isNotEmpty() }
        if (vals.isEmpty()) return listOf("Values typed by the bot: none")
        val lines = ArrayList<String>()
        lines.add("Values typed by the bot:")
        for (v in vals) lines.add("- ${clean(v.label.ifBlank { "Field" }, 60)}: ${if (sensitiveLabel(v.label)) "(hidden)" else clean(v.value, 180)}")
        return lines
    }

    fun siteName(page: WebPageInfo?): String = clean(page?.title, 120).ifBlank { host(page?.url) }.ifBlank { "this page" }

    fun host(url: String?): String {
        return try {
            val u = java.net.URI(if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(url.orEmpty())) url!! else "https://" + url.orEmpty())
            u.host.orEmpty().replace(Regex("^www\\.", RegexOption.IGNORE_CASE), "")
        } catch (e: Exception) { "" }
    }

    fun recurringWarn(page: WebPageInfo?, target: String, typed: List<WebActions.TypedValue> = emptyList()): String {
        val bits = ArrayList<String>()
        bits.add(page?.title.orEmpty()); bits.add(page?.text.orEmpty())
        bits.addAll(page?.buttons.orEmpty()); bits.add(target)
        for (v in typed) bits.add(v.label)
        val text = bits.joinToString("\n")
        val hit = Regex("\\b(?:refund(?:s|able|ed|ing)?|non-?refundable|subscription(?:s)?|renew(?:s|al|ed|ing)?|auto-?renew(?:s|al|ed|ing)?|recurring|recurrence|recur(?:s|red|ring)?)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)
        return if (hit) WARNING_RECURRING else ""
    }

    data class Summary(val merchant: String, val item: String, val amount: String, val total: String, val tax: String, val fee: String)
    data class ApprovalText(val detail: String, val what: String, val title: String, val place: String = "", val dateTime: String = "", val summary: Summary? = null)

    fun summaryForPage(page: WebPageInfo?, target: String = ""): Summary {
        val parsed = parseLabeled(cleanMultiline(page?.text, 8000))
        val merchant = first(parsed.merchant).ifBlank { clean(page?.title, 120) }.ifBlank { host(page?.url) }.ifBlank { "this page" }
        val item = first(parsed.item).ifBlank { clean(page?.title, 120) }.ifBlank { clean(target, 120) }.ifBlank { "this item" }
        val amount0 = first(parsed.amount).ifBlank { first(parsed.price) }.ifBlank { first(parsed.total) }
        val amount = amount0.ifBlank {
            if (NO_CHARGE_RE.containsMatchIn(cleanMultiline(page?.text, 8000))) NO_CHARGE else PRICE_NOT_SHOWN
        }
        return Summary(merchant, item, clean(amount, 80), clean(first(parsed.total), 80), clean(first(parsed.tax), 80), clean(first(parsed.fee), 80))
    }

    fun bookingApproval(page: WebPageInfo?, target: String, typed: List<WebActions.TypedValue>): ApprovalText {
        val place = siteName(page)
        val lines = ArrayList<String>()
        lines.add("Place: $place")
        lines.add("Page address: ${clean(page?.url, 300).ifBlank { "(no address)" }}")
        lines.add("Button: ${clean(target, 120).ifBlank { "(unnamed button)" }}")
        fun findBy(re: Regex): String = typed.firstOrNull { re.containsMatchIn(it.label) && it.value.isNotBlank() }?.value?.let { clean(it, 80) }.orEmpty()
        val date = findBy(Regex("\\b(?:date|day|when|arrival)\\b", RegexOption.IGNORE_CASE))
        val time = findBy(Regex("\\b(?:time|hour)\\b", RegexOption.IGNORE_CASE))
        val party = findBy(Regex("\\b(?:party|guests?|people|attendees|pax|size)\\b", RegexOption.IGNORE_CASE))
        if (date.isNotBlank() || time.isNotBlank()) lines.add("Date and time: ${date.ifBlank { "date not chosen" }}${if (time.isNotBlank()) " at $time" else ""}")
        else lines.add("Item: $place")
        if (party.isNotBlank()) lines.add("Party size: $party")
        lines.addAll(typedValueLines(typed))
        lines.addAll(priceLines(page))
        val warn = recurringWarn(page, target, typed)
        if (warn.isNotBlank()) lines.add(warn)
        val whenText = if (date.isNotBlank() || time.isNotBlank()) "${date}${if (time.isNotBlank()) " at $time" else ""}".trim() else place
        return ApprovalText(lines.joinToString("\n"), "Confirm booking on $place", place, place, whenText)
    }

    fun paymentApproval(page: WebPageInfo?, target: String, typed: List<WebActions.TypedValue> = emptyList()): ApprovalText {
        val s = summaryForPage(page, target)
        val lines = ArrayList<String>()
        lines.add("Merchant: ${s.merchant}")
        lines.add("Item: ${s.item}")
        lines.add("Amount: ${s.amount}")
        if (s.total.isNotBlank()) lines.add("Total: ${s.total}")
        if (s.tax.isNotBlank()) lines.add("Tax: ${s.tax}")
        if (s.fee.isNotBlank()) lines.add("Fees: ${s.fee}")
        lines.add("Page: ${clean(page?.title, 120).ifBlank { "this page" }}")
        lines.add("Page address: ${clean(page?.url, 300).ifBlank { "(no address)" }}")
        val warn = recurringWarn(page, target, typed)
        if (warn.isNotBlank()) lines.add(warn)
        return ApprovalText(lines.joinToString("\n"), "Approve payment to ${s.merchant}", s.merchant, summary = s)
    }

    fun paymentHandoffDetail(page: WebPageInfo?, target: String = ""): String {
        val s = summaryForPage(page, target)
        val lines = ArrayList<String>()
        lines.add("Merchant: ${s.merchant}")
        lines.add("Item: ${s.item}")
        lines.add("Amount: ${s.amount}")
        if (s.total.isNotBlank()) lines.add("Total: ${s.total}")
        lines.add("Page address: ${clean(page?.url, 300).ifBlank { "(no address)" }}")
        lines.add(PAYMENT_NO_CARD)
        lines.add("Rook stopped and left the payment page open for you. Finish the payment yourself on the page.")
        return lines.joinToString("\n")
    }

    fun fillBookingScript(raw: BookingDetails): String {
        val d = normalizeDetails(raw)
        val payload = JSONObject().apply {
            put("name", d.name); put("email", d.email); put("phone", d.phone)
            put("date", d.date); put("time", d.time); put("partySize", d.partySize)
        }.toString()
        return """(function(details){try{
    var clean=function(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();};
    var vis=function(e){try{var r=e.getBoundingClientRect();var s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}catch(x){return false;}};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=clean(l.innerText||l.textContent);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=clean(anc.innerText||anc.textContent);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\s+/).map(function(id){var n=document.getElementById(id);return n?clean(n.innerText||n.textContent):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var setv=function(el,v){try{el.focus();var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;var desc=Object.getOwnPropertyDescriptor(proto,'value');if(desc&&desc.set)desc.set.call(el,v);else el.value=v;}catch(x){el.value=v;}el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    var els=Array.prototype.slice.call(document.querySelectorAll('input,select,textarea'));
    var filled=[];var used={};
    for(var i=0;i<els.length;i++){
      var el=els[i];if(!vis(el)||el.disabled||el.readOnly)continue;
      var type=(el.getAttribute('type')||el.type||'text').toLowerCase();
      if(['hidden','password','file','checkbox','radio','submit','button','image','reset'].indexOf(type)>=0)continue;
      var desc=[labelFor(el),el.getAttribute('aria-label')||'',el.getAttribute('placeholder')||'',el.getAttribute('name')||'',el.id||'',el.getAttribute('autocomplete')||''].join(' ').toLowerCase();
      var kind='';
      if(type==='email'||/\b(email|e-mail)\b/.test(desc))kind='email';
      else if(type==='tel'||/\b(phone|mobile|telephone|tel)\b/.test(desc))kind='phone';
      else if(type==='date'||/\b(date|day|when|reservation date|booking date|arrival date)\b/.test(desc))kind='date';
      else if(type==='time'||/\b(time|hour|booking time|arrival time)\b/.test(desc))kind='time';
      else if(/\b(party|party size|guests?|people|attendees|pax)\b/.test(desc))kind='partySize';
      else if(/\b(full name|your name|guest name|customer name|^name$|name)\b/.test(desc)&&!/\b(company|business|restaurant|card|user|email|phone|date|time|party|search)\b/.test(desc))kind='name';
      if(!kind||!details[kind]||used[kind])continue;
      var value=details[kind];
      if(el.tagName==='SELECT'){
        var opts=Array.prototype.slice.call(el.options||[]);
        var want=clean(value).toLowerCase();
        var pick=opts.filter(function(o){return clean(o.textContent).toLowerCase()===want;})[0]||opts.filter(function(o){var t=clean(o.textContent).toLowerCase();return t===want+' guests'||t===want+' people'||t.indexOf(want)===0||String(o.value)===want;})[0];
        if(!pick)continue;
        el.value=pick.value;pick.selected=true;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
        filled.push({label:labelFor(el)||clean(pick.textContent),value:clean(pick.textContent)});
      } else {
        setv(el,value);
        filled.push({label:labelFor(el)||el.getAttribute('name')||el.id||kind,value:value});
      }
      used[kind]=true;
    }
    return JSON.stringify({ok:true,filled:filled});
  }catch(e){return JSON.stringify({ok:false,filled:[],error:'could not fill the booking form'});}})($payload)"""
    }

    fun fillPaymentScript(card: PaymentCard): String {
        val payload = JSONObject().apply {
            put("number", card.number); put("expiry", card.expiry); put("cvc", card.cvc); put("nameOnCard", card.nameOnCard)
        }.toString()
        return """(function(card){try{
    var clean=function(s){return String(s==null?'':s).replace(/\s+/g,' ').trim();};
    var vis=function(e){try{var r=e.getBoundingClientRect();var s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}catch(x){return false;}};
    var labelFor=function(el){
      if(el.id){try{var l=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(l){var t=clean(l.innerText||l.textContent);if(t)return t;}}catch(e){}}
      var anc=el.closest?el.closest('label'):null;if(anc){var at=clean(anc.innerText||anc.textContent);if(at)return at;}
      var lb=el.getAttribute&&el.getAttribute('aria-labelledby');
      if(lb){var parts=lb.split(/\s+/).map(function(id){var n=document.getElementById(id);return n?clean(n.innerText||n.textContent):'';}).filter(Boolean);if(parts.length)return parts.join(' ');}
      return '';
    };
    var setv=function(el,v){try{el.focus();var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;var desc=Object.getOwnPropertyDescriptor(proto,'value');if(desc&&desc.set)desc.set.call(el,v);else el.value=v;}catch(x){el.value=v;}el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
    var els=Array.prototype.slice.call(document.querySelectorAll('input'));
    var filled=[];var used={};
    for(var i=0;i<els.length;i++){
      var el=els[i];if(!vis(el)||el.disabled||el.readOnly)continue;
      var type=(el.getAttribute('type')||el.type||'text').toLowerCase();
      if(['hidden','password','file','checkbox','radio','submit','button','image','reset'].indexOf(type)>=0)continue;
      var desc=[labelFor(el),el.getAttribute('aria-label')||'',el.getAttribute('placeholder')||'',el.getAttribute('name')||'',el.id||'',el.getAttribute('autocomplete')||''].join(' ').toLowerCase();
      var kind='';
      if(/\b(cvc|cvv|cvc2|security code|cvv code|card security)\b/.test(desc))kind='cvc';
      else if(/\b(expiry|expiration|exp date|expiration date|exp month|exp year|mm\/yy|mm\/yyyy|valid thru)\b/.test(desc)||/\bexp\b/.test(desc))kind='expiry';
      else if(/\b(name on card|cardholder|card holder|name on account|cc-name)\b/.test(desc)||/\bcc-name\b/.test(desc))kind='nameOnCard';
      else if(/\b(card number|card no|credit card|debit card|cc-number|cardnumber|card_number|card-number)\b/.test(desc)||/\bcc-number\b/.test(desc)||(/(^|[^a-z])(ccnum|cardnum|card_number)([^a-z]|$)/.test(desc)))kind='number';
      if(!kind||!card[kind]||used[kind])continue;
      setv(el,String(card[kind]));
      filled.push(kind==='number'?'Card number':kind==='nameOnCard'?'Name on card':kind==='expiry'?'Expiry':'CVC');
      used[kind]=true;
    }
    return JSON.stringify({ok:true,filled:filled});
  }catch(e){return JSON.stringify({ok:false,filled:[],error:'could not fill the payment form'});}})($payload)"""
    }
}

data class BookingDetails(
    val name: String = "",
    val email: String = "",
    val phone: String = "",
    val date: String = "",
    val time: String = "",
    val partySize: String = ""
)

data class PaymentCard(
    val nameOnCard: String = "",
    val number: String = "",
    val expiry: String = "",
    val cvc: String = "",
    val last4: String = ""
)

data class FillResult(val ok: Boolean, val filled: List<WebActions.TypedValue> = emptyList(), val error: String = "")

data class PaymentCardPublic(val nameOnCard: String, val last4: String, val cardLine: String, val nameLine: String)

data class BookingRow(
    val id: Long = 0L,
    val place: String = "",
    val dateTime: String = "",
    val what: String = "",
    val status: String = BookingRules.STATUS_BOOKED,
    val pageUrl: String = "",
    val price: String = "",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
    val botId: Long = 1L
)

data class PaymentRow(
    val id: Long = 0L,
    val merchant: String = "",
    val item: String = "",
    val amount: String = "",
    val total: String = "",
    val last4: String = "",
    val status: String = BookingRules.PAYMENT_STATUS_APPROVED,
    val pageUrl: String = "",
    val createdAt: Long = 0L,
    val botId: Long = 1L
)

/** Encrypted payment card in vault_meta. Plain number, expiry and CVC never touch SQLite. */
class PaymentCardStore(private val db: MemoryDb, private val cipher: VaultCipher = AndroidVaultCipher()) {
    private val key = "payment_card_enc"

    fun hasCard(): Boolean = !db.vaultMeta(key).isNullOrBlank()

    fun set(raw: PaymentCard): Pair<Boolean, String> {
        val (ok, card) = BookingRules.validateCard(raw)
        if (!ok) return Pair(false, BookingRules.PAYMENT_REQUIRED)
        return try {
            val json = JSONObject().apply {
                put("nameOnCard", card.nameOnCard); put("number", card.number)
                put("expiry", card.expiry); put("cvc", card.cvc); put("last4", card.last4)
            }.toString()
            db.setVaultMeta(key, cipher.encrypt(json))
            Pair(true, BookingRules.PAYMENT_SAVED)
        } catch (e: Exception) {
            Pair(false, "Payment card encryption is unavailable on this machine. Nothing was stored.")
        }
    }

    fun card(): PaymentCard? {
        val enc = db.vaultMeta(key) ?: return null
        return try {
            val o = JSONObject(cipher.decrypt(enc))
            PaymentCard(o.optString("nameOnCard"), o.optString("number"), o.optString("expiry"), o.optString("cvc"), o.optString("last4"))
        } catch (e: Exception) { null }
    }

    fun publicCard(): PaymentCardPublic? = BookingRules.publicCard(card())

    fun clear() { db.setVaultMeta(key, "") }
}
