package com.pragmaticaudio.realtv;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;
import android.util.LruCache;
import java.io.File;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.Normalizer;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** What's on, from Sky's public listings, which carry the same channels. */
final class Guide {
    static final class Programme {
        long start, end;
        String title, about;
    }

    private static final String BASE = "https://awk.epgsky.com/hawk/linear/";
    private final Map<String, String> services = new ConcurrentHashMap<>();
    private final Map<String, List<Programme>> schedules = new ConcurrentHashMap<>();
    private final Map<String, Long> fetched = new ConcurrentHashMap<>();
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private static final String LOGOS = "https://d2n0069hmnqmmx.cloudfront.net/epgdata/1.0/newchanlogos/600/600/skychb";
    private final ExecutorService pictures = Executors.newSingleThreadExecutor();
    private final LruCache<String, Bitmap> logos = new LruCache<>(90);
    private final Set<String> asked = ConcurrentHashMap.newKeySet();
    private final File folder;

    Guide(File folder) {
        this.folder = folder;
    }

    /** The channel's logo if it is in hand; otherwise it is fetched, once, and ready is called. */
    Bitmap logo(String channel, Runnable ready) {
        String sid = sid(channel);
        if (sid == null) return null;
        Bitmap have = logos.get(sid);
        if (have == null && asked.add(sid)) {
            pictures.execute(() -> {
                try {
                    File file = new File(folder, "logo" + sid + ".png");
                    if (!file.exists()) save(LOGOS + sid + ".png", file);
                    BitmapFactory.Options half = new BitmapFactory.Options();
                    half.inSampleSize = 2;
                    Bitmap picture = BitmapFactory.decodeFile(file.getPath(), half);
                    if (picture == null) return;
                    logos.put(sid, picture);
                    asked.remove(sid);
                    ready.run();
                } catch (Exception e) {
                    Log.i("RealTV", "logo " + channel + ": " + e);
                }
            });
        }
        return have;
    }

    private static void save(String address, File file) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        File part = new File(file.getPath() + ".part");
        try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        } finally {
            c.disconnect();
        }
        part.renameTo(file);
    }

    /** Calls back (off the main thread) once this channel's listings are in. */
    void want(String channel, Runnable ready) {
        work.execute(() -> {
            try {
                if (services.isEmpty()) {
                    // Sky's Irish line-up first, so shared names are the Irish ones; then London.
                    addServices("4104/50");
                    addServices("4101/1");
                }
                String sid = sid(channel);
                if (sid == null) return;
                Long at = fetched.get(sid);
                if (at != null && System.currentTimeMillis() - at < 3 * 3600_000L) return;
                List<Programme> all = new ArrayList<>();
                SimpleDateFormat day = new SimpleDateFormat("yyyyMMdd", Locale.ROOT);
                for (int d = 0; d < 2; d++) {
                    String date = day.format(new Date(System.currentTimeMillis() + d * 86400_000L));
                    JSONArray schedule = get("schedule/" + date + "/" + sid).getJSONArray("schedule");
                    if (schedule.length() == 0) continue;
                    JSONArray events = schedule.getJSONObject(0).getJSONArray("events");
                    for (int i = 0; i < events.length(); i++) {
                        JSONObject e = events.getJSONObject(i);
                        Programme p = new Programme();
                        p.start = e.getLong("st") * 1000;
                        p.end = p.start + e.getLong("d") * 1000;
                        p.title = e.optString("t");
                        p.about = e.optString("sy");
                        all.add(p);
                    }
                }
                schedules.put(sid, all);
                fetched.put(sid, System.currentTimeMillis());
                ready.run();
            } catch (Exception e) {
                Log.i("RealTV", "guide " + channel + ": " + e);
            }
        });
    }

    /** What is on now and after, as far as has been fetched. */
    List<Programme> from(String channel, int most) {
        List<Programme> out = new ArrayList<>();
        String sid = sid(channel);
        List<Programme> all = sid == null ? null : schedules.get(sid);
        if (all == null) return out;
        long now = System.currentTimeMillis();
        for (Programme p : all) if (p.end > now && out.size() < most) out.add(p);
        return out;
    }

    private String sid(String channel) {
        String k = key(channel);
        // Sky calls Channel 5 just "5".
        if (k.startsWith("channel5")) k = k.replace("channel5", "5");
        String sid = services.get(k);
        // Names that differ between the aerial or dish and Sky.
        if (sid == null) sid = services.get(k.replace("virginmedia1", "virginone").replace("virginmedia2", "virgintwo")
                .replace("virginmedia3", "virginthree").replace("virginmedia4", "virginfour"));
        if (sid == null && k.startsWith("utv")) sid = services.get(k.replace("utv", "itv1"));
        return sid;
    }

    private static String key(String name) {
        String plain = Normalizer.normalize(name, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        String k = plain.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9+]", "");
        k = k.replace("hd", "");
        return k;
    }

    private void addServices(String bouquet) throws Exception {
        JSONArray list = get("services/" + bouquet).getJSONArray("services");
        for (int i = 0; i < list.length(); i++) {
            JSONObject s = list.getJSONObject(i);
            services.putIfAbsent(key(s.optString("t")), s.optString("sid"));
        }
    }

    private static JSONObject get(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent", "RealTV/0.1");
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return new JSONObject(out.toString("UTF-8"));
        } finally {
            c.disconnect();
        }
    }
}
