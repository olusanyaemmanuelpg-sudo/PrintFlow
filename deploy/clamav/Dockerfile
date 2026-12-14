FROM clamav/clamav:1.5

ENV CLAMD_CONF_TCPAddr=0.0.0.0 \
    CLAMD_CONF_StreamMaxLength=30M \
    CLAMD_CONF_MaxFileSize=30M

EXPOSE 3310

HEALTHCHECK --interval=30s --timeout=10s --start-period=5m --retries=3 \
  CMD ["clamdscan", "--ping=1"]
