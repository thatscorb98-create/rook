package com.corbin.pocketagent

import android.content.Context

/** Piece 85: the one active channel id. Abliterated mode ignores it and never writes it. */
object ChannelPrefs {
    private const val FILE = "rook_channels"
    private const val KEY = "active_v1"

    fun current(context: Context): Long {
        if (ModePrefs.isAbliterated(context)) return ChannelRules.DEFAULT_ID
        val id = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).getLong(KEY, ChannelRules.DEFAULT_ID)
        return id.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID
    }

    fun set(context: Context, id: Long): Boolean {
        if (ModePrefs.isAbliterated(context)) return false
        context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putLong(KEY, id.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID).commit()
        return true
    }
}
