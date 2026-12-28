package com.pragmaticaudio.realtv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.media.tv.TvContract;
import android.media.tv.TvView;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextClock;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The TV's home screen: apps along the top, the last channel playing in a
 * corner with what's on, and the guide below.
 *
 * Guide: arrows move, OK plays the channel in the corner, OK again fills the
 * screen, channel up and down jump between sections. Up from the first row
 * reaches the apps. Full screen: up and down change channel, OK or Back returns
 * home, digits go to a number.
 */
public class MainActivity extends Activity {
    private static final String LISTINGS = "android.permission.READ_TV_LISTINGS";
    private static final int PINK = 0xFFF98BD0, SOFT = 0xFFC9BFCC, BACK = 0xFF140E17;
    /** Shown first, in this order; everything else sits behind "More". */
    private static final String[] FAVOURITES = {
        "com.netflix.ninja", "com.plexapp.android",
        "com.google.android.youtube.tv", "com.android.vending", "com.android.tv.settings",
    };

    private static final class App {
        String label;
        Drawable picture;
        Intent start;
        /** The picture is the app's wide artwork, which carries its name. */
        boolean wide;
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private Guide guide;
    private List<Lineup.Channel> channels = new ArrayList<>();
    private final List<App> apps = new ArrayList<>(), more = new ArrayList<>();
    private int playing, previous, app;
    private boolean full, inApps, allApps;
    private String typed = "";
    /** Started with "still": no live picture, so the screen can be captured while working on it. */
    private boolean still;
    /** Whether something else has been in front since we were last on screen. */
    private boolean stopped;

    private TvView tv;
    private GuideView grid;
    private LinearLayout home, appRow, banner;
    private HorizontalScrollView appScroll;
    private TextView infoChannel, infoTitle, infoTime, infoAbout, bannerTitle, bannerNow, bannerNext, note, number;
    private ProgressBar progress;

    private final Runnable hideBanner = () -> {
        banner.setVisibility(View.GONE);
        android.util.Log.i("RealTV", "banner hidden");
    };
    private final Runnable redraw = this::refresh;
    private final Runnable listings = () -> {
        handler.removeCallbacks(redraw);
        handler.postDelayed(redraw, 300);
    };
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            grid.follow();
            refresh();
            handler.postDelayed(this, 30_000);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        guide = new Guide(getCacheDir());
        build();
        IntentFilter woken = new IntentFilter(Intent.ACTION_SCREEN_ON);
        woken.addAction(Intent.ACTION_DREAMING_STOPPED);
        registerReceiver(wake, woken);
        if (checkSelfPermission(LISTINGS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {LISTINGS}, 1);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        start();
    }

    @Override
    protected void onStart() {
        super.onStart();
        still = getIntent().getBooleanExtra("still", false);
        // Coming back, the highlight belongs on what is playing, wherever it
        // was left (usually on the app that was opened).
        if (stopped) {
            inApps = false;
            allApps = false;
            app = 0;
        }
        loadApps();
        if (checkSelfPermission(LISTINGS) == PackageManager.PERMISSION_GRANTED) start();
    }

    @Override
    protected void onStop() {
        super.onStop();
        stopped = true;
        // Lets go of the tuner and decoder for whatever is opened next.
        handler.removeCallbacksAndMessages(null);
        tv.reset();
    }

    @Override
    protected void onResume() {
        super.onResume();
        stopped = false;
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(wake);
        super.onDestroy();
    }

