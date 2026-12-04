package com.kira.app

import android.Manifest
import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.provider.ContactsContract
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/** Is the internet really usable right now? ("validated" = Android checked that packets get through, not just that WiFi is connected.) */
object Net {
    fun online(ctx: Context): Boolean {
        return try {
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val net = cm.activeNetwork
            val caps = if (net == null) null else cm.getNetworkCapabilities(net)
            caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (e: Exception) { true }
    }
}

object DeviceState {
    fun locked(ctx: Context): Boolean = try { (ctx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked } catch (e: Exception) { false }
}

/**
 * Entries written while offline ("kharcha 200 chai", "2 glass paani", "weight 73.5"). Kept in the app's private storage and sent to the
 * Worker (POST /app/offline/sync) when the internet is back. Each entry has its own id, so a retry never saves it twice, and it carries
 * the time it was said, so "kal" means the day after Boss said it, not the day after it was synced.
 * An entry written while the phone was locked is marked locked, and the server then only accepts what chat accepts on a locked phone.
 */
object OfflineQueue {
    private const val KEY = "queue"
    private const val MAX = 300
    private val lock = Any()
    private val syncing = AtomicBoolean(false)

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("kira_offline", Context.MODE_PRIVATE)
    private fun load(ctx: Context): JSONArray = try { JSONArray(prefs(ctx).getString(KEY, "[]")) } catch (e: Exception) { JSONArray() }
    private fun save(ctx: Context, a: JSONArray) { prefs(ctx).edit().putString(KEY, a.toString()).apply() }

    fun count(ctx: Context): Int = synchronized(lock) { load(ctx).length() }

    /** kind = "say" (text), "water" (n) or "weight" (kg). Returns false when the queue is full. */
    fun add(ctx: Context, kind: String, fields: JSONObject): Boolean = synchronized(lock) {
        val a = load(ctx)
        if (a.length() >= MAX) {
            false
        } else {
            val id = java.util.UUID.randomUUID().toString().replace("-", "").take(12)
            a.put(fields.put("id", id).put("kind", kind).put("ts", System.currentTimeMillis()).put("locked", DeviceState.locked(ctx)))
            save(ctx, a)
            true
        }
    }

    private fun remove(ctx: Context, ids: Set<String>) {
        synchronized(lock) {
            val a = load(ctx)
            val keep = JSONArray()
            for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optString("id") !in ids) keep.put(o) }
            save(ctx, keep)
        }
    }

    /** Sends what is waiting (up to 50 at a time). `say` is told what happened (called from a background thread). Safe to call often. */
    fun sync(ctx: Context, say: (String) -> Unit) {
        val app = ctx.applicationContext
        if (Store(app).token.isEmpty() || count(app) == 0 || !Net.online(app)) return
        if (!syncing.compareAndSet(false, true)) return
        bg {
            try {
                var saved = 0
                val problems = ArrayList<String>()
                var rounds = 0
                while (rounds++ < 6) {
                    val batch = JSONArray()
                    synchronized(lock) { val a = load(app); for (i in 0 until minOf(a.length(), 50)) batch.put(a.get(i)) }
                    if (batch.length() == 0) break
                    val r = Api.call(app, "POST", "/offline/sync", JSONObject().put("items", batch))
                    val res = r.json?.optJSONArray("results")
                    if (!r.ok || res == null) break // no answer: everything stays queued
                    val finished = HashSet<String>()
                    for (i in 0 until res.length()) {
                        val x = res.getJSONObject(i)
                        val id = x.optString("id")
                        if (x.optBoolean("ok")) { finished.add(id); if (x.optString("say") != "pehle se save hai") saved++ }
                        else if (!x.optBoolean("retry")) { finished.add(id); problems.add(x.optString("say")) }
                    }
                    if (finished.isEmpty()) break // only retryable failures left: try again next time
                    remove(app, finished)
                }
                if (saved > 0 || problems.isNotEmpty()) {
                    val msg = buildString {
                        if (saved > 0) append("Offline likhi hui $saved entry ab server par save ho gayi.")
                        for (p in problems.take(3)) append("\n- ").append(p)
                    }
                    say(msg)
                }
            } finally { syncing.set(false) }
        }
    }
}

/**
 * A meeting that was recorded with no internet: the written-out text waits here (the audio is never kept) and its summary is made
 * when the internet is back. At most 3 meetings, each cut to 60,000 characters.
 */
object PendingMeetings {
    private const val KEY = "meetings"
    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("kira_offline", Context.MODE_PRIVATE)
    private fun load(ctx: Context): JSONArray = try { JSONArray(prefs(ctx).getString(KEY, "[]")) } catch (e: Exception) { JSONArray() }

    @Synchronized fun add(ctx: Context, title: String, transcript: String): Boolean {
        val a = load(ctx)
        if (a.length() >= 3) return false
        a.put(JSONObject().put("title", title.take(80)).put("transcript", transcript.take(60_000)))
        prefs(ctx).edit().putString(KEY, a.toString()).apply()
        return true
    }

    @Synchronized fun count(ctx: Context) = load(ctx).length()

