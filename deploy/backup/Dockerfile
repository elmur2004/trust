FROM alpine:3.20
RUN apk add --no-cache postgresql17-client restic bash tzdata dcron coreutils diffutils
COPY backup.sh /usr/local/bin/backup.sh
COPY verify.sh /usr/local/bin/verify.sh
COPY sanity.sql manifest.sql /usr/local/share/trust/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/verify.sh \
 && printf '%s\n' \
      "0 1 * * * /usr/local/bin/backup.sh >> /proc/1/fd/1 2>&1" \
      "0 2 * * 5 /usr/local/bin/verify.sh >> /proc/1/fd/1 2>&1" > /etc/crontabs/root
CMD ["crond", "-f", "-l", "2"]
