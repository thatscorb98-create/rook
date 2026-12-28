package com.corbin.pocketagent

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 69b: What's new card and shared constrained dialogs stay inside the screen. */
class Piece69bTest {
    private val layout = File("src/main/res/layout/activity_main.xml").readText()
    private val ui = File("src/main/java/com/corbin/pocketagent/Ui.kt").readText()
    private val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()

    @Test
    fun whatsNewCardIsBoundedWithPinnedHeaderBodyScrollAndActions() {
        assertTrue(layout.contains("android:id=\"@+id/whatsNewScroll\""))
        assertTrue(layout.contains("android:layout_height=\"48dp\""))
        assertTrue(layout.contains("android:minHeight=\"48dp\""))
        assertTrue(layout.contains("android:minWidth=\"48dp\""))
        assertTrue(layout.contains("android:fadeScrollbars=\"false\""))
        assertTrue(layout.contains("android:scrollbars=\"vertical\""))
        assertTrue(layout.contains("android:overScrollMode=\"ifContentScrolls\""))
        assertTrue(layout.contains("android:breakStrategy=\"simple\""))
        // The Close button is in the header row, before the scrolling body and action row.
        val close = layout.indexOf("android:id=\"@+id/whatsNewClose\"")
        val scroll = layout.indexOf("android:id=\"@+id/whatsNewScroll\"")
        val release = layout.indexOf("android:id=\"@+id/whatsNewRelease\"")
        assertTrue(close in 0 until scroll)
        assertTrue(scroll in 0 until release)
        // Card is an overlay outside the vertical content flow, with top and bottom margins.
        assertTrue(layout.contains("android:id=\"@+id/whatsNewCard\""))
        assertTrue(layout.contains("android:layout_gravity=\"top\""))
        assertTrue(layout.contains("android:layout_marginTop=\"12dp\""))
        assertTrue(layout.contains("android:layout_marginBottom=\"12dp\""))
    }

    @Test
    fun updateFailureCardUsesSameConstrainedPattern() {
        assertTrue(layout.contains("android:id=\"@+id/updateScroll\""))
        val status = layout.indexOf("android:id=\"@+id/updateStatus\"")
        val scroll = layout.indexOf("android:id=\"@+id/updateScroll\"")
        val updateBtn = layout.indexOf("android:id=\"@+id/updateButton\"")
        assertTrue(scroll in 0 until status)
        assertTrue(status in 0 until updateBtn)
        assertTrue(main.contains("Ui.constrainCardToScreen(this@MainActivity, updateCard, updateScroll)"))
    }

    @Test
    fun sharedConstrainedWrapperBoundsCardAndKeepsActionsReachable() {
        assertTrue(ui.contains("fun constrainCardToScreen(activity: Activity, card: View, bodyScroll: ScrollView"))
        assertTrue(ui.contains("maxH"))
        assertTrue(ui.contains("bodyScroll.layoutParams"))
        assertTrue(ui.contains("constrainCardToScreen(activity, content, bodyScroll)"))
        assertTrue(main.contains("Ui.constrainCardToScreen(this@MainActivity, whatsNewCard, whatsNewScroll)"))
        assertTrue(main.contains("Ui.constrainCardToScreen(this, content, bodyScroll)"))
        assertTrue(ui.contains("isScrollbarFadingEnabled = false"))
        assertTrue(main.contains("whatsNewClose.setOnClickListener { whatsNewCard.visibility = View.GONE }"))
    }

    @Test
    fun copyAndModeHandlingUnchanged() {
        assertTrue(layout.contains("android:text=\"Close\""))
        assertTrue(layout.contains("android:text=\"Full release\""))
        assertTrue(main.contains("whatsNewTitle.text = \"What's new in Rook \$current\""))
        assertTrue(main.contains("if (store.isIncognito()) {"))
        assertTrue(File("src/main/java/com/corbin/pocketagent/ReleaseNotes.kt").readText().contains("1.63.0"))
    }
}
