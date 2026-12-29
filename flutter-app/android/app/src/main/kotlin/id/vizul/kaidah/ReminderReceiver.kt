package id.vizul.kaidah

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        val title = intent.getStringExtra("title") ?: "Pengingat Kaidah"
        val body = intent.getStringExtra("body") ?: "Waktunya dzikir & ibadah harian."
        val notifId = id.hashCode() and 0x7fffffff
        ReminderScheduler.showNotification(context, notifId, title, body)
        ReminderScheduler.rescheduleAfterFire(context, id)
    }
}
