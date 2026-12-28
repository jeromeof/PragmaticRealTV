# Real TV

A simple guide for watching broadcast television on a smart TV: what's on, the
picture in a corner, and one button to fill the screen. Made for Ireland, where
a house often has both **Saorview** (the aerial) and **Freesat** (the dish).

There are two apps here, one for Google TV / Android TV and one for Samsung.
They look and behave alike but work quite differently underneath, because the
two kinds of TV let an app do different things.

|                              | Android TV / Google TV          | Samsung (Tizen)                      |
| ---------------------------- | ------------------------------- | ------------------------------------ |
| Folder                       | `app/`                          | `tizen/`                             |
| Saorview and Freesat         | One guide with both             | One at a time, with a switch         |
| Replaces the TV's home screen | Yes, if you choose it          | No                                   |
| Shortcuts to other apps      | Yes                             | No                                   |
| Tiles on the TV's home bar   | No                              | Yes                                  |

These are personal projects, shared in case they help. They are not affiliated
with or endorsed by Saorview, Freesat, Sky, RTÉ, Samsung or Google.

## Listings

Both apps get programme listings and logos from the same public addresses Sky's
own services use (`awk.epgsky.com`). That is not a published or supported API,
and it could change or stop at any time. No account is needed and nothing about
you is sent.

## Android TV / Google TV

A home screen for the TV: your apps along the top, the last channel playing in a
corner with what's on, and a channel-by-time guide below.

It reads the TV's own channel list and plays channels through Android's TV input
framework (`TvView`), so the TV's tuner does the work and both aerial and dish
channels sit in one guide. Saorview comes first, then satellite channels in
Freesat's numbering (`Lineup.java`).

It was written for and tried on a **TCL** Google TV: it picks out television
channels using a value TCL's tuner reports (`EN_TCL_DTV`), so other makes will
need that line in `Lineup.java` and `TestActivity.java` changing.

Remote: arrows move, **OK** plays in the corner, **OK** again goes full screen,
channel up and down jump between sections, **Play/Pause** returns to the previous
channel.

Build and install (Android SDK and Java 17):

```sh
./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

To add your own apps to the top row, put their package names in
`local.properties`: `realtv.favourites=com.example.one,com.example.two`.

Optionally, test every channel so those with no picture are left out:

```sh
adb shell am start -n com.pragmaticaudio.realtv/.TestActivity
```

## Samsung (Saorview TV)

A guide for whichever source the TV is on, with a switch between Saorview and
Freesat.

- Opening it while the TV is on Freesat switches to Saorview.
- **Play/Pause**, or the buttons at the top, switch between the two.
- **CH up/down** turns a page in the guide, and changes channel in full screen.
- Full screen shows what's on now and next.
- On the TV's home bar, the app has tiles to switch source and tiles for what's
  on the main Saorview channels. Choosing a channel opens it full screen.

### How the switching works

Samsung only lets an app see and tune the source the TV is currently on, and has
no call to change it. So the app presses the TV's own buttons, through the same
network remote a phone app uses, from the TV to itself (`switch.js`):

> Guide → the four-colour button → Right → OK ("Aerial Type") → Up or Down → OK

The TV's menus appear for about 11 seconds while this happens. It depends on
those menus being laid out as they are on a 2018 **UE55NU8000**; another model or
a firmware update may need the keys in `switch.js` changing. Other ways tried
(tuning calls, hidden remote key codes) did nothing.

### The home bar

A small background service (`service/service.js`) sends the tiles, and the TV
runs it about every ten minutes. One thing that is not obvious: every tile's
picture must be an ordinary web address. A picture packaged in the app, or
embedded in the data, makes the TV silently reject the whole row. That is why
the two switch pictures are served from `tizen/tiles/` in this repository.

### Build and install

You need Tizen Studio, a Samsung certificate profile, Node, and the TV in
developer mode with your computer's address set as the host.

```sh
cd tizen
TV=<your TV's IP> MODEL=<e.g. UE55NU8000> PROFILE=<certificate profile> ./build.sh
```

The build runs the tests first. To see what the app is doing on the TV, run
`python3 report.py <folder>` and build with `REPORT=1`.

`icon.py` draws the icons and the two switch pictures (it uses `sips`, so macOS).
