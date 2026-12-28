package com.pragmaticaudio.realtv;

import android.app.Activity;
import android.database.Cursor;
import android.media.tv.TvContract;
import android.media.tv.TvTrackInfo;
import android.media.tv.TvView;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Tunes every TV channel in turn, silently, and records which of them show a
 * picture, in results.tsv. Carries on where it left off; Back stops it.
 */
public class TestActivity extends Activity {
    private static final long GIVE_UP_MS = 9000;

    private static final class Channel {
        long id;
        String input, number, name, type;
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Channel> waiting = new ArrayList<>();
    private TvView tv;
    private TextView banner;
    private Channel current;
    private long startedAt;
    private int total, done, lastReason = -1;
    private File results;
    private final Runnable giveUp = () -> finishChannel("no", "");

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout root = new FrameLayout(this);
        tv = new TvView(this);
        root.addView(tv);
        banner = new TextView(this);
        banner.setTextSize(20);
        banner.setTextColor(0xFFFFFFFF);
        banner.setBackgroundColor(0xCC000000);
        banner.setPadding(32, 16, 32, 16);
        root.addView(banner, new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START));
        setContentView(root);
        results = new File(getExternalFilesDir(null), "results.tsv");
        load();
        tv.setCallback(new TvView.TvInputCallback() {
            @Override
            public void onVideoAvailable(String inputId) {
                tv.setStreamVolume(0f);
                // A moment for the picture's size to be known.
                handler.removeCallbacks(giveUp);
                final Channel tuned = current;
                final long took = System.currentTimeMillis() - startedAt;
                handler.postDelayed(() -> {
                    if (current == tuned) finishChannel("yes", took + "\t" + size());
                }, 600);
            }

            @Override
            public void onVideoUnavailable(String inputId, int reason) {
                lastReason = reason;
            }

            @Override
            public void onConnectionFailed(String inputId) {
                finishChannel("no", "connection failed");
            }
        });
        handler.postDelayed(this::next, 500);
    }

    private String size() {
        List<TvTrackInfo> tracks = tv.getTracks(TvTrackInfo.TYPE_VIDEO);
        if (tracks == null || tracks.isEmpty()) return "";
        return tracks.get(0).getVideoWidth() + "x" + tracks.get(0).getVideoHeight();
    }

    private void load() {
        Set<String> tested = new HashSet<>();
        if (results.exists()) {
            try (BufferedReader in = new BufferedReader(new FileReader(results))) {
                for (String line; (line = in.readLine()) != null; ) tested.add(line.split("\t")[0]);
            } catch (Exception e) {
                Log.i("RealTV", "results: " + e);
            }
        }
        String[] columns = {"_id", "input_id", "display_number", "display_name", "type", "service_type"};
        try (Cursor c = getContentResolver().query(TvContract.Channels.CONTENT_URI, columns, null, null, null)) {
            while (c != null && c.moveToNext()) {
                // Television only: radio and data services have no picture to check.
                if (!"EN_TCL_DTV".equals(c.getString(5))) continue;
                total++;
                if (tested.contains(c.getString(0))) { done++; continue; }
                Channel channel = new Channel();
                channel.id = c.getLong(0);
                channel.input = c.getString(1);
                channel.number = c.getString(2);
                channel.name = c.getString(3);
                channel.type = c.getString(4);
                waiting.add(channel);
            }
        }
        // Saorview first, then the satellite in number order.
        waiting.sort((a, b) -> {
            int type = b.type.compareTo(a.type);
            return type != 0 ? type : number(a) - number(b);
        });
    }

    private static int number(Channel c) {
        try { return Integer.parseInt(c.number); } catch (Exception e) { return 99999; }
    }

    private void next() {
        if (isFinishing()) return;
        if (waiting.isEmpty()) {
            banner.setText("Channel test finished.");
            Log.i("RealTV", "test finished " + done + "/" + total);
            tv.reset();
            handler.postDelayed(this::finish, 4000);
            return;
        }
        current = waiting.remove(0);
        lastReason = -1;
        startedAt = System.currentTimeMillis();
        banner.setText("Testing channels " + (done + 1) + " of " + total + ": " + current.number + "  " + current.name + "   (Back to stop)");
        tv.setStreamVolume(0f);
        Uri uri = TvContract.buildChannelUri(current.id);
        tv.tune(current.input, uri);
        handler.postDelayed(giveUp, GIVE_UP_MS);
    }

    private void finishChannel(String works, String detail) {
        if (current == null) return;
        handler.removeCallbacks(giveUp);
        try (FileWriter out = new FileWriter(results, true)) {
            out.write(current.id + "\t" + current.number + "\t" + current.name + "\t" + current.type + "\t" + works
                    + "\t" + lastReason + "\t" + detail + "\n");
        } catch (Exception e) {
            Log.i("RealTV", "write: " + e);
        }
        current = null;
        done++;
        handler.postDelayed(this::next, 250);
    }

    @Override
    protected void onStop() {
        super.onStop();
        handler.removeCallbacksAndMessages(null);
        tv.reset();
        finish();
    }
}
