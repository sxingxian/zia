//! What a person takes along: from phone to phone, or in a backup of their own. Rows and files one after the other, packed
//! small, then locked in pieces (STREAM over ChaCha20-Poly1305), so that none can be changed, left out or put elsewhere
use crate::{fault, Fault, Or, B64};
use aead_stream::{DecryptorBE32, EncryptorBE32};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use chacha20poly1305::{ChaCha20Poly1305, KeyInit};
use flate2::{read::DeflateDecoder, write::DeflateEncoder, Compression};
use serde_json::Value;
use std::{fs::File, io::{self, BufReader, BufWriter, Read, Write}};

const MARK: &[u8; 5] = b"ZIA1\n";
const PIECE: usize = 64 * 1024;
const TAG: usize = 16;
const ROW: usize = 1_000_000;
pub type Head = ([u8; 16], [u8; 7]); // the salt of the password, and what makes each archive another one

/// Slow on purpose: whoever finds a backup has to try passwords one by one
pub fn slow(secret: &[u8], salt: &[u8]) -> Or<[u8; 32]> {
    let mut out = [0; 32];
    let how = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| Fault(e.to_string()))?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, how).hash_password_into(secret, salt, &mut out).map_err(|e| Fault(e.to_string()))?;
    Ok(out)
}
fn broken<E: std::fmt::Debug>(_: E) -> io::Error { io::Error::new(io::ErrorKind::InvalidData, "broken") }

struct Seal { to: BufWriter<File>, with: Option<EncryptorBE32<ChaCha20Poly1305>>, held: Vec<u8> }
impl Write for Seal {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        self.held.extend_from_slice(b);
        while self.held.len() > PIECE { // the last piece is marked as such, so one stays here until the end
            let rest = self.held.split_off(PIECE);
            let piece = self.with.as_mut().ok_or_else(|| broken(()))?.encrypt_next(self.held.as_slice()).map_err(broken)?;
            self.to.write_all(&piece)?;
            self.held = rest;
        }
        Ok(b.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}
pub struct Pen(DeflateEncoder<Seal>);
impl Pen {
    pub fn new(path: &str, key: &[u8; 32], (salt, nonce): Head) -> Or<Pen> {
        let mut to = BufWriter::new(File::create(path)?);
        to.write_all(MARK)?; to.write_all(&salt)?; to.write_all(&nonce)?;
        let with = EncryptorBE32::from_aead(ChaCha20Poly1305::new(&(*key).into()), &nonce.into());
        Ok(Pen(DeflateEncoder::new(Seal { to, with: Some(with), held: vec![] }, Compression::fast())))
    }
    pub fn row(&mut self, v: &Value) -> Or<()> {
        let b = serde_json::to_vec(v)?;
        self.0.write_all(&(b.len() as u32).to_be_bytes())?;
        Ok(self.0.write_all(&b)?)
    }
    pub fn file(&mut self, name: &str, from: &str) -> Or<()> {
        let f = File::open(from)?;
        let n = f.metadata()?.len();
        self.row(&serde_json::json!({ "file": name, "bytes": n }))?;
        if io::copy(&mut f.take(n), &mut self.0)? != n { return fault("changed") }
        Ok(())
    }
    pub fn done(mut self) -> Or<u64> {
        self.0.write_all(&0u32.to_be_bytes())?;
        let mut s = self.0.finish()?;
        let Some(with) = s.with.take() else { return fault("done") };
        let last = with.encrypt_last(s.held.as_slice()).map_err(|_| Fault("broken".into()))?;
        s.to.write_all(&last)?;
        let f = s.to.into_inner().map_err(|e| Fault(e.to_string()))?;
        f.sync_all()?;
        Ok(f.metadata()?.len())
    }
}

struct Open { from: BufReader<File>, with: Option<DecryptorBE32<ChaCha20Poly1305>>, next: Vec<u8>, held: io::Cursor<Vec<u8>> }
impl Open {
    fn piece(&mut self) -> io::Result<Vec<u8>> { let mut b = Vec::with_capacity(PIECE + TAG); (&mut self.from).take((PIECE + TAG) as u64).read_to_end(&mut b)?; Ok(b) }
}
impl Read for Open {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        loop {
            let n = self.held.read(out)?;
            if n > 0 || out.is_empty() || self.with.is_none() { return Ok(n) }
            let after = self.piece()?;
            let now = std::mem::replace(&mut self.next, after);
            let plain = if self.next.is_empty() { self.with.take().ok_or_else(|| broken(()))?.decrypt_last(now.as_slice()) } else { self.with.as_mut().ok_or_else(|| broken(()))?.decrypt_next(now.as_slice()) };
            self.held = io::Cursor::new(plain.map_err(broken)?);
        }
    }
}
pub enum Secret<'a> { Key(&'a str), Password(&'a str) }
pub struct Reader(DeflateDecoder<Open>);
impl Reader {
    /// Also gives what the next backup needs to go on with the same password
    pub fn new(path: &str, with: Secret) -> Or<(Reader, [u8; 32], [u8; 16])> {
        let mut from = BufReader::new(File::open(path)?);
        let (mut mark, mut salt, mut nonce) = ([0; 5], [0; 16], [0; 7]);
        if from.read_exact(&mut mark).is_err() || &mark != MARK { return fault("no archive") }
        from.read_exact(&mut salt)?; from.read_exact(&mut nonce)?;
        let (key, wrong) = match with {
            Secret::Key(k) => (B64.decode(k)?.try_into().map_err(|_| Fault("key".into()))?, "broken"),
            Secret::Password(p) => (slow(p.as_bytes(), &salt)?, "password"),
        };
        let with = DecryptorBE32::from_aead(ChaCha20Poly1305::new(&key.into()), &nonce.into());
        let mut o = Open { from, with: Some(with), next: vec![], held: io::Cursor::new(vec![]) };
        o.next = o.piece()?;
        let mut first = [0; 1];
        match o.read(&mut first) { Ok(1) => o.held.set_position(0), _ => return fault(wrong) }
        Ok((Reader(DeflateDecoder::new(o)), key, salt))
    }
    pub fn row(&mut self) -> Or<Option<Value>> {
        let mut n = [0; 4];
        self.0.read_exact(&mut n)?;
        let n = u32::from_be_bytes(n) as usize;
        if n == 0 { return Ok(None) }
        if n > ROW { return fault("broken") }
        let mut b = vec![0; n];
        self.0.read_exact(&mut b)?;
        Ok(Some(serde_json::from_slice(&b)?))
    }
    pub fn file(&mut self, n: u64, to: Option<&str>) -> Or<()> {
        let mut part = (&mut self.0).take(n);
        let got = match to { Some(p) => io::copy(&mut part, &mut File::create(p)?)?, None => io::copy(&mut part, &mut io::sink())? };
        if got == n { Ok(()) } else { fault("broken") }
    }
}
