#!/bin/sh
curl -s -o /dev/null -m 2 http://localhost:8765/index.html || (cd /home/claude/racing/dist && setsid nohup python3 -m http.server 8765 >/dev/null 2>&1 &) ; sleep 1
