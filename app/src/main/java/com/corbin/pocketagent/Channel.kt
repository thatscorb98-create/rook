package com.corbin.pocketagent

import java.util.Locale

/** Piece 85: a named place for one subject. Chats, memory, drafts, follow-ups and alarms stay inside it. */
data class Channel(
    val id: Long,
    val name: String,
    val instructions: String = "",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
    val lastUsedAt: Long = 0L
)

object ChannelRules {
    const val DEFAULT_ID = 1L
    const val DEFAULT_NAME = "Main"
    const val MAX_NAME = 40
    const val MAX_ABOUT = 600
    const val VISIBILITY_LINE = "In this channel, bots see only this channel's chats, memory and about text. Facts from other channels stay hidden."
    const val ABL_OFF = "Channels are off in Abliterated mode. Nothing is read or written."
    const val SYNC_NOTE = "Channels stay on this device. Sync carries only the Main channel for now."
    const val EMPTY = "No channels yet."

    fun cleanName(value: String?): String =
        (value ?: "").replace(Regex("\\s+"), " ").trim().take(MAX_NAME)

    fun cleanAbout(value: String?): String =
        (value ?: "").replace(Regex("\\s+"), " ").trim().take(MAX_ABOUT)

    fun normalize(channel: Channel): Channel =
        channel.copy(name = cleanName(channel.name).ifBlank { DEFAULT_NAME }, instructions = cleanAbout(channel.instructions))

    /** Empty when the name is fine; otherwise one plain line. */
    fun validateName(name: String?, existing: List<Channel>, excludeId: Long = -1L): String {
        val clean = cleanName(name)
        if (clean.isEmpty()) return "A channel needs a name."
        if (clean.equals("Abliterated", true)) return "That name is reserved."
        if (existing.any { it.id != excludeId && it.name.equals(clean, true) }) return "A channel with that name already exists."
        return ""
    }

    /** Recent channels first, then the rest by creation order. */
    fun recentFirst(channels: List<Channel>): List<Channel> =
        channels.sortedWith(
            compareByDescending<Channel> { it.lastUsedAt > 0L }
                .thenByDescending { it.lastUsedAt }
                .thenBy { it.createdAt }
                .thenBy { it.id }
        )

    fun displayName(channel: Channel?): String =
        channel?.name?.takeIf { it.isNotBlank() } ?: DEFAULT_NAME

    fun aboutLine(channel: Channel): String {
        val about = cleanAbout(channel.instructions)
        return if (about.isEmpty()) "No about text yet." else about
    }

    fun promptBlock(channel: Channel): String {
        val name = displayName(channel)
        val about = cleanAbout(channel.instructions)
        val sb = StringBuilder()
        sb.append("About this channel (").append(name).append("):")
        if (about.isEmpty()) sb.append(" no extra about text yet.")
        else sb.append(' ').append(about)
        sb.append("\nYou only see memory, chats and notes from the \"").append(name).append("\" channel. Facts from other channels stay hidden.")
        return sb.toString()
    }

    /** Channel from a palette or menu id such as channel:3. */
    fun idFromEntry(entryId: String): Long? =
        if (entryId.startsWith("channel:")) entryId.removePrefix("channel:").toLongOrNull()?.takeIf { it > 0L } else null

    fun key(value: String?): String = cleanName(value).lowercase(Locale.US)
}
