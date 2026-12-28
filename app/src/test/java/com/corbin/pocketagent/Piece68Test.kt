package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class Piece68Test {
    private fun call(name: String, args: JSONObject = JSONObject()) = ToolCall(name, args)
    private fun tempDir(): File = Files.createTempDirectory("rook-p68").toFile()

    @After
    fun clearGate() {
        ApprovalBridge.gate = null
        ApprovalBridge.autoApprove = false
        WebActionJournal.clear()
    }

    private fun bookingPage() = WebPageInfo(
        "http://127.0.0.1:47068/book.html",
        "Harbor Bicycle Works - Booking",
        "Book a repair slot\nFull name\nEmail\nPhone\nDate\nTime\nParty size\nPrice: $65.00\nDeposit: $20.00",
        buttons = listOf("Book now")
    )

    private fun paymentPage(extra: String = "") = WebPageInfo(
        "http://127.0.0.1:47068/pay.html",
        "Cedar Lane Market - Payment",
        "Pay securely with your card\nMerchant: Cedar Lane Market\nItem: Weekly grocery box\nAmount: $42.50\nTax: $3.19\nFee: $1.00\nTotal: $46.69$extra"
    )

    @Test
    fun myDetailsAndCardRulesMatchDesktopAndNeverShowSecretsBack() {
        assertEquals("My details", BookingRules.MY_DETAILS_TITLE)
        assertEquals("no payment card saved", BookingRules.PAYMENT_NO_CARD)
        assertEquals("filled payment details (hidden)", BookingRules.PAYMENT_FILLED_LINE)
        assertEquals("price not shown on this page", BookingRules.PRICE_NOT_SHOWN)
        assertEquals("Cancel this booking", BookingRules.CANCEL_BOOKING)
        val (badOk, _) = BookingRules.validDetails(BookingDetails("Corbin", "bad", "555"))
        assertFalse(badOk)
        val (ok, d) = BookingRules.validDetails(BookingDetails("Corbin Hale", "corbin@example.com", "555-0100", "2027-01-15", "10:30", "2"))
        assertTrue(ok)
        assertEquals("2", d.partySize)
        assertFalse(BookingRules.validateCard(PaymentCard("", "4242424242424242", "12/28", "123")).first)
        assertFalse(BookingRules.validateCard(PaymentCard("Corbin", "4242", "12/28", "123")).first)
        assertFalse(BookingRules.validateCard(PaymentCard("Corbin", "4242424242424242", "13/28", "123")).first)
        assertFalse(BookingRules.validateCard(PaymentCard("Corbin", "4242424242424242", "12/28", "12")).first)
        val (cardOk, card) = BookingRules.validateCard(PaymentCard("Corbin Hale", "4242 4242 4242 4242", "12/28", "987"))
        assertTrue(cardOk)
        assertEquals("4242", card.last4)
        assertEquals("12/28", card.expiry)
        val pub = BookingRules.publicCard(card)
        assertNotNull(pub)
        assertEquals("Card: •••• 4242", pub!!.cardLine)
        assertEquals("Name on card: Corbin Hale", pub.nameLine)
        assertFalse(pub.toString().contains("4242424242424242"))
        assertFalse(pub.toString().contains("987"))
        val script = BookingRules.fillBookingScript(d)
        assertTrue(script.contains("Corbin Hale"))
        assertTrue(script.contains("corbin@example.com"))
        assertTrue(script.contains("partySize"))
        assertTrue(BookingRules.sensitiveLabel("Name on card"))
        assertTrue(BookingRules.sensitiveLabel("CVC"))
        assertFalse(BookingRules.sensitiveLabel("Email"))
    }

    @Test
    fun exactPriceLinesRecurringWarningsAndApprovalDetails() {
        assertEquals(listOf("Price: $65.00", "Deposit: $20.00", "Total: $65.00"), BookingRules.priceLines(WebPageInfo("u", "t", "Price: $65.00\nDeposit: $20.00\nTotal: $65.00")))
        assertEquals(listOf("Price: no charge"), BookingRules.priceLines(WebPageInfo("u", "t", "This class is no charge for members.")))
        assertEquals(listOf("Price: price not shown on this page"), BookingRules.priceLines(WebPageInfo("u", "t", "Book a table for two.")))
        val b = BookingRules.bookingApproval(bookingPage(), "Book now", listOf(
            WebActions.TypedValue("Full name", "Corbin Hale"),
            WebActions.TypedValue("Email", "corbin@example.com"),
            WebActions.TypedValue("Phone", "555-0100"),
            WebActions.TypedValue("Date", "2027-01-15"),
            WebActions.TypedValue("Time", "10:30"),
            WebActions.TypedValue("Party size", "2")
        ))
        for (line in listOf("Place: Harbor Bicycle Works - Booking", "Page address: http://127.0.0.1:47068/book.html", "Button: Book now", "Date and time: 2027-01-15 at 10:30", "Party size: 2", "- Full name: Corbin Hale", "- Email: corbin@example.com", "- Phone: 555-0100", "Price: $65.00", "Deposit: $20.00")) {
            assertTrue("missing: $line", b.detail.contains(line))
        }
        val noPrice = BookingRules.bookingApproval(bookingPage().copy(text = "Book a repair slot"), "Book now", emptyList())
        assertTrue(noPrice.detail.contains("Price: price not shown on this page"))
        val p = BookingRules.paymentApproval(paymentPage(), "")
        for (line in listOf("Merchant: Cedar Lane Market", "Item: Weekly grocery box", "Amount: $42.50", "Total: $46.69", "Tax: $3.19", "Fees: $1.00")) assertTrue("missing: $line", p.detail.contains(line))
        assertEquals(BookingRules.WARNING_RECURRING, BookingRules.recurringWarn(paymentPage("\nRecurring subscription renews monthly. No refunds."), "Pay now"))
        assertEquals(BookingRules.WARNING_RECURRING, BookingRules.recurringWarn(bookingPage().copy(title = "Refundable booking"), "Book now"))
        assertEquals("", BookingRules.recurringWarn(bookingPage(), "Book now"))
        assertTrue(BookingRules.isPaymentLike(paymentPage()))
        assertTrue(BookingRules.isBookingAction("click", "Book now", bookingPage(), emptyList(), "ordering or booking on the page"))
        assertFalse(BookingRules.isBookingAction("click", "Pay now", paymentPage(), emptyList(), "paying or buying on the page"))
        val handoff = BookingRules.paymentHandoffDetail(paymentPage())
        assertTrue(handoff.contains("no payment card saved"))
        assertTrue(handoff.contains("Total: $46.69"))
        assertTrue(handoff.contains("left the payment page open"))
        for (label in listOf("Card number", "Name on card", "Cardholder name", "CVV", "CVC", "Expiry", "Security code")) {
            assertEquals("using a payment page", WebActions.stopReason("type_into", label, WebActions.ActionDetail(page = paymentPage())))
        }
        assertEquals("entering payment details", WebActions.stopReason("type_into", "Card number", WebActions.ActionDetail(page = bookingPage())))
        assertEquals("submitting a form", WebActions.stopReason("click", "Submit", WebActions.ActionDetail(page = bookingPage(), elementType = "submit")))
        val copy = WebActions.approvalDetails("click", "Pay now", paymentPage(), listOf(
            WebActions.TypedValue("Card number", "4242424242424242"),
            WebActions.TypedValue("CVC", "987"),
            WebActions.TypedValue("Email", "corbin@example.com")
        ), "paying or buying on the page")
        assertFalse(copy.detail.contains("4242424242424242"))
        assertFalse(copy.detail.contains("987"))
        assertTrue(copy.detail.contains("Card number: (hidden)"))
        assertTrue(copy.detail.contains("CVC: (hidden)"))
        assertTrue(copy.detail.contains("Email: corbin@example.com"))
        assertTrue(BotPermissions.TOOL_NAMES.contains("booking_fill"))
        assertTrue(BotPermissions.TOOL_NAMES.contains("payment_use"))
        assertEquals("high", ApprovalInboxRules.riskFor("payment_use", "Approve payment"))
        assertEquals("payment", AutoReviewRules.actionTypeFor(ApprovalRequest("payment_use", "Approve payment", "Cedar Lane Market", "", "{}")))
        assertTrue(AutoReviewRules.isRestricted("payment"))
    }

    @Test
    fun memoryMyDetailsBookingsPaymentsAndAbliteratedWritesNothing() {
        val backend = InMemoryBackend()
        var now = 1000L
        val memory = MemoryService(backend, clock = { now++ })
        val (ok, msg) = memory.saveMyDetails(BookingDetails("Corbin Hale", "corbin@example.com", "555-0100", "2027-01-15", "10:30", "2"))
        assertTrue(ok)
        assertEquals(BookingRules.MY_DETAILS_SAVED, msg)
        assertEquals("corbin@example.com", memory.myDetails().email)
        assertEquals("2", memory.myDetails().partySize)
        val saved = memory.addBooking(BookingRow(place = "Harbor Bicycle Works", dateTime = "2027-01-15 at 10:30", what = "Confirm booking", pageUrl = "http://127.0.0.1/book.html", price = "Price: $65.00"))
        assertNotNull(saved)
        assertEquals("booked", saved!!.status)
        assertEquals("cancelled", memory.updateBookingStatus(saved.id, "cancelled")!!.status)
        val pay = memory.addPayment(PaymentRow(merchant = "Cedar Lane Market", item = "Weekly grocery box", amount = "$42.50", total = "$46.69", last4 = "xxxx4242", pageUrl = "http://127.0.0.1/pay.html"))
        assertNotNull(pay)
        assertEquals("4242", pay!!.last4)
        assertEquals("approved", pay.status)
        assertEquals(1, memory.bookings().size)
        assertEquals(1, memory.payments().size)
        val off = MemoryService(backend, incognito = { true })
        assertEquals(false, off.saveMyDetails(BookingDetails("X", "x@example.com", "1")).first)
        assertTrue(off.bookings().isEmpty())
        assertTrue(off.payments().isEmpty())
        assertEquals(null, off.addPayment(PaymentRow(merchant = "X", amount = "$1")))
    }

    private class FakeWeb(var page: WebPageInfo) : WebOps {
        var fillBookingCalls = 0
        var fillPaymentCalls = 0
        var clicked = mutableListOf<String>()
        var fillPaymentResult: FillResult = FillResult(true, listOf(WebActions.TypedValue("Card number", "")))
        override suspend fun open(url: String) = PageInfo(url, page.title, page.text, null)
        override suspend fun readPage() = page.text
        override suspend fun click(target: String) = "Clicked \"$target\"."
        override suspend fun typeInto(field: String, text: String) = "Typed into \"$field\"."
        override suspend fun scroll(direction: String) = "Scrolled."
        override suspend fun waitFor(ms: Long?, text: String?) = "Waited."
        override suspend fun goBack() = "Back."
        override suspend fun describe() = page.title
        override suspend fun uploadFile(field: String, file: File) = "Uploaded."
        override suspend fun snapshot(): WebPageInfo? = page
        override suspend fun inspect(action: String, target: String): WebActions.LocatorResult? {
            return WebActions.LocatorResult(true, false, WebActions.LocatorCandidate(1, label = target, elementType = if (target.contains("Book")) "button" else "link"), "label", 1)
        }
        override suspend fun exactClick(target: String): String {
            clicked.add(target)
            if (target.contains("cancel", true)) page = page.copy(text = page.text + "\nCancelled.")
            return "Clicked \"$target\"."
        }
        override suspend fun fillBookingDetails(details: BookingDetails): FillResult {
            fillBookingCalls++
            return FillResult(true, listOf(
                WebActions.TypedValue("Full name", details.name),
                WebActions.TypedValue("Email", details.email),
                WebActions.TypedValue("Phone", details.phone),
                WebActions.TypedValue("Date", details.date),
                WebActions.TypedValue("Time", details.time),
                WebActions.TypedValue("Party size", details.partySize)
            ))
        }
        override suspend fun fillPaymentDetails(card: PaymentCard): FillResult {
            fillPaymentCalls++
            return fillPaymentResult
        }
    }

    private class FakePayment(var pub: PaymentCardPublic?, var last4: String = "4242") : PaymentToolOps {
        var publicCalls = 0
        var useCalls = 0
        override suspend fun publicCard(): PaymentCardPublic? { publicCalls++; return pub }
        override suspend fun use(): PaymentUseResult { useCalls++; return PaymentUseResult(true, last4) }
    }

    private fun runner(web: FakeWeb, memory: MemoryService, payment: PaymentToolOps = FakePayment(null)): ToolRunner {
        val dir = tempDir()
        return ToolRunner(memory = memory, files = FileStore(dir, dir), web = web, paymentOps = payment, incognito = { memory.isIncognito() })
    }

    @Test
    fun bookingFillAndClickApprovalShowsExactValuesPriceDenyAndCancel() = runBlocking {
        val memory = MemoryService(InMemoryBackend())
        memory.saveMyDetails(BookingDetails("Corbin Hale", "corbin@example.com", "555-0100", "2027-01-15", "10:30", "2"))
        val web = FakeWeb(bookingPage())
        val tools = runner(web, memory)
        val requests = mutableListOf<ApprovalRequest>()
        var allow = false
        ApprovalBridge.gate = ApprovalGate(null, { false }, { 5000L }, show = { req, _ -> requests.add(req); if (req.tool == "booking_confirm") allow else true })
        val fill = tools.run(call("booking_fill"))
        assertTrue(fill.ok)
        assertEquals(1, web.fillBookingCalls)
        assertEquals("filled booking details", tools.webActionLog.last().line)
        assertTrue(fill.text.contains("Corbin Hale"))
        val deny = tools.run(call("click", JSONObject().put("target", "Book now")))
        assertFalse(deny.ok)
        assertEquals(BookingRules.BOOKING_DENIED_LINE, deny.text)
        assertTrue(memory.bookings().isEmpty())
        val req = requests.first { it.tool == "booking_confirm" }
        for (line in listOf("Place: Harbor Bicycle Works - Booking", "Page address: http://127.0.0.1:47068/book.html", "Button: Book now", "Date and time: 2027-01-15 at 10:30", "Party size: 2", "- Full name: Corbin Hale", "- Email: corbin@example.com", "- Phone: 555-0100", "Price: $65.00", "Deposit: $20.00")) {
            assertTrue("missing: $line", req.detail.contains(line))
        }
        allow = true
        val ok = tools.run(call("click", JSONObject().put("target", "Book now")))
        assertTrue(ok.ok)
        val list = memory.bookings()
        assertEquals(1, list.size)
        assertEquals("Harbor Bicycle Works - Booking", list[0].place)
        assertEquals("2027-01-15 at 10:30", list[0].dateTime)
        assertEquals("booked", list[0].status)
        assertTrue(list[0].price.contains("Price: $65.00"))
        val cancel = tools.run(call("click", JSONObject().put("target", "Cancel booking")))
        assertTrue(cancel.ok)
        assertEquals("cancelled", memory.bookings()[0].status)
    }

    @Test
    fun paymentNoCardHandoffAndWithCardHiddenApprovalAndDeny() = runBlocking {
        val secret = "4242424242424242"
        val cvc = "987"
        val memory = MemoryService(InMemoryBackend())
        val web = FakeWeb(paymentPage())
        val noCard = FakePayment(null)
        val handoffTools = runner(web, memory, noCard)
        val requests = mutableListOf<ApprovalRequest>()
        ApprovalBridge.gate = ApprovalGate(null, { false }, { 5000L }, show = { req, _ -> requests.add(req); true })
        val handoff = handoffTools.run(call("payment_use"))
        assertTrue(handoff.ok)
        assertTrue(handoff.text.contains("no payment card saved"))
        assertTrue(handoff.text.contains("left the payment page open"))
        val handoffReq = requests.first { it.tool == "payment_handoff" }
        assertTrue(handoffReq.detail.contains("no payment card saved"))
        assertTrue(handoffReq.detail.contains("Merchant: Cedar Lane Market"))
        assertTrue(handoffReq.detail.contains("Total: $46.69"))
        assertEquals(0, web.fillPaymentCalls)
        assertEquals(0, noCard.useCalls)
        assertTrue(memory.payments().isEmpty())

        val card = FakePayment(PaymentCardPublic("Corbin Hale", "4242", "Card: •••• 4242", "Name on card: Corbin Hale"))
        val tools = runner(web, memory, card)
        requests.clear()
        var allow = false
        ApprovalBridge.gate = ApprovalGate(null, { false }, { 5000L }, show = { req, _ -> requests.add(req); if (req.tool == "payment_use") allow else true })
        val denied = tools.run(call("payment_use"))
        assertFalse(denied.ok)
        assertEquals(BookingRules.PAYMENT_DENIED_LINE, denied.text)
        assertEquals(0, card.useCalls)
        assertTrue(memory.payments().isEmpty())
        val req = requests.first { it.tool == "payment_use" }
        assertEquals(BookingRules.PAYMENT_APPROVE, req.action)
        for (line in listOf("Merchant: Cedar Lane Market", "Item: Weekly grocery box", "Amount: $42.50", "Total: $46.69", "Tax: $3.19", "Fees: $1.00")) assertTrue("missing: $line", req.detail.contains(line))
        for (bit in listOf(secret, cvc, "12/28")) {
            assertFalse(req.detail.contains(bit))
            assertFalse(req.payloadJson().contains(bit))
        }
        allow = true
        val ok = tools.run(call("payment_use"))
        assertTrue(ok.ok)
        assertEquals(1, card.useCalls)
        assertFalse(ok.text.contains(secret))
        assertFalse(ok.text.contains(cvc))
        assertTrue(tools.webActionLog.any { it.line == "filled payment details (hidden)" })
        assertFalse(WebActionJournal.snapshotJson().contains(secret))
        assertFalse(WebActionJournal.snapshotJson().contains(cvc))
        val rows = memory.payments()
        assertEquals(1, rows.size)
        assertEquals("Cedar Lane Market", rows[0].merchant)
        assertEquals("$42.50", rows[0].amount)
        assertEquals("$46.69", rows[0].total)
        assertEquals("4242", rows[0].last4)
        assertEquals("approved", rows[0].status)
    }

    @Test
    fun abliteratedBlocksBookingFillAndPaymentAndPaymentNeverAutoApproved() = runBlocking {
        val memory = MemoryService(InMemoryBackend(), incognito = { true })
        val web = FakeWeb(paymentPage())
        val payment = FakePayment(PaymentCardPublic("Corbin Hale", "4242", "Card: •••• 4242", "Name on card: Corbin Hale"))
        val tools = runner(web, memory, payment)
        val pay = tools.run(call("payment_use"))
        assertFalse(pay.ok)
        assertEquals(BookingRules.PAYMENT_OFF, pay.text)
        assertEquals(0, payment.publicCalls)
        val book = tools.run(call("booking_fill"))
        assertFalse(book.ok)
        assertEquals(BookingRules.ABL_OFF_BODY, book.text)
        assertEquals(0, web.fillBookingCalls)
        assertEquals(0, web.fillPaymentCalls)
        // Even with a permissive reviewer gate, the payment tool is never auto-approved.
        var showCalls = 0
        ApprovalBridge.gate = ApprovalGate(null, { false }, { 5000L }, reviewer = { "APPROVE" }, show = { _, _ -> showCalls++; true })
        ApprovalBridge.autoApprove = false
        val req = ApprovalRequest(BookingRules.PAYMENT_TOOL, "Approve payment", "Cedar Lane Market", "Total: $46.69", "{}")
        val decision = ApprovalBridge.gate!!.decide(req)
        assertTrue(decision.allowed)
        assertEquals(1, showCalls)
        assertFalse(decision.auto)
    }
}
