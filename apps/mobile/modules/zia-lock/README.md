# The lock of the family chat

`rust/` holds the lock: OpenMLS (RFC 9420) and a database with the keys and the messages this phone opened. `android/` builds
it with cargo and hands questions over, one JSON text in and one out (`enum Ask` in `rust/src/lib.rs`).

- Try it: `cd rust && cargo test --release`.
- Building the app needs [rustup](https://rustup.rs); it fetches the right Rust by itself. EAS: `eas-build-pre-install` in `apps/mobile/package.json`.
- Never write our own cryptography here, and never log a question or an answer.
