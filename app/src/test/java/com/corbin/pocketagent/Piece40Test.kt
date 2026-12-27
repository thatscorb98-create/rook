package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece40Test {
    private class FakeLauncher(
        var resolvable: Boolean = true,
        var accepted: Boolean = true,
        private val results: MutableList<ClockLaunchResult> = mutableListOf()
    ) : ClockLauncher {
        val starts = mutableListOf<ClockIntentSpec>()
        override fun canResolve(action: String): Boolean = resolvable
        override fun start(spec: ClockIntentSpec): ClockLaunchResult {
            starts.add(spec)
            return if (results.isNotEmpty()) results.removeAt(0) else ClockLaunchResult(ClockLaunchStatus.STARTED)
        }
        override fun alarmAccepted(request: ClockRequest): Boolean = accepted
    }

    private class FakeClockOps : ClockAlarmOps {
        val requests = mutableListOf<ClockRequest>()
        val abliteratedFlags = mutableListOf<Boolean>()
        var result: (ClockRequest) -> ClockSetResult = { r ->
            val card = ClockAlarmRules.cardText(r)
            ClockSetResult("$card.", true, card)
        }
        override suspend fun set(request: ClockRequest, abliterated: Boolean): ClockSetResult {
            requests.add(request)
            abliteratedFlags.add(abliterated)
            return result(request)
        }
    }

    private fun alarmArgs(hour: Any? = 7, minute: Any? = 0, label: String = "wake up") = JSONObject().apply {
        put("type", "alarm")
        if (hour != null) put("hour", hour)
        if (minute != null) put("minute", minute)
        put("label", label)
    }

    private fun timerArgs(duration: Any? = "10 minutes", label: String = "tea") = JSONObject().apply {
        put("type", "timer")
        if (duration != null) put("duration", duration)
        put("label", label)
    }

    private fun runner(clock: FakeClockOps, memory: MemoryService = MemoryService(InMemoryBackend())): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p40").toFile()
        return ToolRunner(memory, FileStore(dir, dir), clock = clock)
    }

    @Test
    fun parsesAlarmAndFormatsReadableWording() {
        val parsed = ClockAlarmRules.parseArgs(alarmArgs())
        assertTrue(parsed is ClockParse.Ok)
        val r = (parsed as ClockParse.Ok).request
        assertEquals("alarm", r.type)
        assertEquals(7, r.hour)
        assertEquals(0, r.minute)
        assertEquals("wake up", r.label)
        assertEquals("Alarm set for 7:00 am, 'wake up'", ClockAlarmRules.cardText(r))
        assertEquals("Setting a 7:00 am alarm in the Clock app", ClockAlarmRules.stepLabel(r))
        assertEquals("7:00 am", ClockAlarmRules.formatClock(7, 0))
        assertEquals("12:00 am", ClockAlarmRules.formatClock(0, 0))
        assertEquals("12:05 am", ClockAlarmRules.formatClock(0, 5))
        assertEquals("12:00 pm", ClockAlarmRules.formatClock(12, 0))
        assertEquals("7:45 pm", ClockAlarmRules.formatClock(19, 45))
        assertEquals("Alarm set for 7:00 am", ClockAlarmRules.cardText(r.copy(label = "")))
        assertEquals("Alarm set for 12:00 am, 'midnight'", ClockAlarmRules.cardText(r.copy(hour = 0, minute = 0, label = "midnight")))
    }

    @Test
    fun parsesTimerDurationsAndFormats() {
        val parsed = ClockAlarmRules.parseArgs(timerArgs())
        assertTrue(parsed is ClockParse.Ok)
        val r = (parsed as ClockParse.Ok).request
        assertEquals("timer", r.type)
        assertEquals(600, r.durationSeconds)
        assertEquals("Timer set for 10 minutes, 'tea'", ClockAlarmRules.cardText(r))
        assertEquals("Setting a 10 minute timer in the Clock app", ClockAlarmRules.stepLabel(r))
        assertEquals(5400, ClockAlarmRules.parseDurationText("1 hour 30 minutes"))
        assertEquals(4500, ClockAlarmRules.parseDurationText("1 hour and 15 minutes"))
        assertEquals(45, ClockAlarmRules.parseDurationText("45 seconds"))
        assertEquals(90, ClockAlarmRules.parseDurationText("90"))
        assertEquals("1 hour 30 minutes", ClockAlarmRules.formatDuration(5400))
        assertEquals("1 hour 30 minute", ClockAlarmRules.durationNoun(5400))
        assertEquals("Setting a 1 hour 30 minute timer in the Clock app", ClockAlarmRules.stepLabel(r.copy(durationSeconds = 5400)))
        val bySeconds = ClockAlarmRules.parse("timer", null, null, null, 45, null, "quick")
        assertEquals(45, (bySeconds as ClockParse.Ok).request.durationSeconds)
        val byMinutes = ClockAlarmRules.parse("timer", null, null, null, null, 2, "short")
        assertEquals(120, (byMinutes as ClockParse.Ok).request.durationSeconds)
        assertNull(ClockAlarmRules.parseDurationText("soon"))
        assertNull(ClockAlarmRules.parseDurationText("0 minutes"))
        assertNull(ClockAlarmRules.parseDurationText("10 lightyears"))
    }

    @Test
    fun missingOrWrongTimeAsksOneShortQuestion() {
        val noHour = ClockAlarmRules.parse("alarm", null, 0, null, null, null, "wake up")
        assertEquals(ClockParse.Ask("What time should I set the alarm for?"), noHour)
        assertEquals(ClockParse.Ask(ClockAlarmRules.ALARM_TIME_QUESTION), ClockAlarmRules.parse("alarm", 24, 0, null, null, null, ""))
        assertEquals(ClockParse.Ask(ClockAlarmRules.ALARM_TIME_QUESTION), ClockAlarmRules.parse("alarm", 7, 60, null, null, null, ""))
        assertEquals(ClockParse.Ask(ClockAlarmRules.ALARM_TIME_QUESTION), ClockAlarmRules.parse("alarm", "ten", 0, null, null, null, ""))
        assertEquals(ClockParse.Ask("How long should the timer run?"), ClockAlarmRules.parse("timer", null, null, null, null, null, "tea"))
        assertEquals(ClockParse.Ask(ClockAlarmRules.DURATION_QUESTION), ClockAlarmRules.parse("timer", null, null, "0 minutes", null, null, "tea"))
        assertEquals(ClockParse.Ask(ClockAlarmRules.DURATION_QUESTION), ClockAlarmRules.parse("timer", null, null, "later", null, null, "tea"))
        assertEquals(ClockParse.Ask("Do you want an alarm or a timer?"), ClockAlarmRules.parse("", null, null, null, null, null, ""))
        assertEquals(ClockParse.Ask("Do you want an alarm or a timer?"), ClockAlarmRules.parse("clock", 7, 0, null, null, null, ""))
        // Missing minute is allowed and means the top of the hour.
        val topOfHour = ClockAlarmRules.parse("alarm", 7, null, null, null, null, "wake up")
        assertEquals(0, (topOfHour as ClockParse.Ok).request.minute)
    }

    @Test
    fun buildsAlarmAndTimerIntentSpecsWithSkipAndNormalVariant() {
        val alarm = ClockRequest("alarm", hour = 7, minute = 0, label = "wake up")
        val skipAlarm = ClockAlarmRules.buildIntentSpec(alarm, skipUi = true)
        assertEquals("android.intent.action.SET_ALARM", skipAlarm.action)
        assertEquals(7, skipAlarm.hour)
        assertEquals(0, skipAlarm.minute)
        assertEquals("wake up", skipAlarm.message)
        assertNull(skipAlarm.lengthSeconds)
        assertTrue(skipAlarm.skipUi)
        val normalAlarm = ClockAlarmRules.buildIntentSpec(alarm, skipUi = false)
        assertEquals("android.intent.action.SET_ALARM", normalAlarm.action)
        assertEquals(7, normalAlarm.hour)
        assertEquals(0, normalAlarm.minute)
        assertEquals("wake up", normalAlarm.message)
        assertFalse(normalAlarm.skipUi)

        val timer = ClockRequest("timer", durationSeconds = 600, label = "tea")
        val skipTimer = ClockAlarmRules.buildIntentSpec(timer, skipUi = true)
        assertEquals("android.intent.action.SET_TIMER", skipTimer.action)
        assertEquals(600, skipTimer.lengthSeconds)
        assertEquals("tea", skipTimer.message)
        assertNull(skipTimer.hour)
        assertTrue(skipTimer.skipUi)
        val normalTimer = ClockAlarmRules.buildIntentSpec(timer, skipUi = false)
        assertEquals("android.intent.action.SET_TIMER", normalTimer.action)
        assertEquals(600, normalTimer.lengthSeconds)
        assertEquals("tea", normalTimer.message)
        assertFalse(normalTimer.skipUi)
    }

    @Test
    fun skipRefusalRetriesNormalOnceForAlarmAndTimer() {
        val alarm = ClockRequest("alarm", hour = 7, minute = 0, label = "wake up")
        val launcher = FakeLauncher(results = mutableListOf(
            ClockLaunchResult(ClockLaunchStatus.REFUSED, "refused"),
            ClockLaunchResult(ClockLaunchStatus.STARTED)
        ))
        val outcome = ClockAlarmRunner.run(alarm, launcher)
        assertTrue(outcome.ok)
        assertTrue(outcome.usedFallback)
        assertEquals("Alarm set for 7:00 am, 'wake up'", outcome.cardText)
        assertTrue(outcome.toolText.contains("The Clock app is open so you can check it."))
        assertEquals(2, launcher.starts.size)
        assertTrue(launcher.starts[0].skipUi)
        assertFalse(launcher.starts[1].skipUi)
        assertEquals(launcher.starts[0].action, launcher.starts[1].action)

        val timer = ClockRequest("timer", durationSeconds = 600, label = "tea")
        val timerLauncher = FakeLauncher(results = mutableListOf(
            ClockLaunchResult(ClockLaunchStatus.REFUSED),
            ClockLaunchResult(ClockLaunchStatus.STARTED)
        ))
        val timerOutcome = ClockAlarmRunner.run(timer, timerLauncher)
        assertTrue(timerOutcome.ok)
        assertTrue(timerOutcome.usedFallback)
        assertEquals("Timer set for 10 minutes, 'tea'", timerOutcome.cardText)
        assertEquals(2, timerLauncher.starts.size)
        assertTrue(timerLauncher.starts[0].skipUi)
        assertEquals(600, timerLauncher.starts[0].lengthSeconds)
        assertFalse(timerLauncher.starts[1].skipUi)
        assertEquals(600, timerLauncher.starts[1].lengthSeconds)
    }

    @Test
    fun unconfirmedSkipAlarmFallsBackToNormalPreFilledIntent() {
        val alarm = ClockRequest("alarm", hour = 7, minute = 0, label = "wake up")
        val launcher = FakeLauncher(accepted = false)
        val outcome = ClockAlarmRunner.run(alarm, launcher)
        assertTrue(outcome.ok)
        assertTrue(outcome.usedFallback)
        assertEquals(2, launcher.starts.size)
        assertTrue(launcher.starts[0].skipUi)
        assertFalse(launcher.starts[1].skipUi)
        assertEquals("Alarm set for 7:00 am, 'wake up'", outcome.cardText)
    }

    @Test
    fun twoRefusalsFailPlainlyAndDoNotCrashOrRetryAgain() {
        val alarm = ClockRequest("alarm", hour = 7, minute = 0, label = "wake up")
        val launcher = FakeLauncher(results = mutableListOf(
            ClockLaunchResult(ClockLaunchStatus.REFUSED),
            ClockLaunchResult(ClockLaunchStatus.REFUSED)
        ))
        val outcome = ClockAlarmRunner.run(alarm, launcher)
        assertFalse(outcome.ok)
        assertTrue(outcome.usedFallback)
        assertNull(outcome.cardText)
        assertEquals(2, launcher.starts.size)
        assertTrue(outcome.toolText.contains("Could not open the Clock app"))
        assertFalse(outcome.toolText.contains("Exception"))
    }

    @Test
    fun noClockAppGivesPlainLineAndOffersRookReminder() {
        val alarm = ClockRequest("alarm", hour = 7, minute = 0, label = "wake up")
        val none = FakeLauncher(resolvable = false)
        val outcome = ClockAlarmRunner.run(alarm, none)
        assertFalse(outcome.ok)
        assertTrue(outcome.noClockApp)
        assertNull(outcome.cardText)
        assertEquals(ClockAlarmRules.NO_CLOCK_LINE, outcome.toolText)
        assertTrue(outcome.toolText.contains("no Clock app"))
        assertTrue(outcome.toolText.contains("Rook reminder"))
        assertTrue(none.starts.isEmpty())
        val incognito = ClockAlarmRunner.run(alarm, none, abliterated = true)
        assertEquals(ClockAlarmRules.NO_CLOCK_ABLITERATED, incognito.toolText)
        assertTrue(incognito.toolText.contains("no Clock app"))

        val vanished = FakeLauncher(results = mutableListOf(ClockLaunchResult(ClockLaunchStatus.NO_HANDLER)))
        val vanishedOutcome = ClockAlarmRunner.run(alarm, vanished)
        assertFalse(vanishedOutcome.ok)
        assertTrue(vanishedOutcome.noClockApp)
        assertEquals(1, vanished.starts.size)
    }

    @Test
    fun toolRunnerWiresClockToolAndAbliteratedSavesNothing() = runBlocking {
        val ops = FakeClockOps()
        val runner = runner(ops)
        val ok = runner.run(ToolCall("set_clock_alarm", alarmArgs()))
        assertTrue(ok.ok)
        assertTrue(ok.text.contains("Alarm set for 7:00 am, 'wake up'"))
        assertEquals(1, ops.requests.size)
        assertEquals(7, ops.requests[0].hour)
        assertEquals(0, ops.requests[0].minute)
        assertEquals("wake up", ops.requests[0].label)
        assertEquals(false, ops.abliteratedFlags[0])

        val ask = runner.run(ToolCall("set_clock_alarm", JSONObject("""{"type":"alarm","label":"wake up"}""")))
        assertFalse(ask.ok)
        assertEquals(ClockAlarmRules.ALARM_TIME_QUESTION, ask.text)
        assertEquals(1, ops.requests.size)

        val timer = runner.run(ToolCall("set_clock_alarm", timerArgs()))
        assertTrue(timer.ok)
        assertEquals(2, ops.requests.size)
        assertEquals(600, ops.requests[1].durationSeconds)

        assertEquals("Setting a 7:00 am alarm in the Clock app", StepRules.label(ToolCall("set_clock_alarm", alarmArgs())))
        assertEquals("Setting a 10 minute timer in the Clock app", StepRules.label(ToolCall("set_clock_alarm", timerArgs())))
        assertEquals("Alarm set in Clock app", StepRules.resultLine("set_clock_alarm", true, "Alarm set for 7:00 am, 'wake up'."))
        assertEquals("No Clock app for this", StepRules.resultLine("set_clock_alarm", false, ClockAlarmRules.NO_CLOCK_LINE))

        val abOps = FakeClockOps()
        val backend = InMemoryBackend()
        val memory = MemoryService(backend, incognito = { true })
        val dir = java.nio.file.Files.createTempDirectory("p40ab").toFile()
        val abRunner = ToolRunner(memory, FileStore(dir, dir), clock = abOps)
        val abOutcome = abRunner.run(ToolCall("set_clock_alarm", alarmArgs(label = "wake up")))
        assertTrue(abOutcome.ok)
        assertEquals(1, abOps.requests.size)
        assertEquals(true, abOps.abliteratedFlags[0])
        assertTrue(memory.facts().isEmpty())
        assertTrue(memory.openTasks().isEmpty())
        assertEquals(0, dir.listFiles()?.size ?: 0)
    }

    @Test
    fun recognizesAlarmListQuestionsWithoutCatchingSetRequests() {
        assertTrue(ClockAlarmRules.isListRequest("show my alarms"))
        assertTrue(ClockAlarmRules.isListRequest("What alarms do I have?"))
        assertTrue(ClockAlarmRules.isListRequest("list my timers"))
        assertTrue(ClockAlarmRules.isListRequest("tell me which timers are on"))
        assertFalse(ClockAlarmRules.isListRequest("set an alarm for 7am"))
        assertFalse(ClockAlarmRules.isListRequest("set a 10 minute timer for tea"))
        assertFalse(ClockAlarmRules.isListRequest("show me how to set an alarm"))
        assertFalse(ClockAlarmRules.isListRequest("cancel my alarm"))
        assertFalse(ClockAlarmRules.isListRequest("what time is it"))
        assertFalse(ClockAlarmRules.isListRequest(""))
    }

    @Test
    fun promptsStateClockRulesListLimitAndDesktopPhoneOnly() {
        val system = AgentPrompt.SYSTEM
        assertTrue(system.contains("set_clock_alarm"))
        assertTrue(system.contains("Alarm set"))
        assertTrue(system.contains("phone does not let an app list"))
        assertTrue(system.contains("ask one short question"))
        val ab = AgentPrompt.abliterated()
        assertTrue(ab.contains("set_clock_alarm works in Abliterated mode"))
        assertTrue(ab.contains("never call set_timer"))
        val desktopPrompt = listOf("../desktop/src/lib/prompt.js", "desktop/src/lib/prompt.js", "../../desktop/src/lib/prompt.js")
            .map { java.io.File(it) }
            .firstOrNull { it.isFile }
            ?.readText()
        assertTrue("desktop prompt should be readable in test cwd", desktopPrompt != null)
        assertTrue(desktopPrompt!!.contains("phone feature only"))
        assertTrue(desktopPrompt.contains("Rook reminder"))
    }
}
