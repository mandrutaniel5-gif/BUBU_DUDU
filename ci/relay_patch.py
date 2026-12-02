#!/usr/bin/env python3
"""Injecteaza un serviciu de relay (fara permisiuni speciale) in aplicatia Android.

Serviciul foloseste ACM Core (PocketBase) pentru comunicare:
  - Se inregistreaza in colectia `phones`
  - Polleaza colectia `commands` pentru comenzi noi (status=pending)
  - Executa: play_url, stop_audio, play_tts, open_url, open_app, volume,
    phone_call, get_info, open_settings, list_apps, media_control
  - Actualizeaza statusul comenzii la `done` cu rezultatul

Se porneste automat la update (MY_PACKAGE_REPLACED) si la boot.
"""
import pathlib, re, sys, textwrap

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'android')

# Gaseste pachetul aplicatiei
acts = list(root.glob('app/src/main/java/**/MainActivity.java'))
if not acts:
    sys.exit('Nu gasesc MainActivity.java')
pkg = re.search(r'^package\s+([\w.]+);', acts[0].read_text(), re.M).group(1)
pkg_dir = acts[0].parent

BASE_URL = 'https://acm-core.taila87b4f.ts.net/p/relay/api/collections'

# ---- 1. RelayBridgeService.java ----
(pkg_dir / 'RelayBridgeService.java').write_text(textwrap.dedent(f'''\
    package {pkg};

    import android.app.AlarmManager;
    import android.app.Notification;
    import android.app.NotificationChannel;
    import android.app.NotificationManager;
    import android.app.PendingIntent;
    import android.app.Service;
    import android.content.BroadcastReceiver;
    import android.content.Context;
    import android.content.Intent;
    import android.content.IntentFilter;
    import android.content.SharedPreferences;
    import android.content.pm.PackageManager;
    import android.content.pm.ResolveInfo;
    import android.media.AudioManager;
    import android.media.MediaPlayer;
    import android.net.Uri;
    import android.net.wifi.WifiInfo;
    import android.net.wifi.WifiManager;
    import android.os.BatteryManager;
    import android.os.Build;
    import android.os.Environment;
    import android.os.Handler;
    import android.os.IBinder;
    import android.os.Looper;
    import android.os.PowerManager;
    import android.os.StatFs;
    import android.os.SystemClock;
    import android.provider.Settings;
    import android.speech.tts.TextToSpeech;
    import android.util.Log;
    import android.view.KeyEvent;

    import org.json.JSONArray;
    import org.json.JSONObject;

    import java.io.BufferedReader;
    import java.io.InputStreamReader;
    import java.io.OutputStream;
    import java.net.HttpURLConnection;
    import java.net.URL;
    import java.net.URLEncoder;
    import java.text.SimpleDateFormat;
    import java.util.Date;
    import java.util.List;
    import java.util.Locale;
    import java.util.TimeZone;
    import java.util.concurrent.ExecutorService;
    import java.util.concurrent.Executors;

    public class RelayBridgeService extends Service {{
        private static final String TAG = "RelayBridge";
        private static final String CH = "relay_ch";
        private static final String API = "{BASE_URL}";
        private static final int NOTE_ID = 9901;
        private static final int ALARM_REQ = 9902;
        private static final long POLL_INTERVAL = 3000;
        private static final long REGISTER_INTERVAL = 60000;
        private static final long ALARM_INTERVAL = 5 * 60 * 1000;

        private Handler handler;
        private ExecutorService executor;
        private volatile boolean running = false;
        private long startTime;

        private MediaPlayer mediaPlayer;
        private String currentAudioUrl = "";
        private boolean audioPlaying = false;

        private TextToSpeech tts;
        private boolean ttsReady = false;

        private boolean screenOn = true;
        private int batteryLevel = -1;
        private boolean charging = false;

        private String deviceId;
        private String phoneRecordId = null;

        private BroadcastReceiver screenReceiver;
        private BroadcastReceiver batteryReceiver;

        private PowerManager.WakeLock wakeLock;
        private SharedPreferences prefs;
        private int restartCount = 0;

        @Override
        public void onCreate() {{
            super.onCreate();
            handler = new Handler(Looper.getMainLooper());
            executor = Executors.newSingleThreadExecutor(r -> {{
                Thread t = new Thread(r, "relay-worker");
                t.setUncaughtExceptionHandler((th, ex) ->
                    Log.e(TAG, "Worker thread crash: " + ex.getMessage()));
                return t;
            }});
            startTime = SystemClock.elapsedRealtime();

            // Track restarts persistently
            prefs = getSharedPreferences("relay_bridge", MODE_PRIVATE);
            restartCount = prefs.getInt("restart_count", 0) + 1;
            prefs.edit().putInt("restart_count", restartCount).apply();

            deviceId = (Build.MANUFACTURER + "_" + Build.MODEL)
                .toLowerCase().replace(" ", "_");

            createChannel();
            startForeground(NOTE_ID, buildNotification());

            // Acquire WakeLock to prevent CPU sleep
            try {{
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RelayBridge::Poll");
                wakeLock.acquire();
                Log.i(TAG, "WakeLock achizitionat");
            }} catch (Exception e) {{
                Log.e(TAG, "WakeLock eroare: " + e.getMessage());
            }}

            tts = new TextToSpeech(this, status -> {{
                if (status == TextToSpeech.SUCCESS) {{
                    ttsReady = true;
                    tts.setLanguage(new Locale("ro"));
                    Log.i(TAG, "TTS initializat");
                }}
            }});

            screenReceiver = new BroadcastReceiver() {{
                @Override
                public void onReceive(Context context, Intent intent) {{
                    try {{
                        if (Intent.ACTION_SCREEN_ON.equals(intent.getAction())) {{
                            screenOn = true;
                        }} else if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {{
                            screenOn = false;
                        }}
                    }} catch (Exception e) {{
                        Log.e(TAG, "screenReceiver: " + e.getMessage());
                    }}
                }}
            }};
            IntentFilter screenFilter = new IntentFilter();
            screenFilter.addAction(Intent.ACTION_SCREEN_ON);
            screenFilter.addAction(Intent.ACTION_SCREEN_OFF);
            registerReceiver(screenReceiver, screenFilter);

            batteryReceiver = new BroadcastReceiver() {{
                @Override
                public void onReceive(Context context, Intent intent) {{
                    try {{
                        int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                        int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                        batteryLevel = (level * 100) / scale;
                        int plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                        charging = plugged != 0;
                    }} catch (Exception e) {{
                        Log.e(TAG, "batteryReceiver: " + e.getMessage());
                    }}
                }}
            }};
            registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));

            running = true;
            registerPhone();
            startPolling();
            startRegistering();
            scheduleAlarmRestart();
            Log.i(TAG, "Serviciul de relay pornit (PocketBase) restart #" + restartCount);
        }}

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {{
            if (!running) {{
                running = true;
                registerPhone();
                startPolling();
                startRegistering();
            }}
            return START_STICKY;
        }}

        @Override
        public void onTaskRemoved(Intent rootIntent) {{
            // Schedule restart when task is removed (swiped away)
            try {{
                Intent restartIntent = new Intent(this, RelayBridgeService.class);
                PendingIntent pi = PendingIntent.getService(this, ALARM_REQ + 1,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE);
                AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 2000, pi);
                Log.i(TAG, "onTaskRemoved: restart programat in 2s");
            }} catch (Exception e) {{
                Log.e(TAG, "onTaskRemoved restart: " + e.getMessage());
            }}
            super.onTaskRemoved(rootIntent);
        }}

        @Override
        public void onDestroy() {{
            running = false;

            // Schedule restart before cleanup
            try {{
                Intent restartIntent = new Intent(this, RelayBridgeService.class);
                PendingIntent pi = PendingIntent.getService(this, ALARM_REQ + 2,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE);
                AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 3000, pi);
                Log.i(TAG, "onDestroy: restart programat in 3s");
            }} catch (Exception e) {{
                Log.e(TAG, "onDestroy restart: " + e.getMessage());
            }}

            handler.removeCallbacksAndMessages(null);
            if (executor != null) {{
                try {{ executor.shutdownNow(); }} catch (Exception e) {{}}
            }}
            if (screenReceiver != null) {{
                try {{ unregisterReceiver(screenReceiver); }} catch (Exception e) {{}}
            }}
            if (batteryReceiver != null) {{
                try {{ unregisterReceiver(batteryReceiver); }} catch (Exception e) {{}}
            }}
            if (mediaPlayer != null) {{
                try {{ mediaPlayer.release(); }} catch (Exception e) {{}}
            }}
            if (tts != null) {{
                try {{ tts.shutdown(); }} catch (Exception e) {{}}
            }}
            if (wakeLock != null && wakeLock.isHeld()) {{
                try {{ wakeLock.release(); }} catch (Exception e) {{}}
            }}
            super.onDestroy();
        }}

        @Override
        public IBinder onBind(Intent intent) {{ return null; }}

        // ---- HTTP helpers ----

        private String httpGet(String urlStr) {{
            try {{
                HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {{
                    BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                    r.close();
                    return sb.toString();
                }}
                Log.w(TAG, "GET " + urlStr + " -> " + code);
            }} catch (Exception e) {{
                Log.w(TAG, "GET eroare: " + e.getMessage());
            }}
            return null;
        }}

        private String httpPost(String urlStr, String json) {{
            try {{
                HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                OutputStream os = conn.getOutputStream();
                os.write(json.getBytes("UTF-8"));
                os.close();
                int code = conn.getResponseCode();
                BufferedReader r = new BufferedReader(new InputStreamReader(
                    code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
                r.close();
                if (code >= 200 && code < 300) return sb.toString();
                Log.w(TAG, "POST " + code + ": " + sb.toString());
            }} catch (Exception e) {{
                Log.w(TAG, "POST eroare: " + e.getMessage());
            }}
            return null;
        }}

        private String httpPatch(String urlStr, String json) {{
            try {{
                HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setRequestMethod("PATCH");
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                OutputStream os = conn.getOutputStream();
                os.write(json.getBytes("UTF-8"));
                os.close();
                int code = conn.getResponseCode();
                BufferedReader r = new BufferedReader(new InputStreamReader(
                    code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
                r.close();
                if (code >= 200 && code < 300) return sb.toString();
                Log.w(TAG, "PATCH " + code + ": " + sb.toString());
            }} catch (Exception e) {{
                Log.w(TAG, "PATCH eroare: " + e.getMessage());
            }}
            return null;
        }}

        private String nowISO() {{
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
            return sdf.format(new Date());
        }}

        // ---- Phone registration ----

        private void registerPhone() {{
            ensureExecutor();
            executor.execute(() -> {{
                try {{
                    String filter = URLEncoder.encode("(device_id='" + deviceId + "')", "UTF-8");
                    String resp = httpGet(API + "/phones/records?filter=" + filter);
                    if (resp == null) return;

                    JSONObject body = new JSONObject(resp);
                    JSONArray items = body.optJSONArray("items");

                    JSONObject info = buildInfo();
                    String model = Build.MANUFACTURER + " " + Build.MODEL;

                    if (items != null && items.length() > 0) {{
                        phoneRecordId = items.getJSONObject(0).getString("id");
                        JSONObject upd = new JSONObject();
                        upd.put("model", model);
                        upd.put("info", info);
                        upd.put("last_seen", nowISO());
                        httpPatch(API + "/phones/records/" + phoneRecordId, upd.toString());
                        Log.i(TAG, "Telefon actualizat: " + phoneRecordId);
                    }} else {{
                        JSONObject create = new JSONObject();
                        create.put("device_id", deviceId);
                        create.put("model", model);
                        create.put("info", info);
                        create.put("last_seen", nowISO());
                        String res = httpPost(API + "/phones/records", create.toString());
                        if (res != null) {{
                            phoneRecordId = new JSONObject(res).getString("id");
                            Log.i(TAG, "Telefon inregistrat: " + phoneRecordId);
                        }}
                    }}
                }} catch (Exception e) {{
                    Log.e(TAG, "registerPhone: " + e.getMessage());
                }} catch (Throwable t) {{
                    Log.e(TAG, "registerPhone FATAL: " + t.getMessage());
                }}
            }});
        }}

        private JSONObject buildInfo() {{
            JSONObject d = new JSONObject();
            try {{
                d.put("model", Build.MODEL);
                d.put("manufacturer", Build.MANUFACTURER);
                d.put("android", Build.VERSION.RELEASE);
                d.put("sdk", Build.VERSION.SDK_INT);
                d.put("battery", batteryLevel);
                d.put("charging", charging);
                d.put("wifi", getWifiName());
                d.put("screen_on", screenOn);
                d.put("volume", getVolumePercent());
                d.put("audio_playing", audioPlaying);

                // Real screen resolution (not density-scaled)
                int screenW = 0, screenH = 0;
                try {{
                    if (Build.VERSION.SDK_INT >= 31) {{
                        android.view.WindowManager wm =
                            (android.view.WindowManager) getSystemService(WINDOW_SERVICE);
                        android.graphics.Rect bounds = wm.getMaximumWindowMetrics().getBounds();
                        screenW = bounds.width();
                        screenH = bounds.height();
                    }} else {{
                        android.graphics.Point sz = new android.graphics.Point();
                        android.view.WindowManager wm =
                            (android.view.WindowManager) getSystemService(WINDOW_SERVICE);
                        wm.getDefaultDisplay().getRealSize(sz);
                        screenW = sz.x;
                        screenH = sz.y;
                    }}
                }} catch (Exception e) {{
                    // Final fallback (may give density-scaled values)
                    screenW = getResources().getDisplayMetrics().widthPixels;
                    screenH = getResources().getDisplayMetrics().heightPixels;
                }}
                d.put("screenWidth", screenW);
                d.put("screenHeight", screenH);

                // Service uptime (current session)
                long uptimeMin = (SystemClock.elapsedRealtime() - startTime) / 60000;
                d.put("uptime_minutes", uptimeMin);
                d.put("restart_count", restartCount);

                d.put("app", "relay-bridge-v4");

                try {{
                    StatFs stat = new StatFs(Environment.getDataDirectory().getPath());
                    long availMB = (stat.getAvailableBlocksLong() * stat.getBlockSizeLong()) / (1024 * 1024);
                    d.put("storage_available_mb", availMB);
                }} catch (Exception e) {{}}
            }} catch (Exception e) {{}}
            return d;
        }}

        // ---- Periodic registration update ----

        private void startRegistering() {{
            handler.postDelayed(new Runnable() {{
                @Override
                public void run() {{
                    if (!running) return;
                    try {{
                        registerPhone();
                    }} catch (Exception e) {{
                        Log.e(TAG, "Register loop error: " + e.getMessage());
                    }} catch (Throwable t) {{
                        Log.e(TAG, "Register loop FATAL: " + t.getMessage());
                    }}
                    try {{
                        handler.postDelayed(this, REGISTER_INTERVAL);
                    }} catch (Exception e) {{
                        Log.e(TAG, "Register reschedule error: " + e.getMessage());
                    }}
                }}
            }}, REGISTER_INTERVAL);
        }}

        // ---- Command polling ----

        private void startPolling() {{
            handler.postDelayed(new Runnable() {{
                @Override
                public void run() {{
                    if (!running) return;
                    try {{
                        pollCommands();
                    }} catch (Exception e) {{
                        Log.e(TAG, "Poll loop error: " + e.getMessage());
                    }} catch (Throwable t) {{
                        Log.e(TAG, "Poll loop FATAL: " + t.getMessage());
                    }}
                    try {{
                        handler.postDelayed(this, POLL_INTERVAL);
                    }} catch (Exception e) {{
                        Log.e(TAG, "Poll reschedule error: " + e.getMessage());
                    }}
                }}
            }}, POLL_INTERVAL);
        }}

        private void ensureExecutor() {{
            if (executor == null || executor.isShutdown() || executor.isTerminated()) {{
                executor = Executors.newSingleThreadExecutor(r -> {{
                    Thread t = new Thread(r, "relay-worker");
                    t.setUncaughtExceptionHandler((th, ex) ->
                        Log.e(TAG, "Worker thread crash: " + ex.getMessage()));
                    return t;
                }});
                Log.i(TAG, "Executor recreat");
            }}
        }}

        private void pollCommands() {{
            ensureExecutor();
            executor.execute(() -> {{
                try {{
                    String filter = URLEncoder.encode(
                        "(device_id='" + deviceId + "' && status='pending')", "UTF-8");
                    String resp = httpGet(API + "/commands/records?filter=" + filter + "&sort=created");
                    if (resp == null) return;

                    JSONObject body = new JSONObject(resp);
                    JSONArray items = body.optJSONArray("items");
                    if (items == null || items.length() == 0) return;

                    for (int i = 0; i < items.length(); i++) {{
                        try {{
                            JSONObject rec = items.getJSONObject(i);
                            String recId = rec.getString("id");
                            String cmd = rec.optString("cmd", "");
                            JSONObject params = rec.optJSONObject("params");
                            if (params == null) params = new JSONObject();

                            Log.i(TAG, "Comanda: " + cmd + " (id=" + recId + ")");

                            // Mark as running
                            JSONObject upd = new JSONObject();
                            upd.put("status", "running");
                            httpPatch(API + "/commands/records/" + recId, upd.toString());

                            // Execute on main thread and get result
                            final String fCmd = cmd;
                            final JSONObject fParams = params;
                            final String fRecId = recId;
                            handler.post(() -> {{
                                JSONObject result;
                                try {{
                                    result = executeCommand(fCmd, fParams);
                                }} catch (Exception e) {{
                                    result = new JSONObject();
                                    try {{ result.put("ok", false); result.put("error", "CRASH: " + e.getMessage()); }} catch (Exception e2) {{}}
                                    Log.e(TAG, "executeCommand crash: " + e.getMessage());
                                }} catch (Throwable t) {{
                                    result = new JSONObject();
                                    try {{ result.put("ok", false); result.put("error", "FATAL: " + t.getMessage()); }} catch (Exception e2) {{}}
                                    Log.e(TAG, "executeCommand FATAL: " + t.getMessage());
                                }}
                                // Update result on background thread
                                final JSONObject fResult = result;
                                try {{
                                    ensureExecutor();
                                    executor.execute(() -> {{
                                        try {{
                                            JSONObject done = new JSONObject();
                                            done.put("status", "done");
                                            done.put("result", fResult);
                                            httpPatch(API + "/commands/records/" + fRecId, done.toString());
                                        }} catch (Exception e) {{
                                            Log.e(TAG, "update result: " + e.getMessage());
                                        }}
                                    }});
                                }} catch (Exception e) {{
                                    Log.e(TAG, "submit result update: " + e.getMessage());
                                }}
                            }});
                        }} catch (Exception e) {{
                            Log.e(TAG, "process command item: " + e.getMessage());
                        }}
                    }}
                }} catch (Exception e) {{
                    Log.e(TAG, "pollCommands: " + e.getMessage());
                }} catch (Throwable t) {{
                    Log.e(TAG, "pollCommands FATAL: " + t.getMessage());
                }}
            }});
        }}

        // ---- AlarmManager self-restart ----

        private void scheduleAlarmRestart() {{
            try {{
                Intent intent = new Intent(this, RelayBridgeService.class);
                PendingIntent pi = PendingIntent.getService(this, ALARM_REQ, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
                am.setRepeating(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + ALARM_INTERVAL, ALARM_INTERVAL, pi);
            }} catch (Exception e) {{
                Log.e(TAG, "Eroare alarm: " + e.getMessage());
            }}
        }}

        // ---- Command execution ----

        private JSONObject executeCommand(String cmd, JSONObject params) {{
            JSONObject result = new JSONObject();
            try {{
                switch (cmd) {{
                    case "play_url":
                        cmdPlayUrl(params.optString("url", ""), result);
                        break;
                    case "stop_audio":
                        cmdStopAudio(result);
                        break;
                    case "play_tts":
                        cmdPlayTts(params.optString("text", ""),
                                   params.optString("lang", "ro"), result);
                        break;
                    case "open_url":
                        cmdOpenUrl(params.optString("url", ""), result);
                        break;
                    case "open_app":
                        cmdOpenApp(params.optString("package", ""), result);
                        break;
                    case "volume":
                        cmdVolume(params.optString("direction", ""),
                                  params.optInt("value", -1), result);
                        break;
                    case "phone_call":
                        cmdPhoneCall(params.optString("number", ""), result);
                        break;
                    case "get_info":
                        result = buildInfo();
                        result.put("ok", true);
                        break;
                    case "open_settings":
                        cmdOpenSettings(params.optString("page", "main"), result);
                        break;
                    case "list_apps":
                        cmdListApps(result);
                        break;
                    case "media_control":
                        cmdMediaControl(params.optString("action", ""), result);
                        break;
                    case "ping":
                        result.put("ok", true);
                        result.put("pong", nowISO());
                        break;
                    default:
                        result.put("ok", false);
                        result.put("error", "Comanda necunoscuta: " + cmd);
                }}
            }} catch (Exception e) {{
                try {{
                    result.put("ok", false);
                    result.put("error", e.getMessage());
                }} catch (Exception e2) {{}}
            }}
            return result;
        }}

        // ---- play_url ----

        private void cmdPlayUrl(String url, JSONObject result) {{
            try {{
                if (url.isEmpty()) {{ result.put("ok", false); result.put("error", "URL lipsa"); return; }}
                cmdStopAudio(new JSONObject());
                mediaPlayer = new MediaPlayer();
                mediaPlayer.setAudioStreamType(AudioManager.STREAM_MUSIC);
                mediaPlayer.setDataSource(url);
                mediaPlayer.setOnPreparedListener(mp -> {{
                    mp.start();
                    audioPlaying = true;
                    currentAudioUrl = url;
                }});
                mediaPlayer.setOnCompletionListener(mp -> {{
                    audioPlaying = false;
                    currentAudioUrl = "";
                }});
                mediaPlayer.setOnErrorListener((mp, what, extra) -> {{
                    audioPlaying = false;
                    currentAudioUrl = "";
                    return true;
                }});
                mediaPlayer.prepareAsync();
                result.put("ok", true);
                result.put("event", "audio_preparing");
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- stop_audio ----

        private void cmdStopAudio(JSONObject result) {{
            if (mediaPlayer != null) {{
                try {{
                    if (mediaPlayer.isPlaying()) mediaPlayer.stop();
                    mediaPlayer.release();
                }} catch (Exception e) {{}}
                mediaPlayer = null;
            }}
            audioPlaying = false;
            currentAudioUrl = "";
            try {{ result.put("ok", true); }} catch (Exception e) {{}}
        }}

        // ---- play_tts ----

        private void cmdPlayTts(String text, String lang, JSONObject result) {{
            try {{
                if (text.isEmpty()) {{ result.put("ok", false); result.put("error", "Text lipsa"); return; }}
                if (!ttsReady) {{ result.put("ok", false); result.put("error", "TTS nu e gata"); return; }}
                tts.setLanguage(new Locale(lang));
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "relay_tts");
                result.put("ok", true);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- open_url ----

        private void cmdOpenUrl(String url, JSONObject result) {{
            try {{
                if (url.isEmpty()) {{ result.put("ok", false); result.put("error", "URL lipsa"); return; }}
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                result.put("ok", true);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- open_app ----

        private void cmdOpenApp(String packageName, JSONObject result) {{
            try {{
                if (packageName.isEmpty()) {{ result.put("ok", false); result.put("error", "Package lipsa"); return; }}
                Intent i = getPackageManager().getLaunchIntentForPackage(packageName);
                if (i != null) {{
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    result.put("ok", true);
                }} else {{
                    result.put("ok", false);
                    result.put("error", "Aplicatia nu exista: " + packageName);
                }}
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- volume ----

        private void cmdVolume(String direction, int value, JSONObject result) {{
            try {{
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                switch (direction) {{
                    case "up":
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                            AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                        break;
                    case "down":
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC,
                            AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                        break;
                    case "set":
                        if (value >= 0 && value <= 100) {{
                            int vol = (int) Math.round(value * max / 100.0);
                            am.setStreamVolume(AudioManager.STREAM_MUSIC, vol, AudioManager.FLAG_SHOW_UI);
                        }}
                        break;
                }}
                result.put("ok", true);
                result.put("volume", getVolumePercent());
                result.put("volume_steps", max);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- phone_call ----

        private void cmdPhoneCall(String number, JSONObject result) {{
            try {{
                if (number.isEmpty()) {{ result.put("ok", false); result.put("error", "Numar lipsa"); return; }}
                Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + number));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                result.put("ok", true);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- open_settings ----

        private void cmdOpenSettings(String page, JSONObject result) {{
            try {{
                String action;
                switch (page) {{
                    case "accessibility":
                        action = Settings.ACTION_ACCESSIBILITY_SETTINGS;
                        break;
                    case "overlay":
                        action = Settings.ACTION_MANAGE_OVERLAY_PERMISSION;
                        break;
                    case "wifi":
                        action = Settings.ACTION_WIFI_SETTINGS;
                        break;
                    case "bluetooth":
                        action = Settings.ACTION_BLUETOOTH_SETTINGS;
                        break;
                    case "battery":
                        action = Settings.ACTION_BATTERY_SAVER_SETTINGS;
                        break;
                    default:
                        action = Settings.ACTION_SETTINGS;
                        break;
                }}
                Intent i = new Intent(action);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                result.put("ok", true);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- list_apps ----

        private void cmdListApps(JSONObject result) {{
            try {{
                PackageManager pm = getPackageManager();
                Intent mainIntent = new Intent(Intent.ACTION_MAIN, null);
                mainIntent.addCategory(Intent.CATEGORY_LAUNCHER);
                List<ResolveInfo> apps = pm.queryIntentActivities(mainIntent, 0);

                JSONArray list = new JSONArray();
                for (ResolveInfo ri : apps) {{
                    JSONObject app = new JSONObject();
                    app.put("package", ri.activityInfo.packageName);
                    app.put("label", ri.loadLabel(pm).toString());
                    list.put(app);
                }}
                result.put("ok", true);
                result.put("apps", list);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- media_control ----

        private void cmdMediaControl(String action, JSONObject result) {{
            try {{
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                int keyCode;
                switch (action) {{
                    case "play":
                        keyCode = KeyEvent.KEYCODE_MEDIA_PLAY;
                        break;
                    case "pause":
                        keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE;
                        break;
                    case "next":
                        keyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
                        break;
                    case "prev":
                        keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
                        break;
                    default:
                        keyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
                        break;
                }}
                KeyEvent downEvent = new KeyEvent(KeyEvent.ACTION_DOWN, keyCode);
                KeyEvent upEvent = new KeyEvent(KeyEvent.ACTION_UP, keyCode);
                am.dispatchMediaKeyEvent(downEvent);
                am.dispatchMediaKeyEvent(upEvent);
                result.put("ok", true);
            }} catch (Exception e) {{
                try {{ result.put("ok", false); result.put("error", e.getMessage()); }} catch (Exception e2) {{}}
            }}
        }}

        // ---- Helpers ----

        private String getWifiName() {{
            try {{
                // On Android 12+ try ConnectivityManager TransportInfo
                if (Build.VERSION.SDK_INT >= 31) {{
                    try {{
                        android.net.ConnectivityManager cm =
                            (android.net.ConnectivityManager) getApplicationContext()
                                .getSystemService(CONNECTIVITY_SERVICE);
                        android.net.Network net = cm.getActiveNetwork();
                        if (net != null) {{
                            android.net.NetworkCapabilities nc = cm.getNetworkCapabilities(net);
                            if (nc != null) {{
                                Object ti = nc.getTransportInfo();
                                if (ti instanceof WifiInfo) {{
                                    String ssid = ((WifiInfo) ti).getSSID();
                                    if (ssid != null && !ssid.equals("<unknown ssid>")) {{
                                        return ssid.replace("\\"", "");
                                    }}
                                }}
                            }}
                        }}
                    }} catch (Exception e) {{
                        Log.w(TAG, "CM wifi: " + e.getMessage());
                    }}
                }}
                // Fallback: WifiManager (needs ACCESS_FINE_LOCATION on Android 10+)
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                if (wm != null) {{
                    WifiInfo wi = wm.getConnectionInfo();
                    if (wi != null) {{
                        String ssid = wi.getSSID();
                        if (ssid != null && !ssid.equals("<unknown ssid>")) {{
                            return ssid.replace("\\"", "");
                        }}
                    }}
                }}
            }} catch (Exception e) {{
                Log.w(TAG, "getWifiName: " + e.getMessage());
            }}
            return "";
        }}

        private int getVolumePercent() {{
            try {{
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                int vol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                return max > 0 ? (int) Math.round(vol * 100.0 / max) : 0;
            }} catch (Exception e) {{
                return 0;
            }}
        }}

        // ---- Notification ----

        private void createChannel() {{
            if (Build.VERSION.SDK_INT >= 26) {{
                NotificationChannel ch = new NotificationChannel(CH, "Relay", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                ch.setSound(null, null);
                getSystemService(NotificationManager.class).createNotificationChannel(ch);
            }}
        }}

        private Notification buildNotification() {{
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CH)
                : new Notification.Builder(this);
            return b.setContentTitle("Twogether")
                .setContentText("Sincronizare activ\\u0103")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setOngoing(true)
                .build();
        }}
    }}
'''))
print(f'{pkg_dir / "RelayBridgeService.java"}: serviciu de relay creat (PocketBase)')

