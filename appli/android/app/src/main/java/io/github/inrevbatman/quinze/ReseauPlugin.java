package io.github.inrevbatman.quinze;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.WindowManager;

import androidx.core.app.NotificationCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.json.JSONObject;

/**
 * Jeu à plusieurs par Bluetooth basse consommation (BLE), sans réseau.
 *
 * Hôte : serveur GATT + annonce du service ; chaque invité s'abonne aux notifications.
 * Invité : recherche du service, connexion, abonnement, écritures.
 * Un message (texte UTF-8) est découpé en paquets : 1er octet 1 = la suite arrive, 0 = dernier paquet.
 * Les mêmes UUID et le même découpage sont utilisés par la version iPhone.
 */
@CapacitorPlugin(
    name = "Reseau",
    permissions = {
        @Permission(alias = "bluetooth", strings = {
            Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE }),
        @Permission(alias = "localisation", strings = { Manifest.permission.ACCESS_FINE_LOCATION }),
        @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
@SuppressLint("MissingPermission")
public class ReseauPlugin extends Plugin {

    static final UUID SERVICE = UUID.fromString("6a1f0001-15a5-4c1e-9b1e-0d5a5e150015");
    static final UUID MESSAGES = UUID.fromString("6a1f0002-15a5-4c1e-9b1e-0d5a5e150015");
    static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    static final int MTU_DEMANDE = 185;
    static final int NOM_MAX_OCTETS = 12;

    private final Handler h = new Handler(Looper.getMainLooper());
    private BluetoothManager bm;
    private BluetoothAdapter adaptateur;

    // hôte
    private BluetoothGattServer serveur;
    private BluetoothGattCharacteristic carServeur;
    private BluetoothLeAdvertiser annonceur;
    private AdvertiseCallback annonceCb;
    private final Map<String, BluetoothDevice> abonnes = new HashMap<>();
    private final Map<String, Integer> mtus = new HashMap<>();
    private final Map<String, ArrayDeque<byte[]>> filesNotif = new HashMap<>();
    private final Set<String> notifEnCours = new HashSet<>();

    // invité
    private BluetoothLeScanner scanner;
    private ScanCallback scanCb;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic carHote;
    private int mtuHote = 23;
    private final ArrayDeque<byte[]> fileEcriture = new ArrayDeque<>();
    private boolean ecritureEnCours = false;

    // commun : morceaux reçus en attente de la fin du message
    private final Map<String, ByteArrayOutputStream> recus = new HashMap<>();

    @Override
    public void load() {
        bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        adaptateur = bm != null ? bm.getAdapter() : null;
    }

    /* ---------------- outils ---------------- */

    private void journal(String t) {
        JSObject o = new JSObject();
        o.put("texte", t);
        notifyListeners("journal", o);
    }

    private void evenement(String nom, String id, String cle, String valeur) {
        JSObject o = new JSObject();
        o.put("id", id);
        if (cle != null) o.put(cle, valeur);
        notifyListeners(nom, o);
    }

    private String aliasPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bluetooth" : "localisation";
    }

    /** Vérifie Bluetooth et autorisations ; demande l'autorisation si besoin puis rappelle la méthode. */
    private boolean pret(PluginCall call) {
        if (adaptateur == null) { call.reject("Ce téléphone n'a pas de Bluetooth."); return false; }
        String alias = aliasPermission();
        if (getPermissionState(alias) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias, call, "apresPermission");
            return false;
        }
        if (!adaptateur.isEnabled()) { call.reject("Le Bluetooth est éteint : allumez-le puis réessayez."); return false; }
        return true;
    }

    @PermissionCallback
    private void apresPermission(PluginCall call) {
        if (getPermissionState(aliasPermission()) != PermissionState.GRANTED) {
            call.reject(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? "Autorisation « Appareils à proximité » refusée."
                : "Autorisation de localisation refusée (Android l'exige pour le Bluetooth).");
            return;
        }
        switch (call.getMethodName()) {
            case "demarrerHote": demarrerHote(call); break;
            case "chercher": chercher(call); break;
            case "rejoindre": rejoindre(call); break;
            default: call.resolve();
        }
    }

    private static List<byte[]> decoupe(String texte, int mtu) {
        byte[] b = texte.getBytes(StandardCharsets.UTF_8);
        int taille = Math.max(1, Math.min(mtu, 512) - 3 - 1);
        List<byte[]> l = new ArrayList<>();
        int i = 0;
        do {
            int n = Math.min(taille, b.length - i);
            byte[] p = new byte[n + 1];
            p[0] = (byte) (i + n < b.length ? 1 : 0);
            System.arraycopy(b, i, p, 1, n);
            l.add(p);
            i += n;
        } while (i < b.length);
        return l;
    }

    private void assemble(String id, byte[] v) {
        if (v == null || v.length == 0) return;
        ByteArrayOutputStream f = recus.get(id);
        if (f == null) { f = new ByteArrayOutputStream(); recus.put(id, f); }
        f.write(v, 1, v.length - 1);
        if (v[0] == 0) {
            String texte = new String(f.toByteArray(), StandardCharsets.UTF_8);
            f.reset();
            evenement("message", id, "texte", texte);
            regardeMessage(texte);
        }
    }

    /* ---------------- notifications quand l'appli est en arrière-plan ---------------- */

    static final String CANAL = "partie";
    private boolean auPremierPlan = true;
    private final Set<String> dejaSignale = new LinkedHashSet<>();
    private long dernierEnvoi = 0;

    @Override
    protected void handleOnResume() {
        auPremierPlan = true;
        dejaSignale.remove("attente");
        h.removeCallbacks(rappel);
        courante = null;
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        if (nm != null) nm.cancelAll();
    }

    @Override
    protected void handleOnPause() { auPremierPlan = false; }

    /** Message complet reçu : l'invité lit l'alerte préparée par l'hôte ; l'hôte vérifie que sa page suit. */
    private void regardeMessage(String texte) {
        if (auPremierPlan) return;
        if (serveur != null) {
            // Hôte : un joueur a agi. Si la page ne répond pas (aucun envoi dans les 4 s), elle est endormie
            // et la partie est bloquée tant qu'on ne revient pas dans l'appli.
            long recu = System.currentTimeMillis();
            h.postDelayed(() -> {
                if (dernierEnvoi < recu) signale("attente", "La partie t'attend", "Un joueur a joué : ouvre 15 pour que la partie continue.");
            }, 4000);
            return;
        }
        try {
            JSONObject m = new JSONObject(texte);
            JSONObject a = m.optJSONObject("alerte");
            if ("etat".equals(m.optString("t")))
                alerteRecue(a != null ? a.optString("cle", null) : null, a != null ? a.optString("titre", "15") : "", a != null ? a.optString("texte", "") : "");
        } catch (Exception e) { /* message illisible : la page le rejettera */ }
    }

    // Notification en cours : épinglée (pas effaçable d'un glissement) et rappelée 30 s puis toutes les minutes,
    // 3 fois au plus, tant que la situation ne change pas ; retirée dès que la vue suivante n'a plus cette alerte.
    private String courante = null;
    private String[] contenu = null;
    private int rappels = 0;
    private final Runnable rappel = new Runnable() {
        @Override public void run() {
            if (courante == null || auPremierPlan) return;
            affiche(contenu[0], contenu[1], true);      // même numéro : la bannière réapparaît en haut de l'écran
            if (++rappels < 3) h.postDelayed(this, 60000);
        }
    };

    /** Alerte de la dernière vue (null : rien à signaler) : retire l'ancienne si la situation a changé. */
    private void alerteRecue(String cle, String titre, String texte) {
        if (cle != null && cle.equals(courante)) return;   // déjà affichée et suivie
        // une autre notification était affichée (ex. « La partie t'attend ») : on la remplace, même par une
        // alerte déjà montrée plus tôt, pour ne pas laisser l'écran vide
        if (courante != null && cle != null) dejaSignale.remove(cle);
        retire();
        if (cle != null) signale(cle, titre, texte);
    }

    private void retire() {
        h.removeCallbacks(rappel);
        if (courante == null) return;
        courante = null;
        NotificationManager nm = getContext().getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(1);
    }

    private void signale(String cle, String titre, String texte) {
        if (auPremierPlan || cle == null) return;
        Context c = getContext();
        // pas encore autorisée : la clé n'est pas consommée (l'alerte pourra partir au message suivant)
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !dejaSignale.add(cle)) return;
        if (dejaSignale.size() > 100) { Iterator<String> it = dejaSignale.iterator(); it.next(); it.remove(); }
        boolean suivie = !cle.startsWith("fin:");      // la fin de partie n'attend rien : ni épinglée ni rappelée
        courante = suivie ? cle : null;
        contenu = new String[] { titre, texte };
        rappels = 0;
        h.removeCallbacks(rappel);
        affiche(titre, texte, suivie);
        if (suivie) h.postDelayed(rappel, 30000);
    }

    private void affiche(String titre, String texte, boolean epinglee) {
        Context c = getContext();
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(CANAL, "Partie à plusieurs", NotificationManager.IMPORTANCE_HIGH));
        Intent ouvrir = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 0, ouvrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(1, new NotificationCompat.Builder(c, CANAL)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle(titre)
            .setContentText(texte)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(texte))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setContentIntent(pi)
            .setOngoing(epinglee)
            .setAutoCancel(true)
            .build());
    }

    /* ---------------- méthodes appelées par la page ---------------- */

    @PluginMethod
    public void etat(PluginCall call) {
        JSObject o = new JSObject();
        o.put("plateforme", "android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") " + Build.MANUFACTURER + " " + Build.MODEL);
        o.put("bluetooth", adaptateur == null ? "absent" : adaptateur.isEnabled() ? "allumé" : "éteint");
        o.put("annonceBLE", adaptateur != null && adaptateur.isMultipleAdvertisementSupported());
        o.put("autorisation", getPermissionState(aliasPermission()).toString());
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            boolean loc = lm != null && (lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
            o.put("localisation", loc ? "allumée" : "éteinte");
        }
        call.resolve(o);
    }

    @PluginMethod
    public void demarrerHote(PluginCall call) {
        if (!pret(call)) return;
        arreterTout();
        String nom = call.getString("nom", "Hôte");
        annonceur = adaptateur.getBluetoothLeAdvertiser();
        if (annonceur == null || !adaptateur.isMultipleAdvertisementSupported()) {
            call.reject("Ce téléphone ne sait pas annoncer une partie en Bluetooth : il peut seulement rejoindre.");
            return;
        }
        serveur = bm.openGattServer(getContext(), serveurCb);
        if (serveur == null) { call.reject("Impossible d'ouvrir le serveur Bluetooth."); return; }
        BluetoothGattService s = new BluetoothGattService(SERVICE, BluetoothGattService.SERVICE_TYPE_PRIMARY);
        carServeur = new BluetoothGattCharacteristic(MESSAGES,
            BluetoothGattCharacteristic.PROPERTY_WRITE | BluetoothGattCharacteristic.PROPERTY_NOTIFY,
            BluetoothGattCharacteristic.PERMISSION_WRITE);
        carServeur.addDescriptor(new BluetoothGattDescriptor(CCCD,
            BluetoothGattDescriptor.PERMISSION_READ | BluetoothGattDescriptor.PERMISSION_WRITE));
        s.addCharacteristic(carServeur);
        serveur.addService(s);

        byte[] nb = tronque(nom.getBytes(StandardCharsets.UTF_8), NOM_MAX_OCTETS);
        AdvertiseSettings reglages = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(true).setTimeout(0).build();
        AdvertiseData donnees = new AdvertiseData.Builder()
            .addServiceUuid(new ParcelUuid(SERVICE)).setIncludeDeviceName(false).build();
        AdvertiseData reponse = new AdvertiseData.Builder()
            .addServiceData(new ParcelUuid(SERVICE), nb).setIncludeDeviceName(false).build();
        annonceCb = new AdvertiseCallback() {
            @Override public void onStartSuccess(AdvertiseSettings r) {
                journal("annonce de la partie en cours");
                call.resolve();
            }
            @Override public void onStartFailure(int code) {
                journal("échec de l'annonce, code " + code);
                call.reject("Impossible d'annoncer la partie (code " + code + ").");
            }
        };
        annonceur.startAdvertising(reglages, donnees, reponse, annonceCb);
    }

    /** Coupe un tableau d'octets UTF-8 sans casser un caractère. */
    private static byte[] tronque(byte[] b, int max) {
        if (b.length <= max) return b;
        int n = max;
        while (n > 0 && (b[n] & 0xC0) == 0x80) n--;
        return Arrays.copyOf(b, n);
    }

    @PluginMethod
    public void chercher(PluginCall call) {
        if (!pret(call)) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm != null && !lm.isProviderEnabled(LocationManager.GPS_PROVIDER) && !lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                call.reject("Sur cette version d'Android, la localisation doit être allumée pour chercher en Bluetooth.");
                return;
            }
        }
        arreterRecherche(null);
        scanner = adaptateur.getBluetoothLeScanner();
        if (scanner == null) { call.reject("Recherche Bluetooth indisponible."); return; }
        List<ScanFilter> filtres = new ArrayList<>();
        filtres.add(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE)).build());
        ScanSettings reglages = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        scanCb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) {
                ScanRecord sr = r.getScanRecord();
                String nom = null;
                if (sr != null) {
                    byte[] d = sr.getServiceData(new ParcelUuid(SERVICE));
                    if (d != null && d.length > 0) nom = new String(d, StandardCharsets.UTF_8);
                    if (nom == null) nom = sr.getDeviceName();
                }
                JSObject o = new JSObject();
                o.put("id", r.getDevice().getAddress());
                o.put("nom", nom != null ? nom : "partie");
                o.put("rssi", r.getRssi());
                notifyListeners("trouve", o);
            }
            @Override public void onScanFailed(int code) { journal("échec de la recherche, code " + code); }
        };
        scanner.startScan(filtres, reglages, scanCb);
        journal("recherche des parties…");
        call.resolve();
    }

    @PluginMethod
    public void arreterRecherche(PluginCall call) {
        if (scanner != null && scanCb != null) {
            try { scanner.stopScan(scanCb); } catch (Exception e) { /* Bluetooth déjà coupé */ }
        }
        scanCb = null;
        if (call != null) call.resolve();
    }

    @PluginMethod
    public void rejoindre(PluginCall call) {
        if (!pret(call)) return;
        String id = call.getString("id");
        if (id == null) { call.reject("Partie inconnue."); return; }
        arreterRecherche(null);
        if (gatt != null) { gatt.close(); gatt = null; }
        fileEcriture.clear(); ecritureEnCours = false; carHote = null; mtuHote = 23;
        BluetoothDevice d = adaptateur.getRemoteDevice(id);
        journal("connexion à " + id + "…");
        gatt = d.connectGatt(getContext(), false, gattCb, BluetoothDevice.TRANSPORT_LE);
        call.resolve();
    }

    /** motif : durées en ms, vibre / pause / vibre… (secousse du plateau, début de tour, annonces) */
    @PluginMethod
    public void vibrer(PluginCall call) {
        JSArray a = call.getArray("motif", new JSArray());
        long[] m = new long[a.length() + 1];   // 1re valeur Android = attente avant de vibrer
        for (int i = 0; i < a.length(); i++) m[i + 1] = Math.max(0, Math.min(2000, a.optLong(i)));
        Vibrator v = Build.VERSION.SDK_INT >= 31
            ? ((VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator()
            : (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
        if (v != null && v.hasVibrator() && a.length() > 0) {
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(m, -1));
            else v.vibrate(m, -1);
        }
        call.resolve();
    }

    @PluginMethod
    public void autoriserNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) { apresNotifications(call); return; }
        requestPermissionForAlias("notifications", call, "apresNotifications");
    }

    @PermissionCallback
    private void apresNotifications(PluginCall call) {
        JSObject o = new JSObject();
        o.put("accordee", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(o);
    }

    /** Alerte calculée par la page (hôte surtout) : montrée seulement si l'appli est en arrière-plan. */
    @PluginMethod
    public void notifier(PluginCall call) {
        String cle = call.getString("cle");
        String titre = call.getString("titre", "15");
        String texte = call.getString("texte", "");
        h.post(() -> alerteRecue(cle, titre, texte));
        call.resolve();
    }

    @PluginMethod
    public void envoyer(PluginCall call) {
        dernierEnvoi = System.currentTimeMillis();
        String id = call.getString("id");
        String texte = call.getString("texte", "");
        if (serveur != null && id != null && abonnes.containsKey(id)) {
            ArrayDeque<byte[]> f = filesNotif.get(id);
            if (f == null) { f = new ArrayDeque<>(); filesNotif.put(id, f); }
            Integer m = mtus.get(id);
            f.addAll(decoupe(texte, m != null ? m : 23));
            pompeNotif(id);
            call.resolve();
        } else if (gatt != null && carHote != null) {
            fileEcriture.addAll(decoupe(texte, mtuHote));
            pompeEcriture();
            call.resolve();
        } else {
            call.reject("Pas de liaison avec " + id);
        }
    }

    @PluginMethod
    public void arreter(PluginCall call) {
        arreterTout();
        call.resolve();
    }

    @PluginMethod
    public void ecranAllume(PluginCall call) {
        boolean oui = Boolean.TRUE.equals(call.getBoolean("oui", true));
        getActivity().runOnUiThread(() -> {
            if (oui) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    // ---- Captures d'écran pendant une partie à plusieurs ----
    // Android 14+ : on les signale (événement « capture »), la page les annonce à toute la table.
    // Android 13 et moins : impossible de les repérer, on les bloque (image noire, FLAG_SECURE).
    // Android 15+ : on signale aussi quand l'écran est filmé (événement « capture », type « film »).
    private Object rappelCapture = null;
    private Object rappelFilm = null;

    @PluginMethod
    public void surveillerCaptures(PluginCall call) {
        boolean oui = Boolean.TRUE.equals(call.getBoolean("oui", true));
        getActivity().runOnUiThread(() -> {
            android.app.Activity a = getActivity();
            JSObject o = new JSObject();
            if (Build.VERSION.SDK_INT >= 34) {
                if (oui && rappelCapture == null) {
                    android.app.Activity.ScreenCaptureCallback cb = () -> {
                        JSObject e = new JSObject();
                        e.put("type", "photo");
                        notifyListeners("capture", e);
                    };
                    a.registerScreenCaptureCallback(a.getMainExecutor(), cb);
                    rappelCapture = cb;
                } else if (!oui && rappelCapture != null) {
                    a.unregisterScreenCaptureCallback((android.app.Activity.ScreenCaptureCallback) rappelCapture);
                    rappelCapture = null;
                }
                o.put("mode", "annonce");
            } else {
                if (oui) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                o.put("mode", "bloque");
            }
            if (Build.VERSION.SDK_INT >= 35) {
                WindowManager wm = a.getWindowManager();
                if (oui && rappelFilm == null) {
                    java.util.function.Consumer<Integer> cb = etat -> {
                        JSObject e = new JSObject();
                        e.put("type", "film");
                        e.put("actif", etat == WindowManager.SCREEN_RECORDING_STATE_VISIBLE);
                        notifyListeners("capture", e);
                    };
                    int etat = wm.addScreenRecordingCallback(a.getMainExecutor(), cb);
                    rappelFilm = cb;
                    o.put("film", etat == WindowManager.SCREEN_RECORDING_STATE_VISIBLE);
                } else if (!oui && rappelFilm != null) {
                    @SuppressWarnings("unchecked")
                    java.util.function.Consumer<Integer> cb = (java.util.function.Consumer<Integer>) rappelFilm;
                    wm.removeScreenRecordingCallback(cb);
                    rappelFilm = null;
                }
            }
            call.resolve(o);
        });
    }

    @PluginMethod
    public void partager(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("text/plain");
        i.putExtra(Intent.EXTRA_TEXT, call.getString("texte", ""));
        getActivity().startActivity(Intent.createChooser(i, "Partager le rapport"));
        call.resolve();
    }

    private void arreterTout() {
        arreterRecherche(null);
        if (annonceur != null && annonceCb != null) {
            try { annonceur.stopAdvertising(annonceCb); } catch (Exception e) { /* déjà arrêté */ }
        }
        annonceCb = null;
        if (serveur != null) {
            for (BluetoothDevice d : abonnes.values()) serveur.cancelConnection(d);
            serveur.close();
        }
        serveur = null; carServeur = null;
        abonnes.clear(); mtus.clear(); filesNotif.clear(); notifEnCours.clear();
        if (gatt != null) { gatt.disconnect(); gatt.close(); }
        gatt = null; carHote = null; fileEcriture.clear(); ecritureEnCours = false;
        recus.clear();
    }

    @Override
    protected void handleOnDestroy() {
        arreterTout();
    }

    /* ---------------- hôte : serveur GATT ---------------- */

    private void pompeNotif(String id) {
        if (notifEnCours.contains(id) || serveur == null) return;
        ArrayDeque<byte[]> f = filesNotif.get(id);
        BluetoothDevice d = abonnes.get(id);
        if (f == null || f.isEmpty() || d == null) return;
        byte[] p = f.poll();
        notifEnCours.add(id);
        boolean ok;
        if (Build.VERSION.SDK_INT >= 33) {
            ok = serveur.notifyCharacteristicChanged(d, carServeur, false, p) == BluetoothGatt.GATT_SUCCESS;
        } else {
            carServeur.setValue(p);
            ok = serveur.notifyCharacteristicChanged(d, carServeur, false);
        }
        if (!ok) {
            notifEnCours.remove(id);
            journal("envoi refusé vers " + id + ", nouvel essai");
            f.addFirst(p);
            h.postDelayed(() -> pompeNotif(id), 30);
        }
    }

    private final BluetoothGattServerCallback serveurCb = new BluetoothGattServerCallback() {
        @Override public void onConnectionStateChange(BluetoothDevice d, int status, int etat) {
            h.post(() -> {
                String id = d.getAddress();
                if (etat == BluetoothProfile.STATE_CONNECTED) {
                    journal("appareil connecté : " + id + " (statut " + status + ")");
                } else if (etat == BluetoothProfile.STATE_DISCONNECTED) {
                    journal("appareil déconnecté : " + id + " (statut " + status + ")");
                    boolean etaitAbonne = abonnes.remove(id) != null;
                    mtus.remove(id); filesNotif.remove(id); notifEnCours.remove(id); recus.remove(id);
                    if (etaitAbonne) evenement("coupe", id, null, null);
                }
            });
        }

        @Override public void onMtuChanged(BluetoothDevice d, int mtu) {
            h.post(() -> { mtus.put(d.getAddress(), mtu); journal("MTU " + mtu + " avec " + d.getAddress()); });
        }

        @Override public void onCharacteristicWriteRequest(BluetoothDevice d, int req, BluetoothGattCharacteristic c,
                                                           boolean prepare, boolean reponse, int offset, byte[] v) {
            if (reponse && serveur != null) serveur.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, 0, null);
            final byte[] copie = v != null ? v.clone() : null;
            h.post(() -> assemble(d.getAddress(), copie));
        }

        @Override public void onDescriptorWriteRequest(BluetoothDevice d, int req, BluetoothGattDescriptor desc,
                                                       boolean prepare, boolean reponse, int offset, byte[] v) {
            if (reponse && serveur != null) serveur.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, 0, null);
            final boolean active = v != null && v.length > 0 && v[0] != 0;
            h.post(() -> {
                String id = d.getAddress();
                if (active && !abonnes.containsKey(id)) {
                    abonnes.put(id, d);
                    evenement("relie", id, null, null);
                } else if (!active && abonnes.remove(id) != null) {
                    evenement("coupe", id, null, null);
                }
            });
        }

        @Override public void onDescriptorReadRequest(BluetoothDevice d, int req, int offset, BluetoothGattDescriptor desc) {
            if (serveur != null) serveur.sendResponse(d, req, BluetoothGatt.GATT_SUCCESS, 0,
                abonnes.containsKey(d.getAddress()) ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE);
        }

        @Override public void onNotificationSent(BluetoothDevice d, int status) {
            h.post(() -> {
                String id = d.getAddress();
                notifEnCours.remove(id);
                if (status != BluetoothGatt.GATT_SUCCESS) journal("notification vers " + id + " : statut " + status);
                pompeNotif(id);
            });
        }
    };

    /* ---------------- invité : client GATT ---------------- */

    private void pompeEcriture() {
        if (ecritureEnCours || gatt == null || carHote == null || fileEcriture.isEmpty()) return;
        byte[] p = fileEcriture.poll();
        ecritureEnCours = true;
        boolean ok;
        if (Build.VERSION.SDK_INT >= 33) {
            ok = gatt.writeCharacteristic(carHote, p, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothGatt.GATT_SUCCESS;
        } else {
            carHote.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            carHote.setValue(p);
            ok = gatt.writeCharacteristic(carHote);
        }
        if (!ok) {
            ecritureEnCours = false;
            fileEcriture.addFirst(p);
            h.postDelayed(this::pompeEcriture, 30);
        }
    }

    private final BluetoothGattCallback gattCb = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int etat) {
            h.post(() -> {
                String id = g.getDevice().getAddress();
                if (g != gatt) { g.close(); return; }
                if (etat == BluetoothProfile.STATE_CONNECTED) {
                    journal("connecté à l'hôte (statut " + status + "), réglage de la taille des paquets…");
                    if (!g.requestMtu(MTU_DEMANDE)) g.discoverServices();
                } else if (etat == BluetoothProfile.STATE_DISCONNECTED) {
                    journal("déconnecté de l'hôte (statut " + status + ")");
                    g.close();
                    gatt = null; carHote = null; fileEcriture.clear(); ecritureEnCours = false; recus.remove(id);
                    evenement("coupe", id, null, null);
                }
            });
        }

        @Override public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            h.post(() -> {
                mtuHote = status == BluetoothGatt.GATT_SUCCESS ? mtu : 23;
                journal("MTU " + mtuHote + ", recherche du service…");
                g.discoverServices();
            });
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            h.post(() -> {
                BluetoothGattService s = g.getService(SERVICE);
                if (s == null) { journal("service du jeu introuvable (statut " + status + ")"); g.disconnect(); return; }
                carHote = s.getCharacteristic(MESSAGES);
                if (carHote == null) { journal("canal de messages introuvable"); g.disconnect(); return; }
                g.setCharacteristicNotification(carHote, true);
                BluetoothGattDescriptor desc = carHote.getDescriptor(CCCD);
                if (Build.VERSION.SDK_INT >= 33) {
                    g.writeDescriptor(desc, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                } else {
                    desc.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    g.writeDescriptor(desc);
                }
            });
        }

        @Override public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            h.post(() -> {
                if (status == BluetoothGatt.GATT_SUCCESS) evenement("relie", g.getDevice().getAddress(), null, null);
                else { journal("abonnement refusé (statut " + status + ")"); g.disconnect(); }
            });
        }

        @Override public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            h.post(() -> {
                ecritureEnCours = false;
                if (status != BluetoothGatt.GATT_SUCCESS) journal("écriture : statut " + status);
                pompeEcriture();
            });
        }

        // Android 13 et plus
        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] v) {
            final byte[] copie = v.clone();
            h.post(() -> assemble(g.getDevice().getAddress(), copie));
        }

        // Android 12 et moins
        @Override @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (Build.VERSION.SDK_INT >= 33) return;
            final byte[] v = c.getValue();
            final byte[] copie = v != null ? v.clone() : null;
            h.post(() -> assemble(g.getDevice().getAddress(), copie));
        }
    };
}
