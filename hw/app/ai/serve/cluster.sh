#!/usr/bin/env bash
# Run as root on the GPU host with nginx and vllm on PATH. Export AI_API_KEY
# and optionally ADAPTER_DIR before start. POST /v1/chat/completions on :8080
# with model Qwen/Qwen3-4B-Instruct-2507 (baseline) or trained (LoRA).
set -euo pipefail
umask 077

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
run=/run/supporttriage
results=/root/hw/results/serving
auth=/etc/nginx/hw_auth.map
model=Qwen/Qwen3-4B-Instruct-2507
adapter=${ADAPTER_DIR:-/root/hw/results/train/weights/adapter}
# c1/c2 use only GPU 0. K4 wants both GPUs busy (memory >= 500 MB) in the eval
# and load phases, so c1/c2 also keep a standby replica on GPU 1. Port 8099 is
# in no NGINX upstream and never gets traffic. GPU1_STANDBY=0 turns it off.
standby_port=8099
standby=${GPU1_STANDBY:-1}
standby_util=${GPU1_STANDBY_UTIL:-0.45}

die() { echo "$*" >&2; exit 1; }
usage() { die "Usage: $0 start {c1|c2|c3} | stop | kill-gpu1 | status"; }

# Each vLLM runs in its own session. Also find EngineCore children that
# started a separate session, even if the original API process already died.
stop_replica() {
    local port=$1 signal=$2 group="" pid i
    local file="$run/$port.pid"
    if [[ -s $file ]]; then
        read -r group < "$file"
        [[ $group =~ ^[1-9][0-9]+$ ]] || die "Bad PID in $file"
        if pgrep -g "$group" -f 'vllm serve|VLLM::' >/dev/null; then
            kill "-$signal" -- "-$group" 2>/dev/null || true
            for ((i=0; i<50; i++)); do
                pgrep -g "$group" -f 'vllm serve|VLLM::' >/dev/null || break
                sleep 0.1
            done
            if pgrep -g "$group" -f 'vllm serve|VLLM::' >/dev/null; then
                kill -KILL -- "-$group" 2>/dev/null || true
            fi
        fi
    fi
    while read -r pid; do
        if grep -zFxq "SUPPORTTRIAGE_PORT=$port" "/proc/$pid/environ" 2>/dev/null; then
            echo "Stopping orphan VLLM::EngineCore pid=$pid port=$port"
            kill -KILL "$pid" 2>/dev/null || true
        fi
    done < <(pgrep -f '^VLLM::EngineCore' || true)
    rm -f "$file"
}

stop_all() {
    local pid i
    if [[ -s $run/nginx.pid ]]; then
        read -r pid < "$run/nginx.pid"
        if [[ $pid =~ ^[1-9][0-9]+$ ]] && grep -aq '^nginx: master process' "/proc/$pid/cmdline" 2>/dev/null; then
            kill -TERM "$pid" 2>/dev/null || true
            for ((i=0; i<50; i++)); do
                [[ -e $run/nginx.pid ]] || break
                sleep 0.1
            done
            [[ ! -e $run/nginx.pid ]] || die "NGINX did not stop"
        fi
    fi
    stop_replica "$standby_port" TERM
    stop_replica 8002 TERM
    stop_replica 8001 TERM
    rm -f "$auth" "$run/profile"
}

write_key() {
    # Literal nginx map keys ignore case. Anchor a case-sensitive regex and
    # quote the token so punctuation cannot change what the regex accepts.
    local tmp
    tmp=$(mktemp "$auth.XXXXXX")
    printf '"~^Bearer \\Q%s\\E$" 1;\n' "$AI_API_KEY" > "$tmp"
    mv -f "$tmp" "$auth"
}

start_replica() {
    local gpu=$1 port=$2 nseqs=${3:-$seqs} util=${4:-0.90}
    SUPPORTTRIAGE_PORT=$port CUDA_VISIBLE_DEVICES=$gpu NCCL_CUMEM_HOST_ENABLE=0 \
        setsid nohup vllm serve "$model" --host 127.0.0.1 --port "$port" \
        --enable-lora --lora-modules "trained=$adapter" --max-lora-rank 64 \
        --max-model-len 4096 --max-num-seqs "$nseqs" --gpu-memory-utilization "$util" \
        >> "$results/vllm_$port.log" 2>&1 </dev/null 9>&- &
    echo "$!" > "$run/$port.pid"
    echo "Starting GPU $gpu on 127.0.0.1:$port (max-num-seqs=$nseqs, gpu-memory-utilization=$util)"
}

