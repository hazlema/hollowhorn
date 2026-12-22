#!/usr/bin/env bash
# Levels and compresses the raw sounds into public/audio.
# Usage: tools/build-audio.sh <folder with sfx/ and music/>
set -euo pipefail
raw=$1
out="$(cd "$(dirname "$0")/.." && pwd)/public/audio"
mkdir -p "$out"
for f in "$raw"/sfx/*.mp3; do
  n=$(basename "$f" .mp3)
  case $n in
    amb*|torch|spray) # loops: even loudness, stereo kept
      ffmpeg -v error -y -i "$f" -af "loudnorm=I=-20:TP=-2:LRA=9" -ar 44100 -b:a 96k "$out/$n.mp3" ;;
    ring_hum) # a loop too, with its buzz rolled off so it can sit under everything
      ffmpeg -v error -y -i "$f" -af "highshelf=f=700:g=-9,loudnorm=I=-20:TP=-2:LRA=9" -ar 44100 -b:a 96k "$out/$n.mp3" ;;
    *) # one-shots: cut leading silence, peak near full, mono for 3D placement
      peak=$(ffmpeg -hide_banner -i "$f" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(.*\) dB/\1/p')
      gain=$(awk "BEGIN{print -1.5-($peak)}")
      case $n in # these take a run-up, but have to land the moment they are played
        trap_spikes) skip=0.55 ;;
        ignite) skip=0.48 ;;
        *) skip=0 ;;
      esac
      ffmpeg -v error -y -ss "$skip" -i "$f" -af "silenceremove=start_periods=1:start_threshold=-46dB,volume=${gain}dB,areverse,afade=t=in:d=0.05,areverse" -ac 1 -ar 44100 -b:a 80k "$out/$n.mp3" ;;
  esac
done
shopt -s nullglob
for f in "$raw"/music/*.mp3; do
  ffmpeg -v error -y -i "$f" -af "loudnorm=I=-18:TP=-1.5:LRA=11" -ar 44100 -b:a 112k "$out/music_$(basename "$f")"
done