    /**
     * After standby or the screensaver the sound can come back without the
     * picture, so the channel is tuned again once the TV has settled.
     */
    private final BroadcastReceiver wake = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            handler.postDelayed(() -> {
                if (stopped || still || channels.isEmpty()) return;
                inApps = false;
                fillApps();
                grid.setActive(true);
                grid.now();
                grid.reveal(playing);
                tv.reset();
                // A new surface as well: after sleep the old one can stay blank
                // although the tuner says it has a picture.
                tv.setVisibility(View.INVISIBLE);
                handler.postDelayed(() -> {
                    tv.setVisibility(View.VISIBLE);
                    android.util.Log.i("RealTV", "woke, picture shown again");
                    tune(playing);
                }, 500);
            }, 2500);
        }
    };

    /** The Home button: either back from another app, or pressed while here. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Pressed while already here, it goes to the top: the first app, with
        // the listing back at its start and the channel left playing.
        boolean here = !stopped;
        allApps = false;
        inApps = here;
        app = 0;
        fillApps();
        setFull(false);
        grid.setActive(!inApps);
        grid.now();
        if (here) {
            grid.reveal(0);
            appScroll.scrollTo(0, 0);
        } else if (!channels.isEmpty()) {
            grid.reveal(playing);
        }
        refresh();
    }

    private void start() {
        channels = Lineup.build(this);
        if (channels.isEmpty()) {
            note.setText("No channels. Scan for channels in the TV's settings.");
            inApps = true;
            fillApps();
            return;
        }
        long last = getPreferences(MODE_PRIVATE).getLong("channel", -1);
        int at = 0;
        for (int i = 0; i < channels.size(); i++) if (channels.get(i).id == last) at = i;
        playing = previous = at;
        grid.now();
        grid.show(channels, at);
        grid.reveal(at);
        grid.setActive(!inApps);
        tune(at);
        handler.removeCallbacks(tick);
        handler.postDelayed(tick, 30_000);
    }

    private void tune(int at) {
        if (at != playing) previous = playing;
        playing = at;
        Lineup.Channel c = channels.get(at);
        note.setText("");
        if (still) tv.reset();
        else tv.tune(c.input, TvContract.buildChannelUri(c.id));
        getPreferences(MODE_PRIVATE).edit().putLong("channel", c.id).apply();
        guide.want(c.name, listings);
        log("tune");
        if (full) showBanner();
        refresh();
    }

    private void setFull(boolean on) {
        boolean resized = full != on;
        full = on;
        FrameLayout.LayoutParams where = on ? new FrameLayout.LayoutParams(-1, -1)
                : new FrameLayout.LayoutParams(dp(304), dp(171), Gravity.TOP | Gravity.START);
        if (!on) where.setMargins(dp(28), dp(92), 0, 0);
        tv.setLayoutParams(where);
        home.setVisibility(on ? View.GONE : View.VISIBLE);
        banner.setVisibility(View.GONE);
        if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            showBanner();
        } else {
            refresh();
        }
        // The TV's video hardware doesn't always follow a change of size, and
        // then shows one corner of the picture; tuning again puts it right.
        if (resized && !still && !channels.isEmpty()) {
            tv.reset();
            handler.post(() -> tune(playing));
        }
    }

    private void log(String what) {
        if (channels.isEmpty()) return;
        Lineup.Channel on = channels.get(playing), at = channels.get(grid.selected());
        android.util.Log.i("RealTV", what + " | playing " + on.number + " " + on.name + " | selected " + at.number + " " + at.name
                + (full ? " | full" : " | home") + (inApps ? " apps " + app : "") + " | picture " + tv.getWidth() + "x" + tv.getHeight());
    }

    private void showBanner() {
        if (channels.isEmpty()) return;
        banner.setVisibility(View.VISIBLE);
        refresh();
        handler.removeCallbacks(hideBanner);
        handler.postDelayed(hideBanner, 6000);
    }

    private static String time(long at) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(at));
    }

    private void refresh() {
        if (channels.isEmpty()) return;
        if (full) {
            Lineup.Channel c = channels.get(playing);
            bannerTitle.setText(c.number + "   " + c.name);
            List<Guide.Programme> on = guide.from(c.name, 2);
            Guide.Programme first = on.isEmpty() ? null : on.get(0);
            bannerNow.setText(first == null ? "No listings" : "Now   " + time(first.start) + "–" + time(first.end) + "   " + first.title);
            bannerNext.setText(on.size() > 1 ? "Next   " + time(on.get(1).start) + "   " + on.get(1).title : "");
            progress.setVisibility(first == null ? View.INVISIBLE : View.VISIBLE);
            if (first != null) progress.setProgress((int) (1000 * (System.currentTimeMillis() - first.start) / Math.max(1, first.end - first.start)));
            return;
        }
        grid.invalidate();
        Lineup.Channel c = channels.get(grid.selected());
        Guide.Programme p = grid.programme();
        infoChannel.setText(c.number + "   " + c.name);
        infoTitle.setText(p == null ? "No listings" : p.title);
        String next = "";
        if (p != null) {
            List<Guide.Programme> on = guide.from(c.name, 200);
            for (int i = 0; i + 1 < on.size(); i++) {
                if (on.get(i).start == p.start) next = "     Next " + time(on.get(i + 1).start) + "  " + on.get(i + 1).title;
            }
        }
        infoTime.setText(p == null ? "" : time(p.start) + " – " + time(p.end) + next);
        infoAbout.setText(p == null ? "" : p.about);
    }

    // Apps.

    private void loadApps() {
        PackageManager pm = getPackageManager();
        Map<String, App> found = new LinkedHashMap<>();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER);
        for (ResolveInfo info : pm.queryIntentActivities(launcher, 0)) {
            String name = info.activityInfo.packageName;
            if (name.equals(getPackageName())) continue;
            // TCL's own extras stay off the list; com.tcl.tv is the TV app that scans for channels.
            if (name.startsWith("com.tcl.") && !name.equals("com.tcl.tv")) continue;
            App a = new App();
            a.label = String.valueOf(info.loadLabel(pm));
            a.picture = info.activityInfo.loadBanner(pm);
            if (a.picture == null) a.picture = info.activityInfo.applicationInfo.loadBanner(pm);
            a.wide = a.picture != null;
            if (a.picture == null) a.picture = info.loadIcon(pm);
            a.start = new Intent(launcher).setClassName(name, info.activityInfo.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            found.put(name, a);
        }
        apps.clear();
        more.clear();
        List<String> first = new ArrayList<>(java.util.Arrays.asList(FAVOURITES));
        // Your own, from realtv.favourites in local.properties, after Plex.
        for (String own : BuildConfig.FAVOURITES.split(",")) if (!own.trim().isEmpty()) first.add(Math.min(2, first.size()), own.trim());
        for (String name : first) {
            App a = found.remove(name);
            if (a == null && name.equals("com.android.tv.settings")) {
                a = new App();
                a.label = "Settings";
                a.picture = getDrawable(android.R.drawable.ic_menu_preferences);
                a.start = new Intent(android.provider.Settings.ACTION_SETTINGS);
            }
            if (a != null) apps.add(a);
        }
        more.addAll(found.values());
        fillApps();
    }

    private List<App> shown() {
        return allApps ? more : apps;
    }

    private void fillApps() {
        List<App> list = shown();
        app = Math.max(0, Math.min(app, list.size()));
        appRow.removeAllViews();
        for (int i = 0; i <= list.size(); i++) {
            // The last tile swaps between the favourites and the rest.
            App a = i < list.size() ? list.get(i) : null;
            LinearLayout tile = new LinearLayout(this);
            tile.setGravity(Gravity.CENTER);
            tile.setPadding(dp(3), dp(3), dp(3), dp(3));
            GradientDrawable card = new GradientDrawable();
            card.setCornerRadius(dp(8));
            boolean picked = inApps && i == app;
            card.setColor(picked ? PINK : 0xFF261C2C);
            tile.setBackground(card);
            boolean wide = a != null && a.wide;
            if (a != null) {
                ImageView picture = new ImageView(this);
                picture.setImageDrawable(a.picture);
                picture.setScaleType(ImageView.ScaleType.FIT_CENTER);
                if (wide) {
                    tile.addView(picture, new LinearLayout.LayoutParams(dp(90), dp(50)));
                } else {
                    LinearLayout.LayoutParams small = new LinearLayout.LayoutParams(dp(30), dp(30));
                    small.leftMargin = dp(8);
                    tile.addView(picture, small);
                }
            }
            if (!wide) {
                TextView label = text(13, picked ? BACK : Color.WHITE);
                label.setText(a != null ? a.label : allApps ? "‹ Back" : "More ›");
                label.setPadding(dp(8), 0, dp(8), 0);
                label.setSingleLine(true);
                tile.addView(label);
            }
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(-2, dp(56));
            size.rightMargin = dp(8);
            appRow.addView(tile, size);
            if (picked) {
                appScroll.post(() -> appScroll.smoothScrollTo(Math.max(0, tile.getLeft() - dp(200)), 0));
            }
        }
    }

    private void openApp() {
        if (app >= shown().size()) {
            allApps = !allApps;
            app = 0;
            fillApps();
            return;
        }
        try {
            startActivity(shown().get(app).start);
        } catch (ActivityNotFoundException | SecurityException e) {
            note.setText("Couldn't open that app.");
        }
    }

    // Remote control.

    private final Runnable dial = () -> {
        int wanted = Integer.parseInt(typed);
        typed = "";
        number.setText("");
        for (int i = 0; i < channels.size(); i++) {
            if (channels.get(i).number == wanted) {
                grid.select(i);
                tune(i);
                return;
            }
        }
    };

    private static boolean handled(int key) {
        return key == KeyEvent.KEYCODE_DPAD_UP || key == KeyEvent.KEYCODE_DPAD_DOWN
                || key == KeyEvent.KEYCODE_DPAD_LEFT || key == KeyEvent.KEYCODE_DPAD_RIGHT
                || key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER
                || key == KeyEvent.KEYCODE_BACK || key == KeyEvent.KEYCODE_CHANNEL_UP
                || key == KeyEvent.KEYCODE_CHANNEL_DOWN || key >= KeyEvent.KEYCODE_0 && key <= KeyEvent.KEYCODE_9
                || key == KeyEvent.KEYCODE_LAST_CHANNEL || key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                || key == KeyEvent.KEYCODE_INFO || key == KeyEvent.KEYCODE_GUIDE;
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (!handled(key)) return super.dispatchKeyEvent(event);
        if (event.getAction() != KeyEvent.ACTION_DOWN) return true;
        handler.postDelayed(() -> log("after " + KeyEvent.keyCodeToString(key)), 600);
        boolean ok = key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER;
        if (inApps && !full) {
            if (key == KeyEvent.KEYCODE_DPAD_LEFT) app = Math.max(0, app - 1);
            else if (key == KeyEvent.KEYCODE_DPAD_RIGHT) app = Math.min(shown().size(), app + 1);
            else if (ok) {
                if (event.getRepeatCount() == 0) openApp();
                return true;
            } else if ((key == KeyEvent.KEYCODE_DPAD_DOWN || key == KeyEvent.KEYCODE_BACK) && !channels.isEmpty()) {
                inApps = false;
                grid.setActive(true);
            }
            fillApps();
            refresh();
            return true;
        }
        int count = channels.size();
        if (count == 0) return true;
        if (key >= KeyEvent.KEYCODE_0 && key <= KeyEvent.KEYCODE_9) {
            typed += key - KeyEvent.KEYCODE_0;
            number.setText(typed);
            handler.removeCallbacks(dial);
            handler.postDelayed(dial, typed.length() >= 4 ? 0 : 1800);
        } else if (key == KeyEvent.KEYCODE_LAST_CHANNEL || key == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
            tune(previous);
            grid.select(playing);
        } else if (full) {
            if (key == KeyEvent.KEYCODE_DPAD_UP || key == KeyEvent.KEYCODE_CHANNEL_UP) tune((playing + 1) % count);
            else if (key == KeyEvent.KEYCODE_DPAD_DOWN || key == KeyEvent.KEYCODE_CHANNEL_DOWN) tune((playing + count - 1) % count);
            else if (key == KeyEvent.KEYCODE_DPAD_RIGHT || key == KeyEvent.KEYCODE_INFO) showBanner();
            else if (event.getRepeatCount() == 0) {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                grid.now();
                grid.select(playing);
                setFull(false);
            }
        } else {
            if (key == KeyEvent.KEYCODE_DPAD_UP) {
                if (grid.selected() == 0) {
                    inApps = true;
                    grid.setActive(false);
                    fillApps();
                } else {
                    grid.select(grid.selected() - 1);
                }
            } else if (key == KeyEvent.KEYCODE_DPAD_DOWN) grid.select(grid.selected() + 1);
            else if (key == KeyEvent.KEYCODE_DPAD_LEFT) grid.step(-1);
            else if (key == KeyEvent.KEYCODE_DPAD_RIGHT) grid.step(1);
            else if (key == KeyEvent.KEYCODE_CHANNEL_UP) grid.section(-1);
            else if (key == KeyEvent.KEYCODE_CHANNEL_DOWN) grid.section(1);
            else if (key == KeyEvent.KEYCODE_GUIDE || key == KeyEvent.KEYCODE_BACK) {
                grid.now();
                grid.select(playing);
            } else if (ok && event.getRepeatCount() == 0) {
                if (grid.selected() == playing) setFull(true);
                else tune(grid.selected());
            }
            refresh();
        }
        return true;
    }

    // Layout.

    private TextView text(float size, int colour) {
        TextView v = new TextView(this);
        v.setTextSize(size);
        v.setTextColor(colour);
        return v;
    }

    private TextView line(float size, int colour) {
        TextView v = text(size, colour);
        v.setSingleLine(true);
        v.setEllipsize(android.text.TextUtils.TruncateAt.END);
        return v;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void build() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACK);

        home = new LinearLayout(this);
        home.setOrientation(LinearLayout.VERTICAL);
        home.setPadding(dp(28), dp(20), dp(28), dp(10));
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        appScroll = new HorizontalScrollView(this);
        appScroll.setHorizontalScrollBarEnabled(false);
        appRow = new LinearLayout(this);
        appScroll.addView(appRow);
        top.addView(appScroll, new LinearLayout.LayoutParams(0, -2, 1));
        TextClock clock = new TextClock(this);
        clock.setTextSize(20);
        clock.setTextColor(SOFT);
        clock.setPadding(dp(16), 0, 0, 0);
        top.addView(clock);
        home.addView(top, new LinearLayout.LayoutParams(-1, dp(60)));

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        info.setPadding(dp(324), dp(4), 0, 0);
        infoChannel = line(15, PINK);
        infoTitle = line(24, Color.WHITE);
        infoTime = line(13, PINK);
        infoAbout = text(13, SOFT);
        infoAbout.setMaxLines(4);
        info.addView(infoChannel);
        info.addView(infoTitle);
        info.addView(infoTime);
        info.addView(infoAbout);
        LinearLayout.LayoutParams middle = new LinearLayout.LayoutParams(-1, dp(171));
        middle.topMargin = dp(12);
        home.addView(info, middle);

        grid = new GuideView(this, guide, listings);
        LinearLayout.LayoutParams rest = new LinearLayout.LayoutParams(-1, 0, 1);
        rest.topMargin = dp(8);
        home.addView(grid, rest);
        root.addView(home);

        tv = new TvView(this);
        root.addView(tv);
        tv.setCallback(new TvView.TvInputCallback() {
            @Override
            public void onVideoAvailable(String inputId) {
                log("picture on");
                note.setText("");
            }

            @Override
            public void onVideoUnavailable(String inputId, int reason) {
                log("picture off, reason " + reason);
                // 1 is tuning, 3 buffering: both pass. 4 is radio.
                if (reason != 1 && reason != 3 && reason != 4) note.setText("No signal on this channel");
            }
        });

        // A sheet too faint to see, over the picture. Without it nothing at all is
        // left to draw when the full screen banner goes, and the TV (seen on a TCL)
        // stops refreshing that layer and leaves the banner showing.
        View sheet = new View(this);
        sheet.setBackgroundColor(0x01000000);
        root.addView(sheet);

        note = text(16, SOFT);
        FrameLayout.LayoutParams foot = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        root.addView(note, foot);
        number = text(40, Color.WHITE);
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        corner.setMargins(0, dp(76), dp(32), 0);
        root.addView(number, corner);

        banner = new LinearLayout(this);
        banner.setOrientation(LinearLayout.VERTICAL);
        banner.setPadding(dp(28), dp(16), dp(28), dp(18));
        GradientDrawable card = new GradientDrawable();
        card.setColor(0xF2140E17);
        card.setCornerRadius(dp(14));
        banner.setBackground(card);
        bannerTitle = text(24, PINK);
        bannerNow = text(18, Color.WHITE);
        bannerNext = text(16, SOFT);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(1000);
        banner.addView(bannerTitle);
        banner.addView(bannerNow);
        banner.addView(progress, new LinearLayout.LayoutParams(-1, dp(6)));
        banner.addView(bannerNext);
        FrameLayout.LayoutParams bottom = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        bottom.setMargins(dp(40), 0, dp(40), dp(28));
        root.addView(banner, bottom);

        setContentView(root);
        setFull(false);
    }
}
