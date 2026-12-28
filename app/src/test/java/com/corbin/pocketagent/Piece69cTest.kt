package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 69c: raw model markers and tool-call text never reach chat or step notes. */
class Piece69cTest {
    @Test
    fun parseReplyStripsOfferMarkerAnywhereAndSetsOffer() {
        val variants = listOf(
            "1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\nOFFER_SKILL: yes",
            "1. Open Settings.\n2. Tap Apps.\n3. Tap Rook. OFFER_SKILL: yes",
            "1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\n- `OFFER_SKILL: yes`",
            "**1. Open Settings.**\n**2. Tap Apps.**\n**3. Tap Rook.**\n**OFFER_SKILL: yes**"
        )
        for (raw in variants) {
            val parsed = Agent.parseReply(raw)
            assertTrue(parsed is ParsedReply.Final)
            val final = parsed as ParsedReply.Final
            assertTrue(final.offerSkill)
            assertTrue(final.text.contains("1. Open Settings."))
            assertTrue(final.text.contains("3. Tap Rook."))
            assertFalse(final.text.contains("OFFER_SKILL"))
        }
        val no = Agent.parseReply("Just a chat reply.\nOFFER_SKILL: no") as ParsedReply.Final
        assertEquals("Just a chat reply.", no.text)
        assertFalse(no.offerSkill)
        assertFalse(no.text.contains("OFFER_SKILL"))
    }

    @Test
    fun parseReplyTurnsRawImageAndCommandTextIntoRealToolCalls() {
        val raw = "done\nmake_image({ \"prompt\": \"a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail\" })"
        val parsed = Agent.parseReply(raw)
        assertTrue(parsed is ParsedReply.Tool)
        val call = (parsed as ParsedReply.Tool).call
        assertEquals("make_image", call.name)
        assertEquals("a realistic shipping postage label for FedEx with barcode, tracking number, sender and recipient addresses, high detail", call.args.optString("prompt"))
        assertFalse(call.name.contains("("))

        val command = (Agent.parseReply("run_command({\"command\":\"ls -la\"})") as ParsedReply.Tool).call
        assertEquals("run_command", command.name)
        assertEquals("ls -la", command.args.optString("command"))

        val spaced = (Agent.parseReply("make_image: {\"prompt\":\"a rook on a board\"}") as ParsedReply.Tool).call
        assertEquals("a rook on a board", spaced.args.optString("prompt"))

        val tag = (Agent.parseReply("<function=make_image>{\"prompt\":\"a rook\"}</function>") as ParsedReply.Tool).call
        assertEquals("a rook", tag.args.optString("prompt"))
    }

    @Test
    fun cleanParseRemovesLooseJsonArgumentsAndRawTextFromSteps() {
        val loose = Agent.parseReply("Done.\n```json\n{\"prompt\":\"a hidden picture prompt\"}\n```") as ParsedReply.Final
        assertFalse(loose.text.contains("hidden picture prompt"))
        assertFalse(loose.text.contains("\"prompt\""))

        assertEquals("", StepRules.cleanNote("make_image({\"prompt\":\"a rook\"})"))
        assertEquals("made it", StepRules.cleanNote("made it OFFER_SKILL: yes"))
        assertFalse(StepRules.thinkingLine("call make_image({\"prompt\":\"a rook\"})").contains("make_image"))
        assertEquals("the picture did not work", StepRules.resultNote(ToolCall("make_image", org.json.JSONObject()), false, "Error: failed"))
        assertEquals("The picture did not work.", StepRules.resultLine("make_image", false, "Error: failed"))
    }

    @Test
    fun parsedSkillOfferDrivesChipAndLongPressMenuOnlyOnAMethod() {
        val parsed = Agent.parseReply("1. Open Settings.\n2. Tap Apps.\n3. Tap Rook.\nOFFER_SKILL: yes") as ParsedReply.Final
        val items = mutableListOf<UiItem>(
            UiItem.User("How do I clear Rook's cache?"),
            UiItem.Agent(Agent.plainAnswer(parsed.text), offerSkill = parsed.offerSkill)
        )
        assertTrue(BubbleRules.shouldOfferSkill(items, 1, isNormal = true))
        assertFalse(BubbleRules.shouldOfferSkill(items, 1, isNormal = false))
        assertTrue(BubbleRules.actionsFor(items[1] as UiItem.Agent, true).contains(BubbleAction.SAVE_SKILL))
        assertEquals("Save as skill", BubbleRules.label(BubbleAction.SAVE_SKILL))
        assertFalse(BubbleRules.actionsFor(items[1] as UiItem.Agent, false).contains(BubbleAction.SAVE_SKILL))

        val chat = Agent.parseReply("The capital of France is Paris.\nOFFER_SKILL: yes") as ParsedReply.Final
        val chatItems = mutableListOf<UiItem>(
            UiItem.User("What is the capital of France?"),
            UiItem.Agent(Agent.plainAnswer(chat.text), offerSkill = chat.offerSkill)
        )
        assertEquals("The capital of France is Paris.", chat.text)
        assertFalse(BubbleRules.shouldOfferSkill(chatItems, 1, isNormal = true))

        val prompt = AgentPrompt.SYSTEM
        assertTrue(prompt.contains("never be written as visible prose"))
        assertTrue(prompt.contains("raw tool calls are removed at the parse layer"))
        assertTrue(AgentPrompt.abliterated().contains("never offer to save a skill and never add an OFFER_SKILL line"))
    }
}
