#!/bin/bash
# Tests, packages, installs and starts Saorview TV on a Samsung TV.
# TV=ip MODEL=name PROFILE=certificate-profile ./build.sh
# (or put those in local.sh, which git ignores). REPORT=1 has the TV log to report.py.
set -euo pipefail
cd "$(dirname "$0")"
[ -f local.sh ] && . ./local.sh
tv=${TV:?set TV to the television\'s IP address}
model=${MODEL:?set MODEL to the television\'s model, e.g. UE55NU8000}
profile=${PROFILE:?set PROFILE to your Tizen certificate profile}
tizen=~/tizen-studio/tools/ide/bin/tizen
sdb=~/tizen-studio/tools/sdb
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export PATH="$JAVA_HOME/bin:$PATH"
node=${NODE:-node}
"$node" --test lineup.test.js switch.test.js service.test.js >/dev/null || { echo "tests failed"; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R service "$work/"
cp config.xml index.html icon.png icon_16x9.png style.css lineup.js switch.js app.js "$work/"
if [ -n "${REPORT:-}" ]; then
  sed -i '' "s#__REPORT__#http://$(ipconfig getifaddr en0):47913/#" "$work/app.js" "$work/service/service.js"
fi
$tizen package -t wgt -s "$profile" -- "$work" >/dev/null
mv "$work/Saorview TV.wgt" "$work/SaorviewTV.wgt"
$sdb connect $tv
$tizen install -n SaorviewTV.wgt -t $model -- "$work"
# NORUN=1 only installs: starting the app can change what the TV is showing.
[ -n "${NORUN:-}" ] || $tizen run -p PragRealTV.probe -t $model
