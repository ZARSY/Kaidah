package id.vizul.kaidah

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.util.Calendar

object ReminderScheduler {
    const val CHANNEL_ID = "kaidah_daily_reminders"
    private const val CHANNEL_NAME = "Pengingat Harian Kaidah"
    private const val PREFS_NAME = "kaidah_reminders"
    private const val KEY_ITEMS = "items_json"

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Pengingat waktu shalat dan dzikir harian."
                    enableVibration(true)
                }
                manager.createNotificationChannel(channel)
            }
        }
    }

    fun scheduleReminder(
        context: Context,
        id: String,
        enabled: Boolean,
        hour: Int,
        minute: Int,
        title: String,
        body: String
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val root = try {
            JSONObject(prefs.getString(KEY_ITEMS, "{}") ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }

        if (!enabled) {
            root.remove(id)
            prefs.edit().putString(KEY_ITEMS, root.toString()).apply()
            cancelAlarm(context, id)
            return
        }

        val entry = JSONObject().apply {
            put("id", id)
            put("hour", hour)
            put("minute", minute)
            put("title", title)
            put("body", body)
        }
        root.put(id, entry)
        prefs.edit().putString(KEY_ITEMS, root.toString()).apply()
        setAlarm(context, id, hour, minute, title, body, forceNextDay = false)
    }

    fun rescheduleAfterFire(context: Context, id: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val root = try {
            JSONObject(prefs.getString(KEY_ITEMS, "{}") ?: "{}")
        } catch (_: Exception) {
            return
        }
        val entry = root.optJSONObject(id) ?: return
        setAlarm(
            context,
            id,
            entry.optInt("hour", 5),
            entry.optInt("minute", 30),
            entry.optString("title", "Pengingat Kaidah"),
            entry.optString("body", ""),
            forceNextDay = true
        )
    }

    fun rescheduleAll(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val root = try {
            JSONObject(prefs.getString(KEY_ITEMS, "{}") ?: "{}")
        } catch (_: Exception) {
            return
        }
        val keys = root.keys()
        while (keys.hasNext()) {
            val id = keys.next()
            val entry = root.optJSONObject(id) ?: continue
            setAlarm(
                context,
                id,
                entry.optInt("hour", 5),
                entry.optInt("minute", 30),
                entry.optString("title", "Pengingat Kaidah"),
                entry.optString("body", ""),
                forceNextDay = false
            )
        }
    }

    private fun setAlarm(
        context: Context,
        id: String,
        hour: Int,
        minute: Int,
        title: String,
        body: String,
        forceNextDay: Boolean
    ) {
        ensureChannel(context)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = "id.vizul.kaidah.REMINDER_$id"
            putExtra("id", id)
            putExtra("title", title)
            putExtra("body", body)
        }
        val reqCode = id.hashCode() and 0x7fffffff
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (forceNextDay || cal.timeInMillis <= System.currentTimeMillis() + 1000L) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }

        alarmManager.setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,
            cal.timeInMillis,
            pendingIntent
        )
    }

    private fun cancelAlarm(context: Context, id: String) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = "id.vizul.kaidah.REMINDER_$id"
        }
        val reqCode = id.hashCode() and 0x7fffffff
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            reqCode,
            intent,
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
        )
        if (pendingIntent != null) {
            alarmManager.cancel(pendingIntent)
            pendingIntent.cancel()
        }
    }

    fun showNotification(context: Context, notifId: Int, title: String, body: String) {
        ensureChannel(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(notifId, notif)
    }
}