# Read-only: active profile, upstreams of the active NGINX config, live replicas.
status() {
    local profile="none" config="" ups="" f port pid gpu role state
    [[ -s $run/profile ]] && read -r profile config < "$run/profile"
    if [[ -n $config && -r $results/$config ]]; then
        ups=$(grep -oE 'server[[:space:]]+127\.0\.0\.1:[0-9]+' "$results/$config" | awk '{print $2}' | paste -sd' ' -)
    fi
    echo "profile: $profile${config:+ ($config)}"
    echo "upstreams: ${ups:-none}"
    state=down
    if [[ -s $run/nginx.pid ]]; then
        read -r pid < "$run/nginx.pid"
        kill -0 "$pid" 2>/dev/null && state="up pid=$pid"
    fi
    echo "nginx :8080: $state"
    for f in "$run"/[0-9]*.pid; do
        [[ -e $f ]] || continue
        port=$(basename "$f" .pid)
        read -r pid < "$f"
        gpu=$(tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | sed -n 's/^CUDA_VISIBLE_DEVICES=//p')
        if [[ " $ups " == *" 127.0.0.1:$port "* ]]; then role=upstream
        elif [[ $port == "$standby_port" ]]; then role=standby
        else role=unused; fi
        state=down
        kill -0 "$pid" 2>/dev/null && state=up
        echo "replica port=$port gpu=${gpu:-?} pid=$pid role=$role $state"
    done
}

models_ready() {
    curl --noproxy '*' -fs --max-time 3 "$@" | python3 -c '
import json, sys
try:
    ids = {item["id"] for item in json.load(sys.stdin)["data"]}
except (ValueError, KeyError, TypeError):
    sys.exit(1)
sys.exit(not {sys.argv[1], "trained"}.issubset(ids))
' "$model"
}

wait_ready() {
    local port pid ready deadline=$((SECONDS + 1200))
    while (( SECONDS < deadline )); do
        ready=1
        for port in "$@"; do
            read -r pid < "$run/$port.pid"
            kill -0 "$pid" 2>/dev/null || die "vLLM exited. Check $results/vllm_$port.log"
            models_ready "http://127.0.0.1:$port/v1/models" || ready=0
        done
        if (( ready )); then return; fi
        sleep 2
    done
    die "Timed out waiting for $model and trained"
}

case "${1:-}" in
    start)
        [[ $# == 2 ]] || usage
        case "$2" in
            c1) seqs=1;   ports=(8001);      config=nginx_c1.conf ;;
            c2) seqs=256; ports=(8001);      config=nginx_c2.conf ;;
            c3) seqs=256; ports=(8001 8002); config=nginx.conf ;;
            *) usage ;;
        esac ;;
    stop|kill-gpu1|status) [[ $# == 1 ]] || usage ;;
    *) usage ;;
esac
[[ $1 == status ]] && { status; exit 0; }

mkdir -p "$run"
exec 9>"$run/lock"
flock -n 9 || die "Another cluster command is running"
case "$1" in
    stop) stop_all; exit 0 ;;
    kill-gpu1) stop_replica 8002 KILL; exit 0 ;;
esac

for tool in nginx vllm setsid curl python3 pgrep; do
    command -v "$tool" >/dev/null || die "Missing $tool"
done
[[ -r "$adapter/adapter_config.json" ]] || die "Set ADAPTER_DIR to the unpacked LoRA directory"
[[ ${AI_API_KEY:-} =~ ^[A-Za-z0-9._~+/-]+=*$ ]] || die "Export AI_API_KEY (Bearer token) first"
mkdir -p "$results" /etc/nginx
ulimit -n 65536 2>/dev/null || true
stop_all
trap stop_all EXIT
trap 'exit 1' INT TERM
write_key
# Keep credentials out of worker environments, arguments and evidence.
export -n AI_API_KEY
unset VLLM_API_KEY
cp "$here/$config" "$results/$config"
nginx -t -c "$results/$config" 9>&-
start_replica 0 8001
if [[ $2 == c3 ]]; then
    start_replica 1 8002
elif [[ $standby != 0 ]]; then
    start_replica 1 "$standby_port" 8 "$standby_util"   # standby: not in any upstream
    ports+=("$standby_port")
fi
wait_ready "${ports[@]}"
grep -q "127.0.0.1:$standby_port" "$results/$config" && die "Standby port $standby_port must not be an NGINX upstream"
nginx -c "$results/$config" 9>&-
echo "$2 $config" > "$run/profile"
url=http://127.0.0.1:8080/v1/models
# No unauthenticated probe here: a 401 is logged with $upstream_addr "-", which K8 may flag.
printf 'Authorization: Bearer %s\n' "$AI_API_KEY" | models_ready -H @- "$url" || die "NGINX model check failed"
trap - EXIT INT TERM
echo "$2 ready on :8080. Baseline=$model LoRA=trained"
