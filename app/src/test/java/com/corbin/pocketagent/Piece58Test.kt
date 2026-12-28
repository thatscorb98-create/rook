package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar

class Piece58Test {
    private fun fixtureFile(): File {
        val candidates = listOf(File("../fixtures/lrw-monthly-fixture.json"), File("fixtures/lrw-monthly-fixture.json"), File("repo46/fixtures/lrw-monthly-fixture.json"))
        return candidates.firstOrNull { it.exists() } ?: error("shared lrw-monthly-fixture.json not found")
    }
    private fun fx(): JSONObject = JSONObject(fixtureFile().readText())

    private fun hydrate(v: Any?): Any? {
        return when (v) {
            is JSONObject -> {
                val out = JSONObject()
                for (k in v.keys()) {
                    val x = v.opt(k)
                    if (k.endsWith("Local") && x is JSONArray) out.put(k.removeSuffix("Local"), LrwMonthly.localTime(x))
                    else out.put(k, hydrate(x))
                }
                out
            }
            is JSONArray -> JSONArray().apply { for (i in 0 until v.length()) put(hydrate(v.opt(i))) }
            else -> v
        }
    }

    private fun load(): Triple<JSONObject, JSONObject, Long> {
        val f = fx()
        val data = hydrate(f) as JSONObject
        val now = LrwMonthly.localTime(f.getJSONArray("nowLocal"))
        val ws = LrwRules.defaultWorkspace(now)
        ws.put("events", data.getJSONArray("events"))
        ws.put("leads", data.getJSONArray("leads"))
        ws.put("deals", data.getJSONArray("deals"))
        ws.put("drafts", data.getJSONArray("drafts"))
        return Triple(f, ws, now)
    }

