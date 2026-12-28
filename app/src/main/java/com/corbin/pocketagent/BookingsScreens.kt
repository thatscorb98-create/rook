package com.corbin.pocketagent

import android.content.Intent
import android.text.InputType
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Piece 68: My details, saved once in Settings. Plain fields, one place. */
class MyDetailsActivity : RookScreen(BookingRules.MY_DETAILS_TITLE) {
    private lateinit var db: MemoryDb
    private lateinit var memory: MemoryService
    private var messageText = ""
    private var inputs: Map<String, EditText> = emptyMap()

    override fun onCreateScreen() {
        db = MemoryDb(this)
        memory = MemoryService(db, incognito = { mode == Mode.ABLITERATED })
        renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(messageText)
        if (mode == Mode.ABLITERATED) {
            column.addView(label(BookingRules.ABL_OFF, 17f, palette.textPrimary, true))
            column.addView(label(BookingRules.ABL_OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        column.addView(label(BookingRules.MY_DETAILS_HELP, 13.5f, palette.textSecondary))
        val d = memory.myDetails()
        val card = card()
        fun addField(key: String, hint: String, value: String, keyboard: Int = InputType.TYPE_CLASS_TEXT) {
            val e = field(hint, value)
            e.inputType = keyboard
            card.addView(e, gapTop(8))
            inputs = inputs + (key to e)
        }
        addField("name", "Full name", d.name)
        addField("email", "Email", d.email, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
        addField("phone", "Phone", d.phone, InputType.TYPE_CLASS_PHONE)
        addField("date", "Default date", d.date)
        addField("time", "Default time", d.time)
        addField("partySize", "Party size", d.partySize, InputType.TYPE_CLASS_NUMBER)
        val save = button(BookingRules.MY_DETAILS_SAVE, true)
        save.setOnClickListener {
            val payload = BookingDetails(
                name = inputs["name"]?.text?.toString().orEmpty(),
                email = inputs["email"]?.text?.toString().orEmpty(),
                phone = inputs["phone"]?.text?.toString().orEmpty(),
                date = inputs["date"]?.text?.toString().orEmpty(),
                time = inputs["time"]?.text?.toString().orEmpty(),
                partySize = inputs["partySize"]?.text?.toString().orEmpty()
            )
            val (ok, msg) = memory.saveMyDetails(payload)
            messageText = msg
            if (ok) closeKeyboard()
            renderNow()
        }
        card.addView(save, gapTop(12))
        addCard(card)
    }
}

/** Piece 68: one saved payment card. Only the last 4 are ever shown back. */
class PaymentCardActivity : RookScreen(BookingRules.PAYMENT_TITLE) {
    private lateinit var db: MemoryDb
    private lateinit var store: PaymentCardStore
    private var messageText = ""

    override fun onCreateScreen() {
        db = MemoryDb(this)
        store = PaymentCardStore(db)
        renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(messageText)
        if (mode == Mode.ABLITERATED) {
            column.addView(label(BookingRules.PAYMENT_OFF, 17f, palette.textPrimary, true))
            column.addView(label(BookingRules.PAYMENT_OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        column.addView(label(BookingRules.PAYMENT_HELP, 13.5f, palette.textSecondary))
        val pub = try { store.publicCard() } catch (e: Exception) { null }
        val saved = pub?.let { "${it.cardLine} · ${it.nameLine}" } ?: BookingRules.PAYMENT_NO_CARD
        val status = card()
        status.addView(label(saved, 15f, palette.textOnCard, true))
        addCard(status)

        val form = card()
        val name = field("Name on card")
        val number = field("Card number").apply { inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD }
        val expiry = field("Expiry")
        val cvc = field("CVC").apply { inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD }
        form.addView(name, gapTop(8))
        form.addView(number, gapTop(8))
        form.addView(expiry, gapTop(8))
        form.addView(cvc, gapTop(8))
        val save = button(BookingRules.PAYMENT_SAVE, true)
        save.setOnClickListener {
            val (ok, msg) = store.set(PaymentCard(name.text.toString(), number.text.toString(), expiry.text.toString(), cvc.text.toString()))
            messageText = msg
            if (ok) closeKeyboard()
            renderNow()
        }
        form.addView(save, gapTop(12))
        addCard(form)
    }
}

/** Piece 68: Bookings list with Cancel this booking (opens the page for Rook or Corbin). */
class BookingsActivity : RookScreen(BookingRules.BOOKINGS_TITLE) {
    private lateinit var memory: MemoryService
    private var messageText = ""

    override fun onCreateScreen() {
        memory = MemoryService(MemoryDb(this), incognito = { mode == Mode.ABLITERATED })
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(messageText)
        if (mode == Mode.ABLITERATED) {
            column.addView(label(BookingRules.ABL_OFF, 17f, palette.textPrimary, true))
            column.addView(label(BookingRules.ABL_OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        column.addView(label(BookingRules.BOOKINGS_LEAD, 13.5f, palette.textSecondary))
        val rows = memory.bookings()
        if (rows.isEmpty()) {
            val empty = card()
            empty.addView(label(BookingRules.BOOKINGS_EMPTY, 14f, palette.textSecondary))
            addCard(empty)
            return
        }
        for (b in rows) {
            val c = card()
            c.addView(label(b.place.ifBlank { "Booking" }, 16f, palette.textOnCard, true))
            if (b.what.isNotBlank()) c.addView(label(b.what, 14f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            c.addView(label("Date and time: ${b.dateTime.ifBlank { "not set" }}", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            if (b.price.isNotBlank()) c.addView(label(b.price, 13.5f, palette.textOnCard).apply { layoutParams = gapTop(4) })
            c.addView(label("Status: ${b.status}", 13.5f, palette.textOnCard, true).apply { layoutParams = gapTop(6) })
            if (b.pageUrl.isNotBlank()) {
                val open = button("Open page", false)
                open.setOnClickListener { startActivity(Intent(this, BrowserActivity::class.java).putExtra("url", b.pageUrl).putExtra("mode", mode.name)) }
                c.addView(open, gapTop(8))
                val cancel = button(BookingRules.CANCEL_BOOKING, false)
                cancel.setOnClickListener {
                    startActivity(Intent(this, BrowserActivity::class.java)
                        .putExtra("url", b.pageUrl)
                        .putExtra("mode", mode.name)
                        .putExtra("cancel_booking_id", b.id))
                    messageText = BookingRules.CANCEL_OPENED
                    Toast.makeText(this, messageText, Toast.LENGTH_LONG).show()
                    renderNow()
                }
                c.addView(cancel, gapTop(8))
            }
            addCard(c)
        }
    }
}

/** Piece 68: Payments log. Real data only, last 4 only, plain empty state. */
class PaymentsActivity : RookScreen(BookingRules.PAYMENTS_TITLE) {
    private lateinit var memory: MemoryService

    override fun onCreateScreen() {
        memory = MemoryService(MemoryDb(this), incognito = { mode == Mode.ABLITERATED })
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    private fun fmtDate(at: Long): String {
        if (at <= 0L) return ""
        return try { SimpleDateFormat("MMM d, yyyy HH:mm", Locale.US).format(Date(at)) } catch (e: Exception) { "" }
    }

    override fun renderNow() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            column.addView(label(BookingRules.ABL_OFF, 17f, palette.textPrimary, true))
            column.addView(label(BookingRules.ABL_OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        column.addView(label(BookingRules.PAYMENTS_LEAD, 13.5f, palette.textSecondary))
        val rows = memory.payments()
        if (rows.isEmpty()) {
            val empty = card()
            empty.addView(label(BookingRules.PAYMENTS_EMPTY, 14f, palette.textSecondary))
            addCard(empty)
            return
        }
        for (p in rows) {
            val c = card()
            c.addView(label(p.merchant.ifBlank { "Payment" }, 16f, palette.textOnCard, true))
            if (p.item.isNotBlank()) c.addView(label(p.item, 14f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            c.addView(label("Amount: ${p.amount}" + (if (p.total.isNotBlank()) " · Total: ${p.total}" else ""), 13.5f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            val date = fmtDate(p.createdAt)
            if (date.isNotBlank()) c.addView(label("Date: $date", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(4) })
            c.addView(label("Card: •••• ${p.last4}", 13.5f, palette.textOnCard).apply { layoutParams = gapTop(4) })
            c.addView(label("Status: ${p.status}", 13.5f, palette.textOnCard, true).apply { layoutParams = gapTop(6) })
            addCard(c)
        }
    }
}
