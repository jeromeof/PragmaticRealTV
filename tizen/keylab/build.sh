#!/bin/bash
# Installs Key Lab; open it from the TV's Apps list. Uses ../local.sh like the main app.
# REPORT=1 has it log to report.py as well as on screen.
set -euo pipefail
cd "$(dirname "$0")"
[ -f ../local.sh ] && . ../local.sh
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export PATH="$JAVA_HOME/bin:$PATH"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R service "$work/"
cp config.xml index.html lab.js icon.png "$work/"
[ -z "${REPORT:-}" ] || sed -i '' "s#__REPORT__#http://$(ipconfig getifaddr en0):47913/#" "$work/lab.js"
~/tizen-studio/tools/ide/bin/tizen package -t wgt -s "${PROFILE:?}" -- "$work" >/dev/null
mv "$work/Key Lab.wgt" "$work/KeyLab.wgt"
~/tizen-studio/tools/sdb connect "${TV:?}"
~/tizen-studio/tools/ide/bin/tizen install -n KeyLab.wgt -t "${MODEL:?}" -- "$work"
