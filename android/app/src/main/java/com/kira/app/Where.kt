package com.kira.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import org.json.JSONObject

/** Boss's current location, from the phone itself (no Google Play services needed). Sent to KIRA's server only when the app opens and with chat messages. */
object Where {
    private var lastPost = 0L

    fun granted(ctx: Context) =
        ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        ctx.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    fun last(ctx: Context): Location? {
        if (!granted(ctx)) return null
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        var best: Location? = null
        for (p in lm.getProviders(true)) {
            val l = try { lm.getLastKnownLocation(p) } catch (e: Exception) { null }
            if (l != null && (best == null || l.time > best.time)) best = l
        }
        return best
    }

    /** Fresh fix (Android 11+), else the last known one; posts it to the server. Never blocks the screen thread. */
    @SuppressLint("MissingPermission")
    fun refresh(ctx: Context, done: ((Location?) -> Unit)? = null) {
        if (!granted(ctx)) { done?.invoke(null); return }
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val fallback = last(ctx)
        val prov = listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER).firstOrNull { try { lm.isProviderEnabled(it) } catch (e: Exception) { false } }
        if (prov == null || Build.VERSION.SDK_INT < 30) { fallback?.let { post(ctx, it) }; done?.invoke(fallback); return }
        try {
            lm.getCurrentLocation(prov, null, ctx.mainExecutor) { l -> val use = l ?: fallback; if (use != null) post(ctx, use); done?.invoke(use) }
        } catch (e: Exception) { fallback?.let { post(ctx, it) }; done?.invoke(fallback) }
    }

    /** Throttled: at most once every 2 minutes. */
    fun sync(ctx: Context) {
        val now = System.currentTimeMillis()
        if (now - lastPost < 120_000 || Store(ctx).token.isEmpty()) return
        lastPost = now
        refresh(ctx)
    }

    private fun post(ctx: Context, l: Location) {
        bg { Api.call(ctx, "POST", "/location", JSONObject().put("lat", l.latitude).put("lon", l.longitude).put("acc", l.accuracy.toDouble())) }
    }

    /** Adds the last known fix to a chat request. */
    fun attach(ctx: Context, body: JSONObject): JSONObject {
        last(ctx)?.let { body.put("lat", it.latitude).put("lon", it.longitude).put("acc", it.accuracy.toDouble()) }
        return body
    }
}
