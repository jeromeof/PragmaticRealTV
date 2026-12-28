package com.pragmaticaudio.realtv;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.View;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * The channel by time grid. Drawn directly, so that a slow TV only ever has the
 * few rows on screen to deal with.
 */
final class GuideView extends View {
    private static final long HALF_HOUR = 1800_000L, SPAN = 6 * HALF_HOUR;
    private static final int PINK = 0xFFF98BD0, SOFT = 0xFFC9BFCC;

    private final Guide guide;
    private final Runnable listingsArrived;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint ink = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private List<Lineup.Channel> channels = new ArrayList<>();
    private int row, top;
    /** The moment the highlight is over; it decides which programme is picked. */
    private long cursor, from;
    private boolean active;

    GuideView(Context context, Guide guide, Runnable listingsArrived) {
        super(context);
        this.guide = guide;
        this.listingsArrived = listingsArrived;
        now();
    }

    void show(List<Lineup.Channel> all, int at) {
        channels = all;
        select(at);
    }

    /** Back to the present. */
    void now() {
        cursor = System.currentTimeMillis();
        from = cursor - cursor % HALF_HOUR;
        invalidate();
    }

    int selected() {
        return row;
    }

    void setActive(boolean on) {
        active = on;
        invalidate();
    }

    void select(int at) {
        if (channels.isEmpty()) return;
        row = Math.max(0, Math.min(at, channels.size() - 1));
        invalidate();
    }

    /** Highlights a channel and scrolls so that it is well inside the list. */
    void reveal(int at) {
        select(at);
        top = Math.max(0, row - 2);
    }

    /** Moves the highlight on as programmes finish, so it never drops off the left. */
    void follow() {
        if (cursor < System.currentTimeMillis()) now();
    }

    /** The first channel of the next or previous section. */
    void section(int direction) {
        if (channels.isEmpty()) return;
        String here = channels.get(row).section;
        int i = row;
        while (i >= 0 && i < channels.size() && channels.get(i).section.equals(here)) i += direction;
        if (i < 0 || i >= channels.size()) return;
        while (i > 0 && channels.get(i - 1).section.equals(channels.get(i).section)) i--;
        select(i);
    }

    /** Moves the highlight to the programme before or after. */
    void step(int direction) {
        if (channels.isEmpty()) return;
        Guide.Programme p = programme();
        long to = p == null ? cursor + direction * HALF_HOUR : direction > 0 ? p.end + 1 : p.start - 1;
        long present = System.currentTimeMillis();
        cursor = Math.max(present, Math.min(to, present + 36 * 3600_000L));
        if (cursor >= from + SPAN - HALF_HOUR / 2) from = cursor - cursor % HALF_HOUR;
        if (cursor < from) from = cursor - cursor % HALF_HOUR;
        invalidate();
    }

    /** What is under the highlight, if its listings are in. */
    Guide.Programme programme() {
        if (channels.isEmpty()) return null;
        for (Guide.Programme p : guide.from(channels.get(row).name, 200)) {
            if (p.end > cursor) return p;
        }
        return null;
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    private static String time(long at) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(at));
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (channels.isEmpty()) return;
        float head = dp(22), height = dp(29), names = dp(156), width = getWidth() - names;
        int rows = Math.max(1, (int) ((getHeight() - head) / height));
        if (row < top) top = row;
        if (row >= top + rows) top = row - rows + 1;
        long present = System.currentTimeMillis();

        ink.setTextSize(dp(12));
        ink.setTypeface(Typeface.DEFAULT);
        ink.setColor(SOFT);
        for (int i = 0; i < 6; i++) canvas.drawText(time(from + i * HALF_HOUR), names + i * width / 6 + dp(4), dp(15), ink);
        ink.setColor(PINK);
        canvas.drawText(channels.get(row).section.toUpperCase(Locale.getDefault()), dp(4), dp(15), ink);

        for (int i = top; i < Math.min(channels.size(), top + rows); i++) {
            Lineup.Channel c = channels.get(i);
            float y = head + (i - top) * height;
            guide.want(c.name, listingsArrived);
            ink.setTextSize(dp(14));
            ink.setColor(i == row ? PINK : SOFT);
            canvas.drawText(String.valueOf(c.number), dp(4), y + dp(19), ink);
            Bitmap logo = guide.logo(c.name, listingsArrived);
            if (logo == null) {
                ink.setColor(0xFFFFFFFF);
                draw(canvas, c.name, dp(44), names - dp(8), y);
            } else {
                RectF room = new RectF(dp(42), y + dp(2), dp(42) + dp(25) * logo.getWidth() / logo.getHeight(), y + dp(27));
                fill.setFilterBitmap(true);
                canvas.drawBitmap(logo, null, room, fill);
            }
            boolean any = false;
            for (Guide.Programme p : guide.from(c.name, 200)) {
                if (p.end <= from) continue;
                if (p.start >= from + SPAN) break;
                any = true;
                float x = names + Math.max(0, p.start - from) * width / SPAN;
                float end = names + Math.min(SPAN, p.end - from) * width / SPAN;
                boolean picked = active && i == row && p.start <= cursor && p.end > cursor;
                cell(canvas, p.title, x, end, y, height, picked, p.start <= present && p.end > present);
            }
            if (!any) cell(canvas, "", names, names + width, y, height, active && i == row, false);
        }
        if (present > from && present < from + SPAN) {
            float x = names + (present - from) * width / SPAN;
            fill.setColor(PINK);
            canvas.drawRect(x, head, x + dp(1), head + rows * height, fill);
        }
    }

    private void cell(Canvas canvas, String title, float x, float end, float y, float height, boolean picked, boolean current) {
        fill.setColor(picked ? PINK : current ? 0xFF3A2A44 : 0xFF261C2C);
        canvas.drawRoundRect(x + dp(1), y + dp(1), end - dp(1), y + height - dp(1), dp(4), dp(4), fill);
        ink.setTextSize(dp(13));
        ink.setColor(picked ? 0xFF140E17 : 0xFFFFFFFF);
        draw(canvas, title, x + dp(7), end - dp(5), y);
    }

    private void draw(Canvas canvas, String text, float x, float limit, float y) {
        if (limit - x < dp(10)) return;
        CharSequence cut = TextUtils.ellipsize(text, ink, limit - x, TextUtils.TruncateAt.END);
        canvas.drawText(cut, 0, cut.length(), x, y + dp(19), ink);
    }
}
