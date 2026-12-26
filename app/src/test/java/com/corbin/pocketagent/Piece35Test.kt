package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece35Test {
    private val logins = listOf(
        VaultLogin(1, "Example Mail", "https://mail.example.com/login", "corbin", "personal"),
        VaultLogin(2, "Shop", "https://www.shop.test/account", "corbin@example.org", ""),
        VaultLogin(3, "Local", "http://localhost:8080/login", "demo", "note")
    )

    @Test fun hostAndSiteNormalize() {
        assertEquals("mail.example.com", VaultRules.host("https://mail.example.com/login?x=1"))
        assertEquals("mail.example.com", VaultRules.host("mail.example.com"))
        assertEquals("localhost", VaultRules.host("http://localhost:8080/login"))
        assertEquals("example.com", VaultRules.siteFromUrl("https://www.example.com/a"))
        assertEquals("", VaultRules.host(""))
    }

    @Test fun matchingUsesExactHostOnly() {
        assertTrue(VaultRules.matchesPage("https://mail.example.com/login", "https://www.mail.example.com/inbox"))
        assertTrue(VaultRules.matchesPage("https://www.shop.test/account", "https://shop.test/login"))
        assertFalse(VaultRules.matchesPage("https://shop.test/login", "https://evil.test/shop.test"))
        assertFalse(VaultRules.matchesPage("https://shop.test/login", "https://shop.test.evil.example/login"))
        assertFalse(VaultRules.matchesPage("", "https://shop.test/login"))
        assertEquals(1, VaultRules.matching(logins, "https://mail.example.com/inbox").size)
        assertEquals(0, VaultRules.matching(logins, "https://other.test/").size)
        assertEquals(1, VaultRules.matching(logins, "http://localhost:8080/other").size)
    }

    @Test fun matchInfoNamesSiteOrHidesForNoLogin() {
        assertNull(VaultRules.matchInfo(emptyList(), "https://mail.example.com/"))
        val hit = VaultRules.matchInfo(logins, "https://mail.example.com/inbox")
        assertNotNull(hit)
        assertEquals("Example Mail", hit!!.site)
        assertTrue(hit.matched)
        val miss = VaultRules.matchInfo(logins, "https://unmatched.test/login")
        assertNotNull(miss)
        assertFalse(miss!!.matched)
        assertEquals("unmatched.test", miss.site)
    }

    @Test fun searchCoversSiteUrlUsernameNote() {
        assertEquals(3, VaultRules.search(logins, "").size)
        assertEquals(listOf(1L), VaultRules.search(logins, "mail").map { it.id })
        assertEquals(listOf(2L), VaultRules.search(logins, "example.org").map { it.id })
        assertEquals(listOf(3L), VaultRules.search(logins, "nOtE").map { it.id })
        assertEquals(emptyList<VaultLogin>(), VaultRules.search(logins, "missing"))
    }

    @Test fun fillScriptQuotesValuesAndOnlyTargetsPageFields() {
        val s = VaultRules.fillScript("user\"name\\x", "p@ss\"word\\n</script>")
        assertTrue(s.contains("user"))
        assertTrue(s.contains("p@ss"))
        assertTrue(s.contains("\\\""))
        assertTrue(s.contains("t==='password'"))
        assertTrue(s.contains("dispatchEvent"))
        assertFalse(s.contains("console."))
        assertFalse(s.contains("fetch("))
    }

    @Test fun stepLabelHasOnlySite() {
        assertEquals("Filled saved login for Example Mail", VaultRules.fillStepLabel("  Example Mail "))
        assertFalse(VaultRules.fillStepLabel("Example Mail").contains("Filled saved login for Example Mail secret"))
    }

    @Test fun lockStartsLockedAndNeedsUnlock() {
        val m = VaultLockMachine()
        assertFalse(m.isUnlocked(1000L))
        m.unlock(1000L)
        assertTrue(m.isUnlocked(1000L))
        m.lock()
        assertFalse(m.isUnlocked(1000L))
    }

    @Test fun idleLocksAtTwoMinutes() {
        val m = VaultLockMachine()
        m.unlock(0L)
        assertFalse(m.checkIdle(VaultRules.IDLE_MS - 1))
        assertTrue(m.isUnlocked(VaultRules.IDLE_MS - 1))
        m.touch(VaultRules.IDLE_MS - 1)
        assertFalse(m.checkIdle(VaultRules.IDLE_MS + 1))
        assertTrue(m.isUnlocked(VaultRules.IDLE_MS + 2))
        assertTrue(m.checkIdle(2 * VaultRules.IDLE_MS + 1))
        assertFalse(m.isUnlocked(2 * VaultRules.IDLE_MS + 1))
    }

    @Test fun backgroundLocksOnlyWhenSettingOn() {
        val m = VaultLockMachine()
        m.unlock(10L)
        m.onAppBackground(false)
        assertTrue(m.isUnlocked(10L))
        m.onAppBackground(true)
        assertFalse(m.isUnlocked(10L))
    }

    @Test fun clipboardRuleOnlyClearsPasswordLabel() {
        assertTrue(VaultClipboardRules.shouldClear(VaultRules.CLIPBOARD_LABEL_PASSWORD))
        assertFalse(VaultClipboardRules.shouldClear(VaultRules.CLIPBOARD_LABEL_USERNAME))
        assertFalse(VaultClipboardRules.shouldClear(null))
        assertEquals(30, VaultRules.CLIPBOARD_SECONDS)
    }

    @Test fun abliteratedAndLockedCopyIsSafe() {
        assertEquals("Vault: off", VaultRules.ABL_OFF)
        assertTrue(VaultRules.ABL_OFF_BODY.contains("Nothing is read, written or filled"))
        assertTrue(VaultRules.LOCKED_TITLE.contains("locked"))
        assertTrue(VaultRules.STAYS_LOCKED.contains("stays locked"))
        assertTrue(VaultRules.COPIED_PASSWORD.contains("30 seconds"))
        assertTrue(VaultRules.CLIPBOARD_CLEARED.contains("cleared"))
        assertTrue(VaultRules.FILL_LABEL == "Fill from vault")
        assertTrue(VaultRules.NO_PASSWORD.contains("no password"))
    }

    @Test fun trimOrEmptyHandlesNull() {
        assertEquals("", VaultRules.trimOrEmpty(null))
        assertEquals("a", VaultRules.trimOrEmpty(" a "))
    }
}
