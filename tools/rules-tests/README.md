# Zenvora Loop: Firestore rules tests

Runs `firestore.rules` in the local Firestore emulator and checks what is allowed and what is refused.
Nothing touches the real Firebase project (`demo-` projects are offline only).

## Needs
- Java 11 or newer: `java -version`
- Node 18 or newer: `node -v`
- Internet the first time (npm packages and the emulator download)

## Run
From the repo root (first run needs Java 11+ and internet to download the emulator, about 60 MB):

```sh
python3 build.py        # regenerates firestore.rules
cd tools/rules-tests && npm install && npx -y firebase-tools@13 emulators:exec --only firestore --project demo-zenvora "node test.mjs"
```

`firebase-tools@13` is deliberate: newer versions refuse Java 11 (14 and 15 expect Java 21, 16 expects Java 25 and Node 22).

From anywhere else, give the rules file: `... "node test.mjs /path/to/zenVora-loop/firestore.rules"`

## Result
`.` pass, `F` fail, `k` known issue. A summary per area follows, then each failure with what was expected.
Exit code 0 means everything passed.

A failure means either the rules refuse something the app needs (expected ALLOWED) or allow something they
should not (expected DENIED). The error text names the rule line. A mistake in a test itself is also possible.

Not covered: composite indexes (the emulator does not require them).