    @Test
    fun monthlyTotalsMatchSharedFixtureCentsAndCounts() {
        val (f, ws, now) = load()
        val expected = f.getJSONObject("expected")
        val r = LrwMonthly.report(ws, now, 0, "Bob's Auto")
        assertEquals("Bob's Auto", r.getString("client"))
        assertEquals(expected.getString("monthKey"), r.getJSONObject("month").getString("key"))
        assertEquals(expected.getString("monthLabel"), r.getJSONObject("month").getString("label"))
        assertFalse(r.getBoolean("empty"))
        val totals = r.getJSONObject("totals")
        val expTotals = expected.getJSONObject("totals")
        for (k in expTotals.keys()) assertEquals("totals.$k", expTotals.getLong(k), totals.getLong(k))
        assertEquals(1, r.getJSONObject("previousTotals").getInt("leadsFound"))
        assertEquals(expected.getString("coverSentence"), r.getJSONObject("cover").getString("sentence"))
        assertEquals("Bob's Auto · November 2026 — " + expected.getString("coverSentence"), r.getString("coverLine"))
        val did = r.getJSONArray("did")
        val expDid = expected.getJSONArray("did")
        assertEquals(expDid.length(), did.length())
        for (i in 0 until expDid.length()) assertEquals(expDid.getString(i), did.getString(i))
        val money = r.getJSONArray("money")
        assertEquals("$450.00", money.getJSONObject(0).getString("value"))
        assertEquals("$450.00", money.getJSONObject(1).getString("value"))
        assertEquals("$199.00", money.getJSONObject(2).getString("value"))
        assertEquals("$450.00", money.getJSONObject(3).getString("value"))
        assertEquals("$450.00", money.getJSONObject(4).getString("value"))
        assertEquals("All open invoices · 1 open", money.getJSONObject(2).getString("sub"))
        val results = r.getJSONArray("results")
        assertEquals("2 replies. Reply rate 50% (2 of 4 sent).", results.getJSONObject(0).getString("sentence"))
        assertEquals("1 interested reply. Interested rate of replies 50% (1 of 2 replies).", results.getJSONObject(1).getString("sentence"))
        assertEquals("1 closed deal for $450.00. Close rate 50% (1 of 2 replies).", results.getJSONObject(2).getString("sentence"))
        assertEquals("$450.00 invoiced across 1 invoice.", results.getJSONObject(3).getString("sentence"))
        assertEquals("$450.00 paid across 1 payment.", results.getJSONObject(4).getString("sentence"))
        assertTrue(r.getBoolean("footerComplete"))
        assertEquals("Everything above comes from our own workspace records for November 2026. No numbers are estimated.", r.getString("footer"))
        assertEquals(expected.getString("fileName"), r.getString("fileName"))
        assertTrue(r.getBoolean("showNotDone"))
        val notDone = r.getJSONArray("notDone")
        assertEquals(2, notDone.length())
        assertEquals("followup", notDone.getJSONObject(0).getString("kind"))
        assertEquals("Follow-up due for 5 days", notDone.getJSONObject(0).getString("detail"))
        assertEquals("draft", notDone.getJSONObject(1).getString("kind"))
        assertEquals("Draft not sent · Waiting 10 days · A simple site for Bob's", notDone.getJSONObject(1).getString("detail"))
        val ending = r.getJSONObject("ending")
        val unpaid = ending.getJSONArray("unpaidInvoices")
        var sawUnpaid = false
        for (i in 0 until unpaid.length()) {
            val u = unpaid.getJSONObject(i)
            if (u.getString("name") == "Bob's Auto" && u.getLong("amountCents") == 19900L) {
                assertEquals("$199.00 · Unpaid for 22 days", u.getString("detail"))
                sawUnpaid = true
            }
        }
        assertTrue(sawUnpaid)
        val open = ending.getJSONArray("openDeals")
        var saw349 = false; var saw199 = false
        for (i in 0 until open.length()) {
            val d = open.getJSONObject(i)
            if (d.getString("name") == "Bob's Auto" && d.getLong("valueCents") == 34900L) saw349 = true
            if (d.getString("name") == "Bob's Auto" && d.getLong("valueCents") == 19900L) saw199 = true
        }
        assertTrue(saw349 && saw199)
        val strip = r.getJSONArray("strip")
        val expStrip = expected.getJSONArray("strip")
        assertEquals(expStrip.length(), strip.length())
        for (i in 0 until expStrip.length()) {
            val e = expStrip.getJSONObject(i); val s = strip.getJSONObject(i)
            assertEquals(e.getString("key"), s.getString("key"))
            assertEquals(e.getInt("leads"), s.getInt("leads"))
            assertEquals(e.getInt("replies"), s.getInt("replies"))
            assertEquals(e.getInt("dealsClosed"), s.getInt("dealsClosed"))
            assertEquals(e.getLong("invoicedCents"), s.getLong("invoicedCents"))
            assertEquals(e.getLong("paidCents"), s.getLong("paidCents"))
        }
    }

