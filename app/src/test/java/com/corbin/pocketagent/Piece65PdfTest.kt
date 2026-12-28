package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.Deflater

class Piece65PdfTest {
    private fun pdf(pageStreams: List<ByteArray>, compressed: Boolean, imageStream: ByteArray? = null): ByteArray {
        val out = ByteArrayOutputStream()
        val objects = ArrayList<String>()
        // 1: catalog, 2: pages, then for each page: page obj + content obj.
        objects.add("<< /Type /Catalog /Pages 2 0 R >>")
        val kids = (0 until pageStreams.size).joinToString(" ") { "${3 + it * 2} 0 R" }
        objects.add("<< /Type /Pages /Kids [$kids] /Count ${pageStreams.size} >>")
        var nextObj = 3
        for (i in pageStreams.indices) {
            val pageObj = nextObj
            val contentObj = nextObj + 1
            nextObj += 2
            val xobj = if (i == 0 && imageStream != null) " /XObject << /Im0 ${nextObj} 0 R >>" else ""
            val res = if (xobj.isNotEmpty()) " /Resources <<$xobj >>" else ""
            objects.add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents $contentObj 0 R$res >>")
            val data = if (compressed) deflate(pageStreams[i]) else pageStreams[i]
            val filter = if (compressed) " /Filter /FlateDecode" else ""
            val header = "<< /Length ${data.size}$filter >>\nstream\n"
            val sb = StringBuilder()
            sb.append(header)
            sb.append(String(data, Charsets.ISO_8859_1))
            sb.append("\nendstream")
            objects.add(sb.toString())
        }
        if (imageStream != null) {
            val img = "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageStream.size} >>\nstream\n" +
                String(imageStream, Charsets.ISO_8859_1) + "\nendstream"
            objects.add(img)
        }
        val sb = StringBuilder("%PDF-1.4\n")
        for (idx in objects.indices) {
            sb.append("${idx + 1} 0 obj\n").append(objects[idx]).append("\nendobj\n")
        }
        sb.append("%%EOF\n")
        out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        return out.toByteArray()
    }

    private fun deflate(bytes: ByteArray): ByteArray {
        val d = Deflater()
        d.setInput(bytes)
        d.finish()
        val out = ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (!d.finished()) {
            val n = d.deflate(buf)
            if (n > 0) out.write(buf, 0, n)
        }
        d.end()
        return out.toByteArray()
    }

    private fun stream(text: String): ByteArray = text.toByteArray(Charsets.ISO_8859_1)

    @Test
    fun readsThreePageUncompressedPdf() {
        val bytes = pdf(
            listOf(
                stream("BT /F1 12 Tf 72 720 Td (Hello page one) Tj ET"),
                stream("BT /F1 12 Tf 72 720 Td (Second page here) Tj ET"),
                stream("BT /F1 12 Tf 72 720 Td (And page three) Tj ET")
            ),
            compressed = false
        )
        assertEquals(3, PdfText.pageCount(bytes))
        val res = PdfText.extract(bytes)
        assertEquals(3, res.pageCount)
        assertEquals(listOf("Hello page one", "Second page here", "And page three"), res.pages)
        val all = PdfText.extractText(bytes)
        assertTrue(all.contains("Hello page one"))
        assertTrue(all.contains("Second page here"))
        assertTrue(all.contains("And page three"))
        assertFalse(PdfText.looksScanned(bytes))
    }

    @Test
    fun readsFlateCompressedTextStreams() {
        val bytes = pdf(
            listOf(
                stream("BT /F1 12 Tf 72 720 Td (Compressed first page) Tj ET"),
                stream("BT /F1 12 Tf 72 720 Td (Compressed second page) Tj ET")
            ),
            compressed = true
        )
        assertEquals(2, PdfText.pageCount(bytes))
        val res = PdfText.extract(bytes)
        assertEquals(listOf("Compressed first page", "Compressed second page"), res.pages)
    }

