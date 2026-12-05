#!/bin/zsh
# Verify the running service and the data plane. Exit code 1 on any failed check.
set -uo pipefail
BASE="${1:-http://127.0.0.1:8765}"
PASS=0; FAIL=0
check() {
  local name="$1" expr="$2"
  if [[ "$expr" == "1" ]]; then printf '  \033[32m✓\033[0m %s\n' "$name"; PASS=$((PASS+1));
  else printf '  \033[31m✗\033[0m %s\n' "$name"; FAIL=$((FAIL+1)); fi
}
code() { /usr/bin/curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$BASE$1"; }
json() { /usr/bin/curl -s --max-time 8 "$BASE$1"; }

echo "WealthOS verification against $BASE"
check "health 200" "$([[ $(code /api/health) == 200 ]] && echo 1 || echo 0)"
check "status 200" "$([[ $(code /api/status) == 200 ]] && echo 1 || echo 0)"
check "today 200" "$([[ $(code /api/today) == 200 ]] && echo 1 || echo 0)"
check "market 200" "$([[ $(code /api/market) == 200 ]] && echo 1 || echo 0)"
check "sources 200" "$([[ $(code /api/sources) == 200 ]] && echo 1 || echo 0)"
check "static index 200" "$([[ $(code /) == 200 ]] && echo 1 || echo 0)"
check "CSP header" "$([[ $(/usr/bin/curl -sI --max-time 8 "$BASE/" | tr -d '\r' | grep -ci 'content-security-policy: default-src') -ge 1 ]] && echo 1 || echo 0)"
check "host guard (evil host 403)" "$([[ $(/usr/bin/curl -s -o /dev/null -w '%{http_code}' --max-time 8 -H 'Host: evil.example' "$BASE/api/health") == 403 ]] && echo 1 || echo 0)"
check "origin guard (cross-site POST 403)" "$([[ $(/usr/bin/curl -s -o /dev/null -w '%{http_code}' --max-time 8 -X POST -H 'Origin: https://evil.example' -H 'Content-Type: application/json' -d '{}' "$BASE/api/backup") == 403 ]] && echo 1 || echo 0)"

STATUS=$(json /api/status)
EVENTS=$(echo "$STATUS" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["counts"]["events"])' 2>/dev/null || echo 0)
REPORTS=$(echo "$STATUS" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["counts"]["reports"])' 2>/dev/null || echo 0)
QUOTES=$(echo "$STATUS" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["counts"]["quotes"])' 2>/dev/null || echo 0)
MACRO=$(echo "$STATUS" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["counts"]["macro"])' 2>/dev/null || echo 0)
FILINGS=$(echo "$STATUS" | /usr/bin/python3 -c 'import json,sys;print(json.load(sys.stdin)["counts"]["filings"])' 2>/dev/null || echo 0)
check "events collected ($EVENTS)" "$([[ $EVENTS -gt 0 ]] && echo 1 || echo 0)"
check "reports generated ($REPORTS)" "$([[ $REPORTS -gt 0 ]] && echo 1 || echo 0)"
check "quotes captured ($QUOTES)" "$([[ $QUOTES -gt 0 ]] && echo 1 || echo 0)"
check "macro observations ($MACRO)" "$([[ $MACRO -gt 0 ]] && echo 1 || echo 0)"
check "SEC filings stored ($FILINGS)" "$([[ $FILINGS -gt 0 ]] && echo 1 || echo 0)"
check "search endpoint" "$([[ $(code '/api/search?q=chip') == 200 ]] && echo 1 || echo 0)"
check "settings endpoint" "$([[ $(code /api/settings) == 200 ]] && echo 1 || echo 0)"
check "quotes library 1100+" "$([[ $(json /api/curated/quotes | /usr/bin/python3 -c 'import json,sys;print(len(json.load(sys.stdin)))' 2>/dev/null || echo 0) -ge 1100 ]] && echo 1 || echo 0)"
check "reading matrix 67" "$([[ $(json /api/reading-matrix | /usr/bin/python3 -c 'import json,sys;print(sum(len(v) for v in json.load(sys.stdin).values()))' 2>/dev/null || echo 0) -ge 60 ]] && echo 1 || echo 0)"

echo
echo "通过 $PASS 项，失败 $FAIL 项"
[[ $FAIL -eq 0 ]]