    @Test
    fun monthEdgeRowsAgreeWithWeeklyView() {
        val (_, ws, now) = load()
        val nov = LrwMonthly.report(ws, now, 0, "Bob's Auto")
        val oct = LrwMonthly.report(ws, now, -1, "Bob's Auto")
        val dec = LrwMonthly.report(ws, now, 1, "Bob's Auto")
        assertEquals(6, nov.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(1, oct.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(1, dec.getJSONObject("totals").getInt("leadsFound"))
        assertEquals("2026-10", oct.getJSONObject("month").getString("key"))
        assertEquals("2026-12", dec.getJSONObject("month").getString("key"))
        val weeklyEdgeWeek = LrwWeekly.review(ws, now, -4)
        assertEquals("2026-10-26", weeklyEdgeWeek.getJSONObject("week").getString("key"))
        assertEquals(2, weeklyEdgeWeek.getJSONObject("totals").getInt("leadsFound"))

        fun single(id: String): JSONObject {
            val copy = JSONObject(ws.toString())
            val evs = JSONArray()
            val arr = ws.getJSONArray("events")
            for (i in 0 until arr.length()) if (arr.getJSONObject(i).getString("id") == id) evs.put(arr.getJSONObject(i))
            copy.put("events", evs)
            return copy
        }
        val m1 = LrwMonthly.report(single("edge-nov"), now, 0, "Bob's Auto")
        val w1 = LrwWeekly.review(single("edge-nov"), now, -4)
        assertEquals(1, m1.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(1, w1.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(m1.getJSONObject("totals").getInt("eventCount"), w1.getJSONObject("totals").getInt("eventCount"))
        val mDec = LrwMonthly.report(single("edge-dec"), now, 1, "Bob's Auto")
        val wDec = LrwWeekly.review(single("edge-dec"), now, 1)
        assertEquals("2026-11-30", wDec.getJSONObject("week").getString("key"))
        assertEquals(1, mDec.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(1, wDec.getJSONObject("totals").getInt("leadsFound"))
    }

    @Test
    fun partialClientReportHasCorrectRowsAndEmptyLines() {
        val (_, ws, now) = load()
        val ann = LrwMonthly.report(ws, now, 0, "Ann's Diner")
        assertEquals("Ann's Diner", ann.getString("client"))
        assertEquals(1, ann.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(1, ann.getJSONObject("totals").getInt("sent"))
        assertEquals(1, ann.getJSONObject("totals").getInt("replies"))
        assertEquals(0, ann.getJSONObject("totals").getInt("interestedReplies"))
        assertEquals(0, ann.getJSONObject("totals").getInt("callsVisits"))
        assertEquals(1, ann.getJSONObject("totals").getInt("dealsClosed"))
        assertEquals(12000L, ann.getJSONObject("totals").getLong("dealsValueCents"))
        assertEquals(12000L, ann.getJSONObject("totals").getLong("invoicedCents"))
        assertEquals(0L, ann.getJSONObject("totals").getLong("paidCents"))
        assertEquals(2, ann.getJSONArray("did").length())
        assertEquals("found 1 shop with a weak website in your area", ann.getJSONArray("did").getString(0))
        assertEquals("sent 1 approved email", ann.getJSONArray("did").getString(1))
        assertEquals("No payments were received this month.", ann.getJSONArray("results").getJSONObject(4).getString("sentence"))
        assertEquals("No unpaid invoices at month end.", ann.getString("copyText").substringAfter("Unpaid invoices\n").substringBefore("\n"))
        assertEquals(0, ann.getJSONObject("ending").getJSONArray("unpaidInvoices").length())
        assertFalse(ann.getJSONArray("notDone").toString().contains("Bob's Auto"))
        assertTrue(ann.getJSONArray("notDone").toString().contains("Ann's Diner"))

        val sep = LrwMonthly.report(ws, now, -2, "Bob's Auto")
        assertEquals("2026-09", sep.getJSONObject("month").getString("key"))
        assertEquals(1, sep.getJSONObject("totals").getInt("leadsFound"))
        assertEquals(12000L, sep.getJSONObject("totals").getLong("paidCents"))
        assertEquals(0, sep.getJSONObject("totals").getInt("sent"))
        assertEquals(1, sep.getJSONArray("did").length())
        val r0 = sep.getJSONArray("results")
        assertEquals("0 replies. Not enough data yet — no emails or drafts sent yet.", r0.getJSONObject(0).getString("sentence"))
        assertEquals("0 interested replies. Not enough data yet — no replies yet.", r0.getJSONObject(1).getString("sentence"))
        assertEquals("0 closed deals. Not enough data yet — no replies yet.", r0.getJSONObject(2).getString("sentence"))
        assertEquals("No invoices were sent this month.", r0.getJSONObject(3).getString("sentence"))
        assertEquals("Not enough data yet", sep.getJSONArray("money").getJSONObject(4).getString("value"))
        assertFalse(sep.getBoolean("footerComplete"))
        assertTrue(sep.getString("footer").startsWith("Figures missing from this report: average deal value (no closed deals this month);"))
        assertEquals(0, sep.getJSONObject("ending").getJSONArray("openDeals").length())
        assertEquals(0, sep.getJSONObject("ending").getJSONArray("pipelineRows").length())
        assertEquals(0, sep.getJSONObject("ending").getJSONArray("unpaidInvoices").length())
        assertTrue(sep.getString("copyText").contains("No pipeline leads at month end."))
        assertFalse(sep.getBoolean("showNotDone"))
        assertFalse(sep.toString().contains("NaN"))
        assertFalse(sep.toString().contains("Infinity"))
    }

    @Test
    fun monthPickerHandlesJanuaryDecemberRolloverBothWays() {
        fun local(y: Int, mo: Int, d: Int): Long = Calendar.getInstance().apply { set(y, mo, d, 12, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val dec2026 = local(2026, 11, 23)
        val jan2027 = local(2027, 0, 15)
        assertEquals("2027-01", LrwWeekly.monthKey(LrwWeekly.monthStartForOffset(dec2026, 1)))
        assertEquals("January 2027", LrwWeekly.monthLabel(LrwWeekly.monthStartForOffset(dec2026, 1)))
        assertEquals("2026-12", LrwWeekly.monthKey(LrwWeekly.monthStartForOffset(jan2027, -1)))
        assertEquals("December 2026", LrwWeekly.monthLabel(LrwWeekly.monthStartForOffset(jan2027, -1)))
        assertEquals("January 2027", LrwWeekly.monthLabel(LrwWeekly.monthStartForOffset(jan2027, 0)))
        fun midnight(y: Int, mo: Int, d: Int): Long = Calendar.getInstance().apply { set(y, mo, d, 0, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        assertEquals(midnight(2027, 0, 1), LrwWeekly.monthStartForOffset(jan2027, 0))
        assertEquals(midnight(2026, 11, 1), LrwWeekly.monthStartForOffset(jan2027, -1))
        assertEquals(midnight(2027, 0, 1), LrwWeekly.monthStartForOffset(dec2026, 1))
        assertEquals(midnight(2027, 1, 1), LrwWeekly.monthStartForOffset(dec2026, 2))
        assertEquals("2026-11", LrwWeekly.monthKey(LrwWeekly.monthStartForOffset(jan2027, -2)))
        assertEquals("November 2026", LrwWeekly.monthLabel(LrwWeekly.monthStartForOffset(dec2026, -1)))
    }

    @Test
    fun moneyStaysIntegerCentsAndNoEstimateOrPlaceholderAppears() {
        val (_, ws, now) = load()
        val r = LrwMonthly.report(ws, now, 0, "Bob's Auto")
        assertEquals(45000L, r.getJSONObject("totals").getLong("invoicedCents"))
        assertEquals("$123.45", LrwWeekly.money(12345L))
        assertEquals("$0.05", LrwWeekly.money(5L))
        assertEquals("$0.00", LrwWeekly.money(0L))
        val edited = JSONObject(ws.toString())
        val evs = edited.getJSONArray("events")
        evs.put(JSONObject().put("id", "cents").put("at", local(2026, 10, 17)).put("name", "Bob's Auto").put("kind", "invoice_sent").put("amountCents", 12345L))
        val r2 = LrwMonthly.report(edited, now, 0, "Bob's Auto")
        assertEquals(57345L, r2.getJSONObject("totals").getLong("invoicedCents"))
        assertEquals("$573.45", r2.getJSONArray("money").getJSONObject(0).getString("value"))
        assertTrue(Regex("^\\$\\d+\\.\\d\\d$").matches(r2.getJSONArray("money").getJSONObject(0).getString("value")))
        for (text in listOf(r2.getString("copyText"), r2.getString("markdown"))) {
            assertFalse(Regex("NaN|Infinity|undefined|null|TBD|N/A|\\[object|placeholder", RegexOption.IGNORE_CASE).containsMatchIn(text))
            val estimat = Regex("estimat", RegexOption.IGNORE_CASE).findAll(text).count()
            assertTrue(estimat == 0 || text.contains("No numbers are estimated."))
        }
        val empty = LrwMonthly.report(ws, now, 2, "Bob's Auto")
        assertTrue(empty.getBoolean("empty"))
        assertEquals("No activity recorded this month.", empty.getJSONObject("cover").getString("sentence"))
        assertTrue(empty.getString("copyText").contains("No activity recorded this month."))
        assertFalse(empty.getBoolean("footerComplete"))
        assertTrue(empty.getString("footer").startsWith("Figures missing from this report: "))
        assertFalse(Regex("NaN|Infinity|undefined|null|TBD|N/A").containsMatchIn(empty.getString("copyText") + empty.getString("markdown")))
        val ghost = LrwMonthly.report(ws, now, 0, "Ghost / Co & Sons")
        assertFalse(ghost.getBoolean("hasClientRows"))
        assertTrue(ghost.getBoolean("empty"))
        assertEquals("No activity recorded this month.", ghost.getJSONObject("cover").getString("sentence"))
        assertFalse(Regex("great|praise|success|amazing|perfect", RegexOption.IGNORE_CASE).containsMatchIn(ghost.getString("copyText")))
        assertEquals(0, ghost.getJSONObject("ending").getJSONArray("openDeals").length())
        assertEquals(0, ghost.getJSONObject("ending").getJSONArray("unpaidInvoices").length())
    }

    private fun local(y: Int, mo: Int, d: Int): Long = Calendar.getInstance().apply { set(y, mo, d, 12, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis

    @Test
    fun copyAsTextAndSavedMarkdownMatchScreenNumbersExactly() {
        val (f, ws, now) = load()
        val r = LrwMonthly.report(ws, now, 0, "Bob's Auto")
        val copy = r.getString("copyText")
        val md = r.getString("markdown")
        assertTrue(copy.startsWith("Local Reach Workshop client report\nBob's Auto · November 2026\n" + f.getJSONObject("expected").getString("coverSentence")))
        val money = r.getJSONArray("money")
        for (i in 0 until money.length()) {
            val c = money.getJSONObject(i)
            assertTrue(copy.contains("${c.getString("title")}: ${c.getString("value")} — ${c.getString("sub")}"))
            assertTrue(md.contains("**${c.getString("title")}:** ${c.getString("value")} — ${c.getString("sub")}"))
        }
        val work = r.getJSONArray("work")
        for (i in 0 until work.length()) {
            val c = work.getJSONObject(i)
            val line = "${c.getString("title")}: ${c.getString("value")} (${c.getString("change")} from last month)"
            assertTrue(copy.contains(line))
            assertTrue(md.contains("**${c.getString("title")}:** ${c.getString("value")} (${c.getString("change")} from last month)"))
        }
        val did = r.getJSONArray("did")
        for (i in 0 until did.length()) {
            assertTrue(copy.contains("- ${did.getString(i)}"))
            assertTrue(md.contains("- ${did.getString(i)}"))
        }
        val results = r.getJSONArray("results")
        for (i in 0 until results.length()) {
            val x = results.getJSONObject(i)
            assertTrue(copy.contains("- ${x.getString("title")}: ${x.getString("sentence")}"))
            assertTrue(md.contains("**${x.getString("title")}:** ${x.getString("sentence")}"))
        }
        val strip = r.getJSONArray("strip")
        for (i in 0 until strip.length()) {
            val row = strip.getJSONObject(i)
            val pl = LrwWeekly.plural(row.getInt("leads"), "lead", "leads")
            val pr = LrwWeekly.plural(row.getInt("replies"), "reply", "replies")
            val pd = LrwWeekly.plural(row.getInt("dealsClosed"), "deal closed", "deals closed")
            val copyLine = "${row.getString("label")}: ${row.getInt("leads")} $pl, ${row.getInt("replies")} $pr, ${row.getInt("dealsClosed")} $pd, ${LrwWeekly.money(row.getLong("invoicedCents"))} invoiced, ${LrwWeekly.money(row.getLong("paidCents"))} paid"
            assertTrue(copyLine, copy.contains(copyLine))
            val mdLine = "| ${row.getString("label")} | ${row.getInt("leads")} | ${row.getInt("replies")} | ${row.getInt("dealsClosed")} | ${LrwWeekly.money(row.getLong("invoicedCents"))} | ${LrwWeekly.money(row.getLong("paidCents"))} |"
            assertTrue(mdLine, md.contains(mdLine))
        }
        assertTrue(copy.contains(r.getString("footer")) && md.contains(r.getString("footer")))
        assertTrue(copy.contains("$199.00 · Unpaid for 22 days"))
        assertTrue(md.contains("- **Bob's Auto:** $199.00 · Unpaid for 22 days"))
        assertTrue(copy.contains("- Bob's Auto: $349.00 · Won") && md.contains("- **Bob's Auto:** $349.00 · Won"))
        assertTrue(copy.contains("- Bob's Auto: Follow-up due for 5 days"))
        assertTrue(md.contains("## What we did not get to"))
        assertEquals("lrw-report-bobs-auto-2026-11.md", r.getString("fileName"))
        assertEquals("lrw-report-bobs-auto-2026-11.md", LrwMonthly.reportFileName("Bob's Auto", "2026-11"))
    }

    @Test
    fun reportFileNamesAreSafeAndReadableForOddClientNames() {
        val cases = listOf(
            "Bob's Auto & Tire / LLC" to "bobs-auto-and-tire-llc",
            "../* O'Brien Café" to "obrien-cafe",
            "  " to "client",
            ".." to "client",
            "A/B\\C:D*E?F\"G<H>I|J" to "a-b-c-d-e-f-g-h-i-j",
            "Müller & Söhne" to "muller-and-sohne",
            "a".repeat(80) to "a".repeat(40)
        )
        for ((name, slugValue) in cases) {
            val slug = LrwMonthly.safeClientSlug(name)
            assertEquals("slug for $name", slugValue, slug)
            assertTrue(Regex("^[a-z0-9]+(?:-[a-z0-9]+)*$").matches(slug))
            assertFalse(slug.contains("/") || slug.contains("\\") || slug.contains(".."))
            val file = LrwMonthly.reportFileName(name, "2026-01")
            assertEquals("lrw-report-$slugValue-2026-01.md", file)
            assertFalse(file.contains("/"))
            assertTrue(file.startsWith("lrw-report-") && file.endsWith("-2026-01.md"))
        }
    }

    @Test
    fun monthlyReportReusesWeeklyPrimitivesAndIsWiredIntoPhoneFlow() {
        val root = File("../app/src/main/java/com/corbin/pocketagent").takeIf { it.exists() } ?: File("app/src/main/java/com/corbin/pocketagent")
        val monthly = File(root, "LrwMonthly.kt").readText()
        assertTrue(monthly.contains("LrwWeekly.totals("))
        assertTrue(monthly.contains("LrwWeekly.moneyRows("))
        assertTrue(monthly.contains("LrwWeekly.workRows("))
        assertTrue(monthly.contains("LrwWeekly.rateRows("))
        assertTrue(monthly.contains("LrwWeekly.needsWork("))
        assertTrue(monthly.contains("LrwWeekly.monthStartForOffset("))
        assertTrue(monthly.contains("LrwWeekly.monthLabel("))
        val nav = File(root, "Nav.kt").readText()
        assertTrue(nav.contains("TARGET_REPORT = \"report\""))
        assertTrue(nav.contains("OptionRow(\"report\", \"Client report\""))
        assertTrue(File(root, "OptionsActivity.kt").readText().contains("OptionsMap.TARGET_REPORT -> launch(LrwReportActivity::class.java)"))
        val lrw = File(root, "LrwActivity.kt").readText()
        assertTrue(lrw.contains("Client report"))
        assertTrue(lrw.contains("LrwReportActivity::class.java"))
        val act = File(root, "LrwReportActivity.kt").readText()
        for (label in listOf("Copy as text", "Save as a file", "This month", "The month at a glance", "What we did for you", "Where the month ended", "Month by month", "lrw-report.md")) {
            assertTrue("missing $label", act.contains(label))
        }
        assertFalse(act.contains("Send to client"))
        val manifest = File("../app/src/main/AndroidManifest.xml").takeIf { it.exists() } ?: File("app/src/main/AndroidManifest.xml")
        assertTrue(manifest.readText().contains("android:name=\".LrwReportActivity\""))
        val desktopApp = File("../desktop/src/renderer/app.js").takeIf { it.exists() } ?: File("desktop/src/renderer/app.js")
        assertFalse(desktopApp.readText().contains("Send to client"))
    }
}
