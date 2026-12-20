FROM alpine:3.21

ARG TARGETARCH=amd64
ARG PB_VERSION=0.40.6

RUN apk add --no-cache ca-certificates unzip wget \
    && wget -qO /tmp/pocketbase.zip \
        "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${TARGETARCH}.zip" \
    && unzip -o /tmp/pocketbase.zip pocketbase -d /usr/local/bin \
    && chmod +x /usr/local/bin/pocketbase \
    && rm -rf /tmp/pocketbase.zip \
    && apk del unzip

WORKDIR /pb

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
# Normalize CRLF line endings so Windows checkouts never break Linux container boot.
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh \
    && chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 8090

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8090/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
