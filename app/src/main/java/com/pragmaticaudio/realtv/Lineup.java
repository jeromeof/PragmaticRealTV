package com.pragmaticaudio.realtv;

import android.content.Context;
import android.database.Cursor;
import android.media.tv.TvContract;
import android.util.Log;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.HashMap;
import java.util.Set;

/** The channels to show, in a familiar order: Saorview, then as Freesat numbers them. */
final class Lineup {
    static final class Channel {
        long id;
        String input, name, section;
        int number;
    }

    /**
     * One line per channel: number, then the broadcast names it may have, best
     * first. The first one that showed a picture when tested is used. A line
     * without a number starts a section and says where its numbers begin.
     */
    private static final String[] FREESAT = {
        "#Entertainment|101",
        "BBC One NI HD|BBC One Lon HD|BBC One",
        "BBC Two NI HD|BBC Two HD|BBC Two",
        "UTV HD|UTV|ITV1 HD|ITV1",
        "Channel 4 HD|Channel 4",
        "5 HD|Channel 5 HD|Channel 5",
        "BBC Three HD|BBC Three",
        "BBC Four HD|BBC Four",
        "ITV2 HD|ITV2", "ITV3 HD|ITV3", "ITV4 HD|ITV4", "ITVBe",
        "E4|e4", "E4 Extra", "More4", "4seven",
        "5STAR", "5USA|5 USA", "5ACTION", "5SELECT", "5DRAMA",
        "Sky Mix HD|Sky Mix|Pick", "Sky Arts", "Challenge",
        "U&Dave|Dave", "U&Drama|Drama", "U&W|W", "U&Yesterday|YESTERDAY", "U&Eden", "Really",
        "QUEST HD|QUEST", "Quest Red", "DMAX", "TLC HD|TLC", "HGTV", "Food Network",
        "GREAT! tv", "GREAT! romance", "Great! Mystery", "Legend", "LEGEND XTRA", "TRUE CRIME", "TRUE CRIME X", "Rewind TV", "BLAZE", "CBS Reality",
        "RealityXtra", "HorrorXtra", "PBS America", "Together", "TalkingPictures", "That's TV",
        "#One hour later|170",
        "UTV+1|ITV1+1", "Channel 4+1", "5+1|Channel 5+1", "ITV2+1", "ITV3+1", "ITV4+1", "E4+1", "More4+1",
        "5STAR+1", "5USA+1", "U&DaveJaVu|Dave ja vu", "U&Drama+1|Drama+1", "U&W+1|W+1", "U&Yesterday+1|YESTERDAY+1", "U&Eden+1", "Really+1", "TLC+1", "QUEST+1", "Quest Red+1",
        "HGTV+1", "Food Netwrk+1", "GREAT! tv+1", "CBS Reality+1", "HorrorXtra+1",
        "#News|200",
        "BBC NEWS HD|BBC NEWS", "BBC Parl HD|BBC Parliament", "Sky News", "GB News HD", "TalkTV HD",
        "Al Jazeera HD", "FRANCE 24 HD", "Euronews", "Bloomberg HD", "CNBC HD|CNBC", "CNN HD|CNN",
        "NHK World HD", "TRT World HD|TRT World", "NDTV World",
        "#Films|300",
        "Film4", "Film4+1", "GREAT! movies", "GREAT! movies+1", "GREAT! action", "GREAT!action+1", "Court TV",
        "#Music|500",
        "4Music", "Kerrang!", "Magic", "KISS", "The Box", "NOW 70s", "NOW 80s", "NOW 90s & 00s", "NOW ROCK", "Clubland TV",
        "That's 60s", "That's 70s", "That's 80s", "Trace Vault",
        "#Children|600",
        "CBBC HD|CBBC", "CBeebies HD|CBeebies", "CITV", "POP", "Tiny Pop", "POP Max", "POP+1", "Tiny Pop+1",
        "#Regions|950",
        "BBC One Lon HD", "BBC One NI HD", "BBC One ScotHD", "BBC One Wal HD", "BBC Two Wal HD",
        "BBCScotlandHD|BBC Scotland", "BBC ALBA HD|BBC ALBA", "S4C HD|S4C", "STV HD|STV", "ITV1 HD", "ITV1 Wales HD|ITV1 Wales",
    };