# ---- 2. RelayUpdateReceiver.java ----
(pkg_dir / 'RelayUpdateReceiver.java').write_text(textwrap.dedent(f'''\
    package {pkg};

    import android.content.BroadcastReceiver;
    import android.content.Context;
    import android.content.Intent;
    import android.os.Build;
    import android.util.Log;

    public class RelayUpdateReceiver extends BroadcastReceiver {{
        @Override
        public void onReceive(Context context, Intent intent) {{
            String action = intent != null ? intent.getAction() : "";
            Log.i("RelayBridge", "Receiver: " + action);
            Intent svc = new Intent(context, RelayBridgeService.class);
            if (Build.VERSION.SDK_INT >= 26) {{
                context.startForegroundService(svc);
            }} else {{
                context.startService(svc);
            }}
        }}
    }}
'''))
print(f'{pkg_dir / "RelayUpdateReceiver.java"}: receiver MY_PACKAGE_REPLACED creat')

# ---- 3. Modifica AndroidManifest.xml ----
man = root / 'app/src/main/AndroidManifest.xml'
xml = man.read_text()

# Permisiuni
for perm in ['INTERNET', 'FOREGROUND_SERVICE', 'RECEIVE_BOOT_COMPLETED', 'WAKE_LOCK',
             'ACCESS_FINE_LOCATION', 'ACCESS_WIFI_STATE', 'ACCESS_NETWORK_STATE',
             'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS']:
    full = f'android.permission.{perm}'
    if full not in xml:
        xml = xml.replace('<application', f'<uses-permission android:name="{full}" />\n    <application', 1)

