package com.pragmaticaudio.realtv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.tv.TvContract;
import android.net.Uri;
import android.util.Log;
import java.io.File;
import java.io.PrintWriter;

/** Writes what the TV lets us read of its channels and programmes to our own files folder. */
public class Probe extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        dump(context, TvContract.Channels.CONTENT_URI, "channels.tsv", Integer.MAX_VALUE);
        dump(context, TvContract.Programs.CONTENT_URI, "programs.tsv", 400);
    }

    private void dump(Context context, Uri uri, String name, int limit) {
        try (Cursor c = context.getContentResolver().query(uri, null, null, null, null);
             PrintWriter out = new PrintWriter(new File(context.getExternalFilesDir(null), name), "UTF-8")) {
            if (c == null) { Log.i("RealTV", name + ": no cursor"); return; }
            out.println(String.join("\t", c.getColumnNames()));
            int rows = 0;
            while (c.moveToNext() && rows < limit) {
                StringBuilder line = new StringBuilder();
                for (int i = 0; i < c.getColumnCount(); i++) {
                    if (i > 0) line.append('\t');
                    if (c.getType(i) == Cursor.FIELD_TYPE_BLOB) line.append("<blob>");
                    else { String v = c.getString(i); if (v != null) line.append(v.replace('\t', ' ').replace('\n', ' ')); }
                }
                out.println(line);
                rows++;
            }
            Log.i("RealTV", name + ": " + c.getCount() + " rows");
        } catch (Exception e) {
            Log.i("RealTV", name + ": " + e);
        }
    }
}
