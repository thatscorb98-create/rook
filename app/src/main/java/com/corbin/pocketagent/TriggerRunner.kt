package com.corbin.pocketagent

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

/** Runs the real work a trigger starts: a saved instruction or a workflow. */
class TriggerRunner(private val context: Context) {
    suspend fun runInstruction(instruction: String, eventText: String, trigger: TriggerItem): String = withContext(Dispatchers.IO) {
        if (ModePrefs.isAbliterated(context)) return@withContext "Abliterated mode: trigger did not run."
        val db = MemoryDb(context)
        val bot = db.bot(BotRules.ROOK_ID) ?: Bot(BotRules.ROOK_ID, "Rook", "", "blue")
        if (bot.paused) return@withContext BotPauseRules.blockedLine(bot.name)
        val policy = BotModelAllowlist.resolve(BuiltInKeys.normalEndpoints(), bot, false)
        if (policy.stopped.isNotBlank()) return@withContext policy.stopped
        val endpoints = policy.endpoints
        if (endpoints.isEmpty()) return@withContext "Error: this build has no built-in model key."
        val overrideOn = endpoints.firstOrNull()?.botOverride == true
        val docsDir = context.getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(context.filesDir, "documents")
        val files = FileStore(docsDir, File(context.cacheDir, "incognito_files")) { false }
        val memory = MemoryService(db, incognito = { false })
        val tools = ToolRunner(memory = memory, files = files, web = BackgroundWeb(), chatLabel = "Trigger", background = true)
        val system = AgentPrompt.jobPrompt(instruction, memory.promptBlock(instruction)) +
            "\n\nThis run was started by a ${trigger.kind} trigger named \"${trigger.name}\". The event text is real. Do the saved instruction with it. Keep the answer short."
        val user = "Trigger event:\n$eventText\n\nSaved instruction:\n$instruction"
        val agent = Agent(ModelClient())
        val out = agent.run(
            endpoints = endpoints,
            maxSteps = 6,
            history = listOf(ChatMessage("user", user)),
            tools = tools,
            system = system,
            hardStopMs = 60_000L,
            purpose = if (overrideOn) BotModelRules.purpose("Trigger", bot.name, bot.model) else "Trigger",
            onStepStart = { },
            onStepEnd = { _, _, _ -> }
        )
        LastModelUsed.set(context, bot.id, agent.lastUsed)
        val text = out.trim().ifBlank { "The instruction finished with no answer." }
        BotModelAllowlist.unattendedResult(policy, text)
    }

    suspend fun runWorkflow(workflowId: String, eventText: String, trigger: TriggerItem): String {
        val pauseBot = MemoryDb(context).bot(BotRules.ROOK_ID)
        if (pauseBot?.paused == true) return BotPauseRules.blockedLine(pauseBot.name)
        if (workflowId == WorkflowRules.LRW_ID) {
            return LrwRunEngine(context).run("trigger")
        }
        val dir = File(context.filesDir, "lrw")
        val store = LrwStore(dir, incognito = { false })
        val ws = store.load()
        val wf = WorkflowRules.find(ws, workflowId) ?: return "Error: workflow $workflowId is not in the workspace."
        val nodes = wf.optJSONArray("nodes")
        val parts = ArrayList<String>()
        if (nodes != null) {
            for (i in 0 until nodes.length()) {
                val n = nodes.optJSONObject(i) ?: continue
                if (!n.optBoolean("enabled", true)) continue
                val instruction = n.optString("instruction").trim()
                parts.add("- " + n.optString("label", n.optString("type")) + (if (instruction.isNotBlank()) ": $instruction" else ""))
            }
        }
        if (parts.isEmpty()) return "Error: workflow ${wf.optString("name", workflowId)} has no enabled steps."
        val instruction = "Run this workflow step by step, in order, and report what each step found:\n" + parts.joinToString("\n")
        wf.put("lastRunAt", System.currentTimeMillis())
        WorkflowRules.saveWorkflow(ws, wf)
        store.save(ws)
        val out = runInstruction(instruction, "Workflow ${wf.optString("name", workflowId)} started by ${trigger.kind} trigger.\n$eventText", trigger)
        try {
            val fresh = store.load()
            val fw = WorkflowRules.find(fresh, workflowId)
            if (fw != null) {
                fw.put("lastRunAt", System.currentTimeMillis())
                fw.put("lastResult", out.replace(Regex("\\s+"), " ").take(160))
                WorkflowRules.saveWorkflow(fresh, fw)
                store.save(fresh)
            }
        } catch (e: Exception) { }
        return out
    }
}
