package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/** Piece 64: plain-words alarms, repeats, time zones, due-while-closed, exact-alarm-denied and wake failures. */
class Piece64Test {
    private val ny = TimeZone.getTimeZone("America/New_York")
    private val utc = TimeZone.getTimeZone("UTC")

    private fun at(zone: TimeZone, y: Int, mo: Int, d: Int, h: Int, mi: Int): Long =
        Calendar.getInstance(zone, java.util.Locale.US).apply {
            clear(); set(y, mo - 1, d, h, mi, 0)
        }.timeInMillis

    private class FakeOps(var exact: Boolean = true) : AlarmScheduleOps {
        val scheduled = HashMap<Long, Long>()
        var cancels = 0
        override fun schedule(at: Long, id: Long): Boolean { scheduled[id] = at; return exact }
        override fun cancel(id: Long) { cancels++; scheduled.remove(id) }
        override fun canExact(): Boolean = exact
    }

    private class FakeStore(var list: List<AlarmItem> = emptyList()) : AlarmStoreLike {
        override fun loadAll(): List<AlarmItem> = list
        override fun saveAll(alarms: List<AlarmItem>) { list = alarms }
    }

    private fun engine(store: FakeStore, ops: FakeOps, zone: () -> TimeZone, now: Long, abliterated: Boolean = false): AlarmEngine =
        AlarmEngine(store, ops, clock = { now }, zone = zone, abliterated = { abliterated })

    @Test fun plainWordsParseAndConfirmInPersonVoice() {
        val morning = at(ny, 2026, 12, 28, 6, 0)
        val seven = AlarmRules.parseChat("wake me at 7", morning, ny, listOf(AlarmBot(1, "Rook"))) as AlarmChatParse.Create
        assertEquals("alarm set for 7:00 am, i'll wake you", seven.reply)
        assertEquals(7, seven.spec.hour); assertEquals(0, seven.spec.minute)
        assertEquals(at(ny, 2026, 12, 28, 7, 0), seven.spec.nextFireAt)

        val ten = at(ny, 2026, 12, 28, 10, 0)
        val six30 = AlarmRules.parseChat("wake me at 6:30 tomorrow", ten, ny, emptyList()) as AlarmChatParse.Create
        assertEquals("alarm set for 6:30 am, i'll wake you", six30.reply)
        assertEquals(at(ny, 2026, 12, 29, 6, 30), six30.spec.nextFireAt)

        val mike = AlarmRules.parseChat("remind me to call Mike at 3", ten, ny, emptyList()) as AlarmChatParse.Create
        assertEquals("reminder set for 3:00 pm, i'll remind you: call Mike", mike.reply)
        assertEquals(at(ny, 2026, 12, 28, 15, 0), mike.spec.nextFireAt)
        assertEquals("reminder", mike.spec.type)

        val oven = AlarmRules.parseChat("in 20 minutes remind me the oven is on", ten, ny, emptyList()) as AlarmChatParse.Create
        assertTrue(oven.reply.startsWith("reminder set for "))
        assertTrue(oven.reply.contains("i'll remind you: the oven is on"))
        assertEquals("the oven is on", oven.spec.label)
        assertEquals(ten + 20 * 60_000L, oven.spec.fireAt)

        val timer = AlarmRules.parseChat("set a 20 minute timer", ten, ny, emptyList()) as AlarmChatParse.Create
        assertEquals("timer set for 20 minutes, i'll ring when it's done", timer.reply)
        assertEquals("timer", timer.spec.type)
        assertEquals(20, timer.spec.durationMinutes)
        assertEquals(ten + 20 * 60_000L, timer.spec.fireAt)

        assertNull(AlarmRules.parseChat("what is the weather today", ten, ny, emptyList()))
    }

