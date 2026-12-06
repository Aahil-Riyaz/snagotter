#!/bin/sh
# Keep the image's working engine intact. Only promote an extractor update after a smoke test.
set -eu
case "${YTDOWN_AUTOUPDATE:-off}" in
  nightly) pre=--pre ;;
  stable) pre="" ;;
  *) exec "$@" ;;
esac
root="${HOME}/.local/share/ytdown-updates"
mkdir -p "$root"
previous=$(readlink -f "$root/current" || true)
if [ -d "$previous" ]; then export PYTHONPATH="$previous${PYTHONPATH:+:$PYTHONPATH}"; fi
stage=$(mktemp -d "$root/candidate.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
if timeout 90 python -m pip install --no-deps --dry-run --report "$stage/plan.json" -q -U $pre yt-dlp &&
   release=$(python -c 'import json,sys; print(next((x["metadata"]["version"] for x in json.load(open(sys.argv[1]))["install"]), ""))' "$stage/plan.json") &&
   [ -n "$release" ]; then
    if timeout 180 python -m pip install --no-cache-dir --target "$stage" -q "yt-dlp[default]==$release" &&
       PYTHONPATH="$stage${PYTHONPATH:+:$PYTHONPATH}" python -c 'from ytdown_engine.app import app; from yt_dlp import YoutubeDL; from yt_dlp.extractor import get_info_extractor; assert all(get_info_extractor(k) for k in ("Youtube","Instagram","TikTok","Facebook")); YoutubeDL({"quiet":True}).close()'; then
        rm -f "$stage/plan.json"
        ln -sfn "$stage" "$root/next"
        mv -Tf "$root/next" "$root/current"
        export PYTHONPATH="$stage"
        trap - EXIT
        if [ -d "$previous" ] && [ "$previous" != "$stage" ]; then rm -rf "$previous"; fi
    else
        echo "Extractor update failed validation; keeping the installed version." >&2
    fi
fi
if [ "$(readlink -f "$root/current" || true)" != "$stage" ]; then rm -rf "$stage"; fi
exec "$@"
