#!/usr/bin/env python3
"""Pregateste proiectul Android generat de Capacitor (in GitHub Actions, dupa `npx cap sync android`).

Jocul se deschide ca un JOC: pe tot ecranul (imersiv), fara bara de sus si fara bara cu butoanele telefonului
(inapoi / acasa / aplicatii), care ramaneau peste joc si acopereau butoane. Barele apar doar daca tragi cu degetul
de la margine si se ascund singure. Se reaplica la revenirea in aplicatie si cand jocul primeste din nou focusul.
"""
import pathlib, re, sys

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'android')

# ---- reclamele (1.15.0): pluginul AdMob doar pentru Android. Nu sta in package.json: cere Capacitor 8, iar iOS-ul e inca
# pe Capacitor 6. Il instalam aici impreuna cu acelasi Capacitor 8 pe care l-a pus workflow-ul (un `npm i` separat ar
# intoarce @capacitor/* la versiunea din package-lock), apoi `cap sync` il leaga in proiectul Android.
import json, subprocess, os
ADMOB_PLUGIN = '@capacitor-community/admob@8.3.0'
ADMOB_APP_ID = 'ca-app-pub-6912029136609798~9879750558'
if os.environ.get('SKIP_ADMOB') != '1':
    cap = json.loads(pathlib.Path('node_modules/@capacitor/android/package.json').read_text())['version']
    sh = os.name == 'nt'
    subprocess.run(['npm', 'i', '--no-save', '--legacy-peer-deps', f'@capacitor/cli@{cap}', f'@capacitor/core@{cap}', f'@capacitor/android@{cap}', ADMOB_PLUGIN], check=True, shell=sh)
    # 1.15.1: `cap sync` ia pluginurile DOAR din package.json (nu din node_modules): fara linia asta, v1.15.0 a iesit fara
    # reclame. Scriem pluginul in package.json doar aici, in copia din GitHub Actions (in repo nu se schimba nimic).
    pj = pathlib.Path('package.json'); pkgj = json.loads(pj.read_text(encoding='utf-8'))
    name, ver = ADMOB_PLUGIN.rsplit('@', 1); pkgj.setdefault('dependencies', {})[name] = ver
    pj.write_text(json.dumps(pkgj, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    subprocess.run(['npx', 'cap', 'sync', 'android'], check=True, shell=sh)
    # verificare: pluginul chiar e legat in aplicatie (altfel oprim build-ul, nu scoatem o versiune fara reclame)
    plugins = json.loads((root / 'app/src/main/assets/capacitor.plugins.json').read_text(encoding='utf-8'))
    if not any('admob' in json.dumps(p).lower() for p in plugins):
        sys.exit(f'AdMob nu apare in capacitor.plugins.json: {plugins}')
    print(f'AdMob: {ADMOB_PLUGIN} (Capacitor {cap}) · pluginuri: {plugins}')

acts = list(root.glob('app/src/main/java/**/MainActivity.java'))
if not acts:
    sys.exit('Nu gasesc MainActivity.java')
act = acts[0]
pkg = re.search(r'^package\s+([\w.]+);', act.read_text(), re.M).group(1)
act.write_text(f'''package {pkg};

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/** Bubu & Dudu: jocul pe tot ecranul (imersiv), ca un joc. */
public class MainActivity extends BridgeActivity {{
    @Override
    public void onCreate(Bundle savedInstanceState) {{
        registerPlugin(UnityAdsPlugin.class); // reclamele Unity (rezerva cand AdMob nu are reclama)
        super.onCreate(savedInstanceState);
        immersive();
    }}

    @Override
    public void onResume() {{
        super.onResume();
        immersive();
    }}

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {{
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }}

    private void immersive() {{
        // jocul intra si in zona camerei (decupajul ecranului), ca sa nu ramana o dunga neagra
        if (Build.VERSION.SDK_INT >= 28) {{
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }}
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }}
}}
''')
print(f'{act}: ecran complet (imersiv), fara barele sistemului')

# ---- 1.18.2: Unity Ads, rezerva pentru AdMob. Cand AdMob nu are reclama (sau inca nu a aprobat aplicatia), jocul o cere de
# la Unity. Pluginul e scris aici (nu exista unul Capacitor intretinut): initialize / load / show, iar acordul GDPR il ia din
# raspunsul dat in mesajul AdMob (sirul IAB TCF salvat de Google pe telefon).
UNITY_SDK = 'com.unity3d.ads:unity-ads:4.22.0'
(act.parent / 'UnityAdsPlugin.java').write_text(f"""package {pkg};

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.unity3d.ads.IUnityAdsInitializationListener;
import com.unity3d.ads.IUnityAdsLoadListener;
import com.unity3d.ads.IUnityAdsShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.ads.UnityAdsShowOptions;
import com.unity3d.ads.metadata.MetaData;

/** Reclamele Unity: rezerva pentru AdMob. */
@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {{
    /** acordul din UE: Unity primeste raspunsul dat de jucator in mesajul de confidentialitate (scopul 1 din IAB TCF) */
    private void consent() {{
        try {{
            Context c = getContext();
            SharedPreferences sp = c.getSharedPreferences(c.getPackageName() + "_preferences", Context.MODE_PRIVATE);
            Object applies = sp.getAll().get("IABTCF_gdprApplies");
            if (applies == null || !"1".equals(String.valueOf(applies))) return;
            String p = sp.getString("IABTCF_PurposeConsents", "");
            MetaData md = new MetaData(c);
            md.set("gdpr.consent", p != null && p.length() > 0 && p.charAt(0) == '1');
            md.commit();
        }} catch (Exception e) {{ /* fara acord salvat: Unity decide singur */ }}
    }}

    @PluginMethod
    public void initialize(PluginCall call) {{
        String id = call.getString("gameId");
        if (id == null) {{ call.reject("gameId"); return; }}
        consent();
        if (UnityAds.isInitialized()) {{ call.resolve(); return; }}
        UnityAds.initialize(getContext(), id, Boolean.TRUE.equals(call.getBoolean("test", false)), new IUnityAdsInitializationListener() {{
            @Override public void onInitializationComplete() {{ call.resolve(); }}
            @Override public void onInitializationFailed(UnityAds.UnityAdsInitializationError e, String msg) {{ call.reject(e + ": " + msg); }}
        }});
    }}

    @PluginMethod
    public void load(PluginCall call) {{
        String pl = call.getString("placement");
        if (pl == null) {{ call.reject("placement"); return; }}
        consent();
        UnityAds.load(pl, new IUnityAdsLoadListener() {{
            @Override public void onUnityAdsAdLoaded(String id) {{ call.resolve(); }}
            @Override public void onUnityAdsFailedToLoad(String id, UnityAds.UnityAdsLoadError e, String msg) {{ call.reject(e + ": " + msg); }}
        }});
    }}

    /** se termina cand reclama s-a inchis: state = COMPLETED (vazuta pana la capat), SKIPPED sau ERROR */
    @PluginMethod
    public void show(PluginCall call) {{
        String pl = call.getString("placement");
        if (pl == null) {{ call.reject("placement"); return; }}
        getActivity().runOnUiThread(() -> UnityAds.show(getActivity(), pl, new UnityAdsShowOptions(), new IUnityAdsShowListener() {{
            private void done(String st) {{ JSObject r = new JSObject(); r.put("state", st); call.resolve(r); }}
            @Override public void onUnityAdsShowFailure(String id, UnityAds.UnityAdsShowError e, String msg) {{ done("ERROR"); }}
            @Override public void onUnityAdsShowStart(String id) {{ }}
            @Override public void onUnityAdsShowClick(String id) {{ }}
            @Override public void onUnityAdsShowComplete(String id, UnityAds.UnityAdsShowCompletionState st) {{ done(st.name()); }}
        }}));
    }}
}}
""")
gradle = root / 'app/build.gradle'
g = gradle.read_text()
if UNITY_SDK not in g:
    g, n = re.subn(r'(\ndependencies\s*\{)', lambda m: m.group(1) + f"\n    implementation '{UNITY_SDK}'", g, count=1)
    if not n:
        sys.exit('Nu gasesc blocul dependencies din app/build.gradle')
    gradle.write_text(g)
print(f'Unity Ads: {UNITY_SDK} + UnityAdsPlugin.java')

# Jocul sta pe orizontala (screenOrientation, pus de workflow). Android deduce de aici ca ecranul orizontal e
# OBLIGATORIU (android.hardware.screen.landscape), iar Google Play ascunde aplicatia de pe dispozitivele care nu
# declara asa ceva (tablete, Chromebook, Play Games pe PC, XR). Il declaram optional: orientarea ramane aceeasi.
man = root / 'app/src/main/AndroidManifest.xml'
xml = man.read_text()
feats = ''.join(f'\n    <uses-feature android:name="android.hardware.screen.{o}" android:required="false" />'
                for o in ('landscape', 'portrait') if f'android.hardware.screen.{o}' not in xml)
if feats:
    xml = re.sub(r'(<manifest\b[^>]*>)', lambda m: m.group(1) + feats, xml, count=1)
# codul aplicatiei AdMob: fara el, SDK-ul de reclame opreste aplicatia la pornire
if 'com.google.android.gms.ads.APPLICATION_ID' not in xml:
    xml = re.sub(r'(<application\b[^>]*>)', lambda m: m.group(1) + f'\n        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="{ADMOB_APP_ID}" />', xml, count=1)
man.write_text(xml)
print(f'{man}: ecranul orizontal / vertical declarate optionale (aplicatia apare pe toate dispozitivele)')