    static File results(Context context) {
        return new File(context.getExternalFilesDir(null), "results.tsv");
    }

    /** Ids of the channels that showed no picture when tested. Empty before any test. */
    private static Set<Long> silent(Context context) {
        Set<Long> out = new HashSet<>();
        try (BufferedReader in = new BufferedReader(new FileReader(results(context)))) {
            for (String line; (line = in.readLine()) != null; ) {
                String[] f = line.split("\t", -1);
                if (f.length > 4 && !f[4].equals("yes")) out.add(Long.parseLong(f[0]));
            }
        } catch (Exception e) {
            Log.i("RealTV", "no test results: " + e);
        }
        return out;
    }

    private static final class Found {
        long id;
        String input, name, type;
        int number;
    }

    static List<Channel> build(Context context) {
        Set<Long> dead = silent(context);
        List<Found> all = new ArrayList<>();
        String[] columns = {"_id", "input_id", "display_number", "display_name", "type", "service_type"};
        try (Cursor c = context.getContentResolver().query(TvContract.Channels.CONTENT_URI, columns, null, null, null)) {
            while (c != null && c.moveToNext()) {
                if (!"EN_TCL_DTV".equals(c.getString(5))) continue;
                if (dead.contains(c.getLong(0))) continue;
                Found f = new Found();
                f.id = c.getLong(0);
                f.input = c.getString(1);
                try { f.number = Integer.parseInt(c.getString(2)); } catch (Exception e) { f.number = 99999; }
                f.name = c.getString(3) == null ? "" : c.getString(3).trim();
                f.type = c.getString(4);
                if (!f.name.isEmpty()) all.add(f);
            }
        }
        all.sort((a, b) -> a.number - b.number);

        List<Channel> out = new ArrayList<>();
        Set<String> used = new HashSet<>();
        // Saorview keeps the numbers people know.
        for (Found f : all) {
            if (!"TYPE_DVB_T".equals(f.type) || f.name.startsWith("Saorview") || f.name.equals("2rn")) continue;
            out.add(channel(f, f.number, "Saorview"));
            used.add(key(f.name));
        }
        Map<String, Found> satellite = new HashMap<>();
        for (Found f : all) if ("TYPE_DVB_S".equals(f.type)) satellite.putIfAbsent(key(f.name), f);
        String section = "";
        int number = 0;
        Set<Long> placed = new HashSet<>();
        for (String line : FREESAT) {
            if (line.startsWith("#")) {
                String[] head = line.substring(1).split("\\|");
                section = head[0];
                number = Integer.parseInt(head[1]);
                continue;
            }
            for (String name : line.split("\\|")) {
                Found f = satellite.get(key(name));
                if (f == null || !placed.add(f.id)) continue;
                out.add(channel(f, number, section));
                used.add(key(f.name));
                break;
            }
            number++;
        }
        // Whatever else works, once each, so nothing is lost.
        int other = 1000;
        for (Found f : satellite.values().stream().sorted((a, b) -> a.number - b.number).toArray(Found[]::new)) {
            if (!used.add(key(f.name))) continue;
            out.add(channel(f, other++, "Everything else"));
        }
        return out;
    }

    private static String key(String name) {
        return name.trim().toLowerCase(Locale.ROOT);
    }

    private static Channel channel(Found f, int number, String section) {
        Channel c = new Channel();
        c.id = f.id;
        c.input = f.input;
        c.name = f.name;
        c.number = number;
        c.section = section;
        return c;
    }
}
