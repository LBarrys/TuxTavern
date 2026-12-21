#!/bin/sh
# The pmjs command: pmjs.mjs, given the install root. The add-on finds its libraries beside it
# (RPATH $ORIGIN), and TuxTavern bundles neither libraries nor node, so nothing else is set up.
set -eu
PMJS_ROOT=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
exec "${PMJS_NODE:-node}" "$PMJS_ROOT/share/pmjs/tools/pmjs.mjs" "$PMJS_ROOT" "$@"
