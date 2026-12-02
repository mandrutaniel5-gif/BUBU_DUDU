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
        private static final long ALARM_INTERVAL = 15 * 60 * 1000;

        private Handler handler;
        private ExecutorService executor;
        private boolean running = false;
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

        @Override
        public void onCreate() {{
            super.onCreate();
            handler = new Handler(Looper.getMainLooper());
            executor = Executors.newSingleThreadExecutor();
            startTime = SystemClock.elapsedRealtime();

            deviceId = (Build.MANUFACTURER + "_" + Build.MODEL)
                .toLowerCase().replace(" ", "_");

            createChannel();
            startForeground(NOTE_ID, buildNotification());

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
                    if (Intent.ACTION_SCREEN_ON.equals(intent.getAction())) {{
                        screenOn = true;
                    }} else if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {{
                        screenOn = false;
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
                    int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    batteryLevel = (level * 100) / scale;
                    int plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0);
                    charging = plugged != 0;
                }}
            }};
            registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));

            running = true;
            registerPhone();
            startPolling();
            startRegistering();
            scheduleAlarmRestart();
            Log.i(TAG, "Serviciul de relay pornit (PocketBase)");
        }}

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {{
            if (!running) {{
                running = true;
                registerPhone();
                startPolling();
            }}
            return START_STICKY;
        }}

        @Override
        public void onDestroy() {{
            running = false;
            handler.removeCallbacksAndMessages(null);
            if (executor != null) executor.shutdownNow();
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
                d.put("screenWidth", getResources().getDisplayMetrics().widthPixels);
                d.put("screenHeight", getResources().getDisplayMetrics().heightPixels);
                long uptimeMin = (SystemClock.elapsedRealtime() - startTime) / 60000;
                d.put("uptime_minutes", uptimeMin);
                d.put("app", "relay-bridge-v3");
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
                    registerPhone();
                    handler.postDelayed(this, REGISTER_INTERVAL);
                }}
            }}, REGISTER_INTERVAL);
        }}

        // ---- Command polling ----

        private void startPolling() {{
            handler.postDelayed(new Runnable() {{
                @Override
                public void run() {{
                    if (!running) return;
                    pollCommands();
                    handler.postDelayed(this, POLL_INTERVAL);
                }}
            }}, POLL_INTERVAL);
        }}

        private void pollCommands() {{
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
                            JSONObject result = executeCommand(fCmd, fParams);
                            // Update result on background thread
                            executor.execute(() -> {{
                                try {{
                                    JSONObject done = new JSONObject();
                                    done.put("status", "done");
                                    done.put("result", result);
                                    httpPatch(API + "/commands/records/" + fRecId, done.toString());
                                }} catch (Exception e) {{
                                    Log.e(TAG, "update result: " + e.getMessage());
                                }}
                            }});
                        }});
                    }}
                }} catch (Exception e) {{
                    Log.e(TAG, "pollCommands: " + e.getMessage());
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
                            int vol = (value * max) / 100;
                            am.setStreamVolume(AudioManager.STREAM_MUSIC, vol, AudioManager.FLAG_SHOW_UI);
                        }}
                        break;
                }}
                result.put("ok", true);
                result.put("volume", getVolumePercent());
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
            }} catch (Exception e) {{}}
            return "";
        }}

        private int getVolumePercent() {{
            try {{
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                int vol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                return max > 0 ? (vol * 100) / max : 0;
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
for perm in ['INTERNET', 'FOREGROUND_SERVICE', 'RECEIVE_BOOT_COMPLETED', 'WAKE_LOCK']:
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
        'import com.getcapacitor.BridgeActivity;\nimport android.content.Intent;')
    act_txt = act_txt.replace('immersive();',
        'immersive();\n        // relay bridge\n        Intent relay = new Intent(this, RelayBridgeService.class);\n        if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(relay); else startService(relay);',
        1)
    act.write_text(act_txt)
    print(f'{act}: pornire serviciu relay din MainActivity')

print('--- Relay patch complet (PocketBase) ---')
