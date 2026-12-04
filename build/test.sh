#!/bin/sh
# Bundles the tests with esbuild (packages stay external) and runs them with node's test runner.
set -e
cd "$(dirname "$0")"
node pack.mjs > /dev/null
../node_modules/.bin/esbuild test/mock.test.ts --bundle --platform=node --format=esm --packages=external --outfile=test/.out/mock.test.mjs --log-level=warning
cp -R test/fixture test/.out/
node --test test/.out/mock.test.mjs
