package com.corbin.pocketagent

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Bundle

/**
 * Watches app foreground/background for the app lock.
 * Going to the background locks an unlocked app again. Coming back to an unlocked-but-now-locked
 * app puts the opaque LockActivity shield on top before anything can be read or tapped.
 */
class RookApp : Application(), Application.ActivityLifecycleCallbacks {
    private var started = 0

    override fun onCreate() {
        super.onCreate()
        JobApp.context = applicationContext
        AppLock.init(AppLockPrefs.enabled(this))
        registerActivityLifecycleCallbacks(this)
        // Piece 62: durable background runs and scheduled work do not depend on the activity.
        RunQueueRecovery.recoverOnStart(this)
        // Piece 63: re-arm one durable WorkManager poll job per enabled trigger.
        Thread { try { EventTriggerEngine.rearmAll(applicationContext) } catch (e: Exception) { } }.start()
        // Piece 64: reload saved alarms on launch and catch up any that came due while Rook was closed.
        Thread { try { AlarmBridge.rearmAll(applicationContext) } catch (e: Exception) { } }.start()
        Thread {
            try {
                val db = MemoryDb(applicationContext)
                if (!ModePrefs.isAbliterated(applicationContext)) {
                    val now = System.currentTimeMillis()
                    for (job in db.activeJobs()) {
                        try {
                            val delay = (job.nextRunAt - now).coerceAtLeast(0L)
                            if (job.periodic) WorkManagerOps.enqueuePeriodic(job.uniqueName, job.id, job.intervalMinutes, delay)
                            else WorkManagerOps.enqueueOnce(job.uniqueName, job.id, delay)
                        } catch (e: Exception) { }
                    }
                }
            } catch (e: Exception) { }
        }.start()
    }

    override fun onActivityStarted(activity: Activity) {
        started++
        isForeground = true
    }

    override fun onActivityStopped(activity: Activity) {
        started = (started - 1).coerceAtLeast(0)
        isForeground = started > 0
        if (started == 0) {
            when (AppLock.machine.state) {
                LockState.UNLOCKED -> AppLock.machine.onAppBackground()
                LockState.LOCKED -> AppLock.promptOnNextResume = true
                LockState.PROMPTING, LockState.OFF -> {}
            }
            if (VaultSession.isUnlocked()) {
                VaultSession.onAppBackground(VaultPrefs.lockOnClose(this))
                if (!VaultSession.isUnlocked()) VaultClipboard.clearNow(this)
            }
        }
    }

    override fun onActivityResumed(activity: Activity) {
        if (activity is LockActivity) return
        if (!AppLockPrefs.enabled(this)) return
        if (!AppLock.machine.needsLock || AppLock.shieldShowing) return
        if (activity.isFinishing) return
        AppLock.shieldShowing = true
        try {
            activity.startActivity(Intent(activity, LockActivity::class.java))
        } catch (e: Exception) {
            AppLock.shieldShowing = false
        }
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}

    companion object {
        /** True while any Rook screen is visible, so chat answers do not buzz the phone in the foreground. */
        @Volatile
        var isForeground: Boolean = false
    }
}