    /** Uploads the waiting meetings one by one; each summary is handed to `say`. */
    fun upload(ctx: Context, say: (String) -> Unit) {
        val app = ctx.applicationContext
        if (count(app) == 0 || Store(app).token.isEmpty() || !Net.online(app)) return
        bg {
            while (true) {
                val first = synchronized(this) { load(app).let { if (it.length() == 0) null else it.getJSONObject(0) } } ?: break
                val r = Api.call(app, "POST", "/meeting", JSONObject().put("title", first.optString("title")).put("transcript", first.optString("transcript")))
                if (!(r.ok || r.code == 400)) break // 400 = too short to summarise: drop it; anything else: try again later
                synchronized(this) {
                    val a = load(app); val keep = JSONArray()
                    for (i in 1 until a.length()) keep.put(a.get(i))
                    prefs(app).edit().putString(KEY, keep.toString()).apply()
                }
                if (r.ok) say("Meeting '${first.optString("title").ifEmpty { "bina naam" }}' ka summary:\n" + (r.json?.optString("summary").orEmpty().ifEmpty { r.say }))
            }
        }
    }
}

/**
 * A small read-only copy of tasks, habits, spending, birthdays and reminders, refreshed (at most every 10 minutes) while the phone is
 * online AND unlocked, so "mere tasks dikhao" still works with no internet. The offline brain only reads it while the phone is unlocked,
 * the same rule the server uses. It is wiped when the phone is paired again.
 */
object OfflineCache {
    private const val KEY = "cache"
    @Volatile private var lastTry = 0L

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences("kira_offline", Context.MODE_PRIVATE)

    fun clear(ctx: Context) { prefs(ctx).edit().remove(KEY).apply(); lastTry = 0L }

    fun read(ctx: Context): JSONObject? = try { JSONObject(prefs(ctx).getString(KEY, "") ?: "") } catch (e: Exception) { null }

    fun habitNames(ctx: Context): List<String> {
        val a = read(ctx)?.optJSONArray("habits") ?: return emptyList()
        return (0 until a.length()).map { a.getJSONObject(it).optString("name") }.filter { it.isNotEmpty() }
    }

    private fun str(o: JSONObject, k: String): String = if (o.isNull(k)) "" else o.optString(k)

    fun refresh(ctx: Context, locked: Boolean) {
        val app = ctx.applicationContext
        val now = System.currentTimeMillis()
        if (locked || now - lastTry < 600_000 || Store(app).token.isEmpty() || !Net.online(app)) return
        lastTry = now
        bg {
            val life = Api.call(app, "GET", "/life?locked=0")
            val lj = life.json
            if (!life.ok || lj == null) return@bg
            val out = JSONObject().put("ts", System.currentTimeMillis())
            val tasks = JSONArray()
            lj.optJSONArray("tasks")?.let { a -> for (i in 0 until a.length()) { val t = a.getJSONObject(i); tasks.put(JSONObject().put("title", str(t, "title")).put("due", str(t, "due_day"))) } }
            out.put("tasks", tasks)
            val habits = JSONArray()
            lj.optJSONArray("habits")?.let { a -> for (i in 0 until a.length()) { val h = a.getJSONObject(i); habits.put(JSONObject().put("name", str(h, "name")).put("streak", h.optInt("streak")).put("done", h.optBoolean("doneToday"))) } }
            out.put("habits", habits)
            val sp = lj.optJSONObject("spend")
            if (sp != null) out.put("spend", JSONObject().put("today", sp.optDouble("today", 0.0)).put("month", sp.optDouble("month", 0.0)).put("budget", sp.optDouble("budget", 0.0)))
            val bd = JSONArray()
            lj.optJSONArray("birthdays")?.let { a -> for (i in 0 until a.length()) { val b = a.getJSONObject(i); bd.put(JSONObject().put("name", str(b, "name")).put("days", b.optInt("days"))) } }
            out.put("birthdays", bd)
            val st = Api.call(app, "GET", "/state")
            val rem = JSONArray()
            if (st.ok) st.json?.optJSONArray("reminders")?.let { a -> for (i in 0 until a.length()) { val r = a.getJSONObject(i); rem.put(JSONObject().put("text", str(r, "text")).put("due", str(r, "due"))) } }
            out.put("reminders", rem)
            prefs(app).edit().putString(KEY, out.toString()).apply()
        }
    }
}

/** "Rahul ko call karo": finds the contact whose name sounds like the spoken one (Roman or Devanagari). Needs the Contacts permission. */
object ContactLookup {
    class Hit(val name: String, val number: String)

    fun granted(ctx: Context) = ctx.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

    fun find(ctx: Context, query: String): Hit? {
        if (!granted(ctx)) return null
        var best: Hit? = null
        var bestScore = 0
        try {
            val cols = arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER)
            ctx.contentResolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, cols, null, null, null)?.use { c ->
                var n = 0
                while (c.moveToNext() && n++ < 20000) {
                    val name = c.getString(0) ?: continue
                    val num = c.getString(1) ?: continue
                    val sc = OText.nameScore(query, name)
                    if (sc > bestScore) { bestScore = sc; best = Hit(name, num) }
                }
            }
        } catch (e: Exception) { }
        return best
    }
}