    @Test fun ambiguousBareHourAsksOneShortQuestionThenResolves() {
        val ten = at(ny, 2026, 12, 28, 10, 0)
        val ask = AlarmRules.parseChat("wake me at 7", ten, ny, emptyList()) as AlarmChatParse.Ask
        assertEquals("did you mean 7:00 am or 7:00 pm?", ask.question)
        val pm = AlarmRules.resolvePending(ask.pending, "pm", ten, ny)!!
        assertEquals("alarm set for 7:00 pm, i'll wake you", pm.reply)
        assertEquals(at(ny, 2026, 12, 28, 19, 0), pm.spec.nextFireAt)
        val am = AlarmRules.resolvePending(ask.pending, "am", ten, ny)!!
        assertEquals("alarm set for 7:00 am, i'll wake you", am.reply)
        assertEquals(at(ny, 2026, 12, 29, 7, 0), am.spec.nextFireAt)

        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, ten)
        val first = eng.handleChat("wake me at 7")
        assertNotNull(first); assertEquals("did you mean 7:00 am or 7:00 pm?", first!!.message)
        val second = eng.handleChat("pm")
        assertNotNull(second); assertTrue(second!!.ok)
        assertEquals("alarm set for 7:00 pm, i'll wake you", second.message)
        assertEquals(1, store.list.size)
    }

    @Test fun repeatsDailyWeekdaysAndChosenWeekday() {
        val mon10 = at(ny, 2026, 12, 28, 10, 0) // Monday
        val weekday = AlarmRules.parseChat("every weekday at 8", mon10, ny, emptyList()) as AlarmChatParse.Create
        assertEquals("alarm set for 8:00 am every weekday, i'll wake you", weekday.reply)
        assertEquals("weekdays", weekday.spec.kind)
        assertEquals(at(ny, 2026, 12, 29, 8, 0), weekday.spec.nextFireAt) // Tuesday
        val sat = at(ny, 2026, 12, 26, 10, 0) // Saturday
        val wk = AlarmRules.parseChat("every weekday at 8", sat, ny, emptyList()) as AlarmChatParse.Create
        assertEquals(at(ny, 2026, 12, 28, 8, 0), wk.spec.nextFireAt) // Monday

        val monday = AlarmRules.parseChat("every Monday at 9 tell me the week's leads", mon10, ny, listOf(AlarmBot(2, "Scout"))) as AlarmChatParse.Create
        assertEquals("weekly", monday.spec.kind); assertEquals(1, monday.spec.dayOfWeek)
        assertEquals(9, monday.spec.hour)
        assertEquals(at(ny, 2027, 1, 4, 9, 0), monday.spec.nextFireAt)
        assertTrue(monday.reply.contains("every Monday"))
        assertTrue(monday.reply.contains("i'll remind you: tell me the week's leads"))
        assertTrue(monday.spec.wakePrompt.isNotBlank())

        val early = at(ny, 2026, 12, 28, 7, 0) // Monday before 9
        val mondayToday = AlarmRules.parseChat("every Monday at 9 tell me the week's leads", early, ny, emptyList()) as AlarmChatParse.Create
        assertEquals(at(ny, 2026, 12, 28, 9, 0), mondayToday.spec.nextFireAt)

        val daily = AlarmRules.parseChat("every day at 8 pm", mon10, ny, emptyList()) as AlarmChatParse.Create
        assertEquals("daily", daily.spec.kind); assertEquals(20, daily.spec.hour)
        assertEquals(at(ny, 2026, 12, 28, 20, 0), daily.spec.nextFireAt)

        val bot = AlarmRules.parseChat("wake Scout at 7:00 am and check the news", early, ny, listOf(AlarmBot(1, "Rook"), AlarmBot(2, "Scout"))) as AlarmChatParse.Create
        assertEquals("alarm", bot.spec.type); assertEquals(2L, bot.spec.botId); assertTrue(bot.reply.contains("Scout"))
        assertEquals("check the news", bot.spec.wakePrompt)
    }

    @Test fun timeZoneChangeRecomputesNextFireInLocalZone() {
        val now = at(utc, 2026, 12, 28, 10, 0)
        val store = FakeStore(); val ops = FakeOps()
        var zone = ny
        val eng = engine(store, ops, { zone }, now)
        val res = eng.create(AlarmSpec(type = "alarm", label = "alarm", kind = "daily", hour = 8, minute = 0), now)
        assertTrue(res.ok)
        val before = res.alarm!!.nextFireAt
        assertEquals(at(ny, 2026, 12, 28, 8, 0), before)
        zone = utc
        val changed = eng.onTimeZoneChanged(now)
        assertEquals(1, changed)
        val after = store.list.first().nextFireAt
        assertEquals(at(utc, 2026, 12, 29, 8, 0), after)
        assertTrue(before != after)
        assertEquals(after, ops.scheduled[res.alarm!!.id])
    }

    @Test fun dueWhileClosedFiresOnLaunchWithPlainLine() {
        val now = at(ny, 2026, 12, 28, 6, 0)
        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, now)
        val one = eng.create(AlarmSpec(type = "alarm", label = "wake up", kind = "once", hour = 7, minute = 0, fireAt = at(ny, 2026, 12, 28, 7, 0), nextFireAt = at(ny, 2026, 12, 28, 7, 0)), now).alarm!!
        val rep = eng.create(AlarmSpec(type = "alarm", label = "alarm", kind = "daily", hour = 7, minute = 0), now).alarm!!
        val future = eng.create(AlarmSpec(type = "alarm", label = "later", kind = "once", hour = 9, minute = 0, fireAt = at(ny, 2026, 12, 28, 9, 0), nextFireAt = at(ny, 2026, 12, 28, 9, 0)), now).alarm!!

        val later = at(ny, 2026, 12, 28, 8, 15)
        val eng2 = engine(store, ops, { ny }, later)
        val plan = eng2.rearm(later)
        assertEquals(setOf(one.id, rep.id), plan.due.map { it.id }.toSet())
        assertTrue(plan.scheduled.any { it.id == future.id })
        val ev = eng2.ring(one.id, later, catchUp = true, dueAtOverride = one.nextFireAt)!!
        assertEquals("this was due at 7:00 am while rook was closed", ev.dueLine)
        assertTrue(ev.catchUp); assertFalse(ev.alarm.enabled)
        val rev = eng2.ring(rep.id, later, catchUp = true, dueAtOverride = rep.nextFireAt)!!
        assertEquals("this was due at 7:00 am while rook was closed", rev.dueLine)
        assertTrue(rev.alarm.enabled)
        assertEquals(at(ny, 2026, 12, 29, 7, 0), rev.alarm.nextFireAt)
        // Wake rearm after relaunch simulates boot or app update.
        assertTrue(ops.scheduled.containsKey(future.id))
    }

    @Test fun exactAlarmDeniedPathIsHonest() {
        val now = at(ny, 2026, 12, 28, 6, 0)
        val store = FakeStore(); val ops = FakeOps(exact = false)
        val eng = engine(store, ops, { ny }, now)
        val res = eng.create(AlarmSpec(type = "alarm", label = "wake up", kind = "once", hour = 7, minute = 0, fireAt = at(ny, 2026, 12, 28, 7, 0), nextFireAt = at(ny, 2026, 12, 28, 7, 0)), now)
        assertTrue(res.ok)
        assertTrue(res.exactBlocked)
        assertTrue(res.alarm!!.exactBlocked)
        assertTrue(res.message.startsWith("alarm set for 7:00 am, i'll wake you"))
        assertTrue(res.message.contains(AlarmRules.EXACT_BLOCKED_LINE))
        assertTrue(res.message.contains("may ring a little late"))
        val st = eng.state(now)
        assertFalse(st.canExact)
        assertEquals(AlarmRules.EXACT_BLOCKED_LINE, st.exactBlockedLine)
        val again = eng.create(AlarmSpec(type = "alarm", label = "alarm", kind = "daily", hour = 8, minute = 0), now)
        assertTrue(again.exactBlocked)
        assertFalse(again.alarm!!.exactBlocked.not())
    }

    @Test fun snoozeDismissTimerAndToggle() {
        val now = at(ny, 2026, 12, 28, 6, 0)
        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, now)
        val timer = eng.create(AlarmSpec(type = "timer", label = "20 minute timer", kind = "once", fireAt = now + 20 * 60_000L, nextFireAt = now + 20 * 60_000L, durationMinutes = 20), now).alarm!!
        assertEquals("20:00", AlarmRules.remainingText(timer.nextFireAt - now))
        assertEquals("timer for 20 minutes", AlarmRules.describe(timer))
        val ev = eng.ring(timer.id, timer.nextFireAt)!!
        assertEquals(timer.id, ev.alarm.id)
        val snoozed = eng.snooze(timer.id, 5, timer.nextFireAt).alarm!!
        assertEquals(timer.nextFireAt + 5 * 60_000L, snoozed.snoozeUntil)
        assertTrue(snoozed.enabled)
        assertEquals(snoozed.snoozeUntil, ops.scheduled[timer.id])
        val dis = eng.dismiss(timer.id, timer.nextFireAt).alarm!!
        assertFalse(dis.enabled); assertEquals(0L, dis.ringingAt)

        val once = eng.create(AlarmSpec(type = "alarm", label = "wake up", kind = "once", hour = 7, minute = 0, fireAt = at(ny, 2026, 12, 28, 7, 0), nextFireAt = at(ny, 2026, 12, 28, 7, 0)), now).alarm!!
        val off = eng.toggle(once.id, false, now)
        assertTrue(off.ok); assertFalse(off.alarm!!.enabled); assertFalse(ops.scheduled.containsKey(once.id))
        val on = eng.toggle(once.id, true, now)
        assertTrue(on.ok); assertTrue(on.alarm!!.enabled); assertEquals(once.nextFireAt, ops.scheduled[once.id])
        assertTrue(eng.remove(once.id).ok)
        assertNull(eng.alarm(once.id))
    }

    @Test fun botWakeRunsAndFailureStillRingsWithPlainLine() {
        val now = at(ny, 2026, 12, 28, 6, 0)
        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, now)
        val a = eng.create(AlarmSpec(type = "alarm", label = "wake Scout", kind = "once", hour = 7, minute = 0, fireAt = at(ny, 2026, 12, 28, 7, 0), nextFireAt = at(ny, 2026, 12, 28, 7, 0), wakePrompt = "check the leads", botId = 2, botName = "Scout"), now).alarm!!
        val ev = eng.ring(a.id, a.nextFireAt)!!
        assertEquals("running", ev.wakeStatus)
        assertEquals("check the leads", ev.alarm.wakePrompt)
        val done = eng.completeWake(a.id, true, "Three new leads are ready.  ")
        assertTrue(done.ok)
        assertEquals("Three new leads are ready.", done.alarm!!.lastWakeResult)
        assertEquals("", done.alarm!!.lastWakeError)

        val b = eng.create(AlarmSpec(type = "alarm", label = "wake Scout", kind = "once", hour = 8, minute = 0, fireAt = at(ny, 2026, 12, 28, 8, 0), nextFireAt = at(ny, 2026, 12, 28, 8, 0), wakePrompt = "check the leads", botId = 2, botName = "Scout"), now).alarm!!
        val ev2 = eng.ring(b.id, b.nextFireAt)!!
        assertNotNull(ev2)
        val fail = eng.completeWake(b.id, false, "the model was offline")
        assertEquals("i could not finish that wake-up: the model was offline", fail.alarm!!.lastWakeError)
        assertEquals(0L, fail.alarm!!.lastWakeResult.length.toLong())
        assertTrue(fail.alarm!!.lastRangAt > 0L) // the alarm still rang
    }

    @Test fun abliteratedModeNeverSetsAlarms() {
        val now = at(ny, 2026, 12, 28, 6, 0)
        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, now, abliterated = true)
        val res = eng.handleChat("wake me at 7:00 am", now, emptyList())!!
        assertFalse(res.ok)
        assertEquals(AlarmRules.ABL_REFUSAL, res.error)
        assertTrue(store.list.isEmpty())
        assertTrue(eng.alarms().isEmpty())
    }

    @Test fun formAndToolHelpersUseTheSameEngine() {
        val now = at(ny, 2026, 12, 28, 10, 0)
        assertEquals(at(ny, 2026, 12, 29, 8, 0), AlarmRules.parseUserTime("8:00 am", now, ny))
        assertEquals(at(ny, 2026, 12, 28, 19, 0), AlarmRules.parseUserTime("7", now, ny))
        assertEquals(at(ny, 2026, 12, 29, 6, 30), AlarmRules.parseUserTime("tomorrow 6:30 am", now, ny))
        assertNull(AlarmRules.parseUserTime("nonsense", now, ny))

        val store = FakeStore(); val ops = FakeOps()
        val eng = engine(store, ops, { ny }, now)
        val r = eng.handleChat("set a 20 minute timer", now, emptyList())!!
        assertEquals("timer set for 20 minutes, i'll ring when it's done", r.message)
        val ev = eng.ring(r.alarm!!.id, now + 20 * 60_000L)!!
        assertEquals("timer", ev.alarm.type)
    }
}