    @Test
    fun readsTjArraysSpacingAndEscapes() {
        val bytes = pdf(
            listOf(
                stream("BT [(Hel) -10 (lo) -150 (World)] TJ 0 -14 Td (Cost: \\(5\\) \\\\ ok) Tj T* (Line two) Tj ET")
            ),
            compressed = false
        )
        val pages = PdfText.extract(bytes).pages
        assertEquals(1, pages.size)
        assertTrue(pages[0].contains("Hello World"))
        assertTrue(pages[0].contains("Cost: (5) \\ ok"))
        assertTrue(pages[0].contains("Line two"))
    }

    @Test
    fun scannedPdfHasNoTextLayerAndIsFlagged() {
        val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xD9.toByte())
        val bytes = pdf(
            listOf(stream("q 100 0 0 100 0 0 cm /Im0 Do Q")),
            compressed = false,
            imageStream = jpeg
        )
        assertEquals(1, PdfText.pageCount(bytes))
        val res = PdfText.extract(bytes)
        assertEquals(1, res.pageCount)
        assertEquals(listOf(""), res.pages)
        assertTrue(PdfText.looksScanned(bytes))
        assertEquals("", PdfText.extractText(bytes))
    }

    @Test
    fun fallsBackToCountWhenNoPageObjects() {
        val raw = "%PDF-1.4\n<< /Type /Pages /Count 4 >>\n%%EOF\n".toByteArray(Charsets.ISO_8859_1)
        assertEquals(4, PdfText.pageCount(raw))
        assertEquals(4, PdfText.extract(raw).pages.size)
    }

    @Test
    fun zeroOrGarbageBytesDoNotThrow() {
        assertEquals(0, PdfText.pageCount(ByteArray(0)))
        assertEquals(0, PdfText.extract(ByteArray(0)).pageCount)
        val garbage = "not a pdf at all".toByteArray()
        assertEquals(0, PdfText.pageCount(garbage))
        assertFalse(PdfText.looksScanned(garbage))
        assertEquals("", PdfText.extractText(garbage))
    }

    @Test
    fun summaryWordingForAllReadAndPartialPages() {
        assertEquals(
            "that pdf is 12 pages, i read all of them",
            PdfText.pageSummary(12, (1..12).toList(), emptyList(), scanned = false, lookedAtPictures = false)
        )
        assertEquals(
            "that pdf is 1 page, i read all of it",
            PdfText.pageSummary(1, listOf(1), emptyList(), scanned = false, lookedAtPictures = false)
        )
        assertEquals(
            "that pdf is 3 pages, i read 2 of them. page 2 could not be read.",
            PdfText.pageSummary(3, listOf(1, 3), listOf(2), scanned = false, lookedAtPictures = false)
        )
        assertEquals(
            "that pdf is 4 pages, i read 2 of them. pages 2 and 4 could not be read.",
            PdfText.pageSummary(4, listOf(1, 3), listOf(2, 4), scanned = false, lookedAtPictures = false)
        )
        assertEquals(
            "that pdf is 5 pages, i couldn't read any of them. pages 1, 2 and 3 could not be read.",
            PdfText.pageSummary(5, emptyList(), listOf(1, 2, 3), scanned = false, lookedAtPictures = false)
        )
    }

    @Test
    fun summaryWordingForScannedPdfs() {
        assertEquals(
            "that pdf is 2 pages, i couldn't read the text layer, so i looked at the page pictures",
            PdfText.pageSummary(2, emptyList(), listOf(1, 2), scanned = true, lookedAtPictures = true)
        )
        assertEquals(
            "that pdf is 2 pages, but the pages have no text layer so i could not read them.",
            PdfText.pageSummary(2, emptyList(), listOf(1, 2), scanned = true, lookedAtPictures = false)
        )
        assertEquals(
            "that pdf is 1 page, but the page has no text layer so i could not read it.",
            PdfText.pageSummary(1, emptyList(), listOf(1), scanned = true, lookedAtPictures = false)
        )
    }
}
