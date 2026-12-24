#!/bin/sh
# the spec's %install copies the app with cp, which drops the setuid bit Chromium's sandbox helper needs
chmod 4755 /usr/lib/capy/chrome-sandbox
