package com.corbin.pocketagent

import android.content.Context
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.text.style.UnderlineSpan
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TableLayout
import android.widget.TableRow
import android.widget.TextView

/** Draws parsed Markdown blocks as real headings, lists, quotes, code and tables. */
object MarkdownUi {
    fun render(target: LinearLayout, text: String, palette: Palette, density: Float, compact: Boolean) {
        target.removeAllViews()
        val blocks = MarkdownViewer.parse(text)
        val dp = { v: Int -> (v * density).toInt() }
        for (block in blocks) {
            when (block.kind) {
                MdKind.H1, MdKind.H2, MdKind.H3 -> {
                    val tv = styled(target.context, block.spans, palette, palette.textPrimary)
                    tv.setTypeface(Typeface.DEFAULT, Typeface.BOLD)
                    val size = when (block.kind) {
                        MdKind.H1 -> if (compact) 18f else 22f
                        MdKind.H2 -> if (compact) 16f else 18f
                        else -> if (compact) 14.5f else 16f
                    }
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
                    tv.setLineSpacing(0f, 1.22f)
                    tv.setPadding(0, dp(if (block.kind == MdKind.H1) 8 else 10), 0, dp(5))
                    target.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
                MdKind.PARAGRAPH -> {
                    val tv = styled(target.context, block.spans, palette, palette.textPrimary)
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 15f else 15.5f)
                    tv.setLineSpacing(0f, 1.28f)
                    tv.setPadding(0, 0, 0, dp(8))
                    target.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
                MdKind.BULLET -> {
                    val tv = styled(target.context, block.spans, palette, palette.textPrimary)
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 15f else 15.5f)
                    tv.setLineSpacing(0f, 1.26f)
                    tv.setPadding(dp(14), 0, 0, dp(5))
                    tv.text = SpannableStringBuilder("•  ").append(tv.text)
                    target.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
                MdKind.NUMBERED -> {
                    val tv = styled(target.context, block.spans, palette, palette.textPrimary)
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 15f else 15.5f)
                    tv.setLineSpacing(0f, 1.26f)
                    tv.setPadding(dp(14), 0, 0, dp(5))
                    tv.text = SpannableStringBuilder(block.ordinal.toString() + ".  ").append(tv.text)
                    target.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
                MdKind.QUOTE -> {
                    val tv = styled(target.context, block.spans, palette, palette.textSecondary)
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 14.5f else 15f)
                    tv.setLineSpacing(0f, 1.25f)
                    tv.setPadding(dp(12), dp(3), dp(6), dp(3))
                    val row = LinearLayout(target.context).apply {
                        orientation = LinearLayout.HORIZONTAL
                        setPadding(dp(2), dp(3), 0, dp(8))
                    }
                    val bar = android.view.View(target.context)
                    bar.setBackgroundColor(palette.accentTop)
                    row.addView(bar, LinearLayout.LayoutParams(dp(3), ViewGroup.LayoutParams.MATCH_PARENT))
                    row.addView(tv, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                    target.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
                MdKind.CODE -> {
                    val tv = TextView(target.context)
                    tv.text = block.spans.joinToString("") { it.text }
                    tv.typeface = Typeface.MONOSPACE
                    tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, if (compact) 12f else 13f)
                    tv.setTextColor(palette.textPrimary)
                    tv.setLineSpacing(0f, 1.2f)
                    tv.setTextIsSelectable(true)
                    tv.setPadding(dp(10), dp(8), dp(10), dp(8))
                    tv.background = Ui.rounded(density, palette.stepFill, palette.stepStroke, 1f, 10f)
                    val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    lp.bottomMargin = dp(9)
                    target.addView(tv, lp)
                }
                MdKind.TABLE -> {
                    val lp = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    lp.bottomMargin = dp(9)
                    target.addView(table(target.context, block.rows, palette, density, dp), lp)
                }
            }
        }
    }

    private fun styled(ctx: Context, spans: List<MdSpan>, palette: Palette, color: Int): TextView {
        val tv = TextView(ctx)
        tv.setTextColor(color)
        tv.setTextIsSelectable(false)
        val ssb = SpannableStringBuilder()
        for (span in spans) {
            val start = ssb.length
            ssb.append(span.text)
            val end = ssb.length
            if (end <= start) continue
            if (span.bold) ssb.setSpan(StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.italic) ssb.setSpan(StyleSpan(Typeface.ITALIC), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.code) ssb.setSpan(TypefaceSpan("monospace"), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.linkUrl != null) ssb.setSpan(UnderlineSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        tv.text = ssb
        return tv
    }

    private fun table(ctx: Context, rows: List<List<String>>, palette: Palette, density: Float, dp: (Int) -> Int): HorizontalScrollView {
        val table = TableLayout(ctx)
        table.setPadding(0, 0, 0, 0)
        val widest = rows.maxOfOrNull { it.size } ?: 0
        for ((rIndex, row) in rows.withIndex()) {
            val tr = TableRow(ctx)
            val isHeader = rIndex == 0 && rows.size > 1
            for (c in 0 until widest) {
                val value = row.getOrNull(c).orEmpty()
                val cell = TextView(ctx)
                cell.setTextColor(if (isHeader) palette.accentText else palette.textOnCard)
                cell.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                cell.setLineSpacing(0f, 1.2f)
                cell.maxWidth = dp(230)
                cell.minWidth = dp(92)
                cell.setPadding(dp(10), dp(8), dp(10), dp(8))
                if (isHeader) {
                    cell.setTypeface(Typeface.DEFAULT, Typeface.BOLD)
                    cell.background = Ui.gradient(density, palette.accentTop, palette.accentBottom, palette.divider, 0.8f, 0f)
                } else {
                    val fill = if (rIndex % 2 == 0) palette.cardTop else palette.cardBottom
                    cell.background = Ui.gradient(density, fill, fill, palette.divider, 0.8f, 0f)
                }
                styledInto(ctx, cell, MarkdownViewer.inline(value), palette, if (isHeader) palette.accentText else palette.textOnCard)
                val lp = TableRow.LayoutParams()
                lp.width = ViewGroup.LayoutParams.WRAP_CONTENT
                lp.height = ViewGroup.LayoutParams.MATCH_PARENT
                tr.addView(cell, lp)
            }
            table.addView(tr)
        }
        val hscroll = HorizontalScrollView(ctx)
        hscroll.isFillViewport = true
        hscroll.clipToPadding = false
        hscroll.addView(table)
        return hscroll
    }

    private fun styledInto(ctx: Context, tv: TextView, spans: List<MdSpan>, palette: Palette, color: Int) {
        tv.setTextColor(color)
        tv.setTextIsSelectable(false)
        val ssb = SpannableStringBuilder()
        for (span in spans) {
            val start = ssb.length
            ssb.append(span.text)
            val end = ssb.length
            if (end <= start) continue
            if (span.bold) ssb.setSpan(StyleSpan(Typeface.BOLD), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.italic) ssb.setSpan(StyleSpan(Typeface.ITALIC), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.code) ssb.setSpan(TypefaceSpan("monospace"), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (span.linkUrl != null) ssb.setSpan(UnderlineSpan(), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        tv.text = ssb
    }
}
