# Tools to package the Windows build on Linux without sudo: NSIS (installer), ImageMagick
# (icon.png -> drishti.ico) and zip (portable zip). packaging/build.sh builds and uses it.
FROM debian:bookworm-slim
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nsis imagemagick zip \
    && rm -rf /var/lib/apt/lists/*
