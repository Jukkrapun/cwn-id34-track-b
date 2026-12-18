#!/usr/bin/env bash
# รวมภาพ timelapse เป็น MP4 1 ภาพต่อวินาที บนเครื่องที่เช่า (ก่อนเข้าช่วง teardown) · ขั้นที่ 4 ข้อ 5
# ใช้คำสั่ง ffmpeg ตามโจทย์กลาง · ไฟล์เกิน 10 MB ทำใหม่ด้วย -crf 32
# ใช้: bash dashboard/make_timelapse.sh [~/evidence/evidence/live/timelapse]
set -euo pipefail
dir=${1:-$HOME/evidence/evidence/live/timelapse}
cd "$dir"
cap=$((10 * 1024 * 1024))
for phase in train eval; do
    n=$(find frames -maxdepth 1 -name "${phase}_[0-9][0-9][0-9][0-9].jpg" | wc -l)
    if (( n == 0 )); then
        echo "$phase: ไม่มีภาพ"
        continue
    fi
    for crf in 28 32; do
        ffmpeg -y -loglevel error -framerate 1 -i "frames/${phase}_%04d.jpg" -vf scale=1280:-2 \
            -c:v libx264 -crf "$crf" -preset slow -pix_fmt yuv420p "$phase.mp4"
        size=$(stat -c %s "$phase.mp4")
        (( size <= cap )) && break
    done
    secs=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$phase.mp4" 2>/dev/null || echo "?")
    echo "$phase.mp4: $n ภาพ · ${secs}s · $size bytes (crf $crf)"
    (( n <= 180 )) || echo "  ⚠ เกิน 180 ภาพ (ยาวเกิน 3 นาที)"
done