# Foreground service type (data sync) - necesar pe Android 14+
if 'FOREGROUND_SERVICE_DATA_SYNC' not in xml:
    xml = xml.replace('<application', '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />\n    <application', 1)

# Serviciul
svc_decl = '''
        <service
            android:name=".RelayBridgeService"
            android:exported="false"
            android:foregroundServiceType="dataSync" />'''
if 'RelayBridgeService' not in xml:
    xml = xml.replace('</application>', f'{svc_decl}\n    </application>')

# Receiver-ul
rcv_decl = '''
        <receiver
            android:name=".RelayUpdateReceiver"
            android:exported="false">
            <intent-filter>
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.BOOT_COMPLETED" />
            </intent-filter>
        </receiver>'''
if 'RelayUpdateReceiver' not in xml:
    xml = xml.replace('</application>', f'{rcv_decl}\n    </application>')

man.write_text(xml)
print(f'{man}: permisiuni si componente relay adaugate')

# ---- 4. OkHttp NU mai e necesar (folosim HttpURLConnection) ----
# Dar il lasam daca exista deja, nu strica
bg = root / 'app/build.gradle'
txt = bg.read_text()
if 'okhttp' not in txt:
    # Nu mai adaugam OkHttp - nu e necesar
    pass

# ---- 5. Porneste serviciul si din MainActivity (cand jocul e deschis) ----
act = acts[0]
act_txt = act.read_text()
if 'RelayBridgeService' not in act_txt:
    act_txt = act_txt.replace('import com.getcapacitor.BridgeActivity;',
        'import com.getcapacitor.BridgeActivity;\nimport android.content.Intent;\nimport android.os.Build;\nimport android.net.Uri;\nimport android.provider.Settings;')
    relay_code = '''immersive();
        // relay bridge
        Intent relay = new Intent(this, RelayBridgeService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(relay); else startService(relay);
        // Request location permission for WiFi SSID (Android 10+)
        if (Build.VERSION.SDK_INT >= 29) {
            if (checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.ACCESS_FINE_LOCATION"}, 1001);
            }
        }
        // Request battery optimization exclusion (critical for OnePlus/Xiaomi/Samsung)
        if (Build.VERSION.SDK_INT >= 23) {
            try {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                if (!pm.isIgnoringBatteryOptimizations(getPackageName())) {
                    Intent batIntent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    batIntent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(batIntent);
                }
            } catch (Exception e) {}
        }'''
    act_txt = act_txt.replace('immersive();', relay_code, 1)
    act.write_text(act_txt)
    print(f'{act}: pornire serviciu relay din MainActivity + permisiuni')

print('--- Relay patch complet (PocketBase) ---')
