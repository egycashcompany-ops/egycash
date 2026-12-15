# The virus scanner behind the files service (Security Architecture §3), as a Railway service.
#
# The official image, with two lines of its clamd.conf changed and nothing else:
#
#   · TCPAddr ::   — Railway's private network is IPv6-only. The image ships clamd listening on
#     0.0.0.0, which is unreachable at `clamav.railway.internal`; `::` is dual-stack on Linux and
#     answers both. (Same lesson as `?family=0` on REDIS_URL and the OCR sidecar binding `::`.)
#   · StreamMaxLength — clamd refuses a stream larger than this with "INSTREAM size limit
#     exceeded", and the api then holds the file at `pending` forever. It must be at least
#     MAX_UPLOAD_MB (25 by default) AND the largest file ECMS builds for itself: a security-check
#     batch's PDF and ZIP, PACKAGE_FILE_MAX_BYTES in evaluation-batch.files.ts, 500 MB.
#
# No ENTRYPOINT/CMD of our own: the image's init starts freshclam (signature updates, hourly) and
# clamd, and the Railway service sets no start command so that stays in charge. Mount a volume at
# /var/lib/clamav or the ~300 MB signature database downloads again on every deploy. The service's
# settings: docs/09-guides/railway-deployment.md §7.
FROM clamav/clamav:stable

# Drop whatever the image says for the two keys (set or commented) and state them once at the
# end, so this holds whichever way the shipped file spells them. The final greps fail the IMAGE
# BUILD if the file is not the live clamd config — loud at build time, not silent at 02:00.
RUN sed -i -e '/^#\?TCPAddr /d' -e '/^#\?StreamMaxLength /d' /etc/clamav/clamd.conf \
    && printf 'TCPAddr ::\nStreamMaxLength 500M\n' >> /etc/clamav/clamd.conf \
    && grep -q '^TCPSocket ' /etc/clamav/clamd.conf \
    && grep -q '^TCPAddr ::$' /etc/clamav/clamd.conf \
    && grep -q '^StreamMaxLength 500M$' /etc/clamav/clamd.conf

EXPOSE 3310
