#!/bin/sh
# usage: upload.sh <file> <content-type> <signed-url>
f="$1"; t="$2"; u="$3"; n=$(basename "$f"); s=$(stat -f%z "$f")
curl -s -o /dev/null -w '%{http_code}\n' -X PUT --data-binary @"$f" -H "content-type: $t" -H "cache-control: public, max-age=31536000" -H "x-goog-content-length-range: $s,$s" -H "Content-Disposition: attachment; filename=\"$n\"" "$u"
