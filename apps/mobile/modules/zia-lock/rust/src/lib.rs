//! The lock of the family chat. OpenMLS (RFC 9420) does all of the locking; this keeps its state and what was opened in
//! one database on the phone, so that a key and the message it opened never get out of step: both are written, or neither.
//!
//! One group for each family, one member for each phone. A phone lets itself in with an external commit, so nobody needs
//! to be awake; our server says whose phone it is and passes changes on in one order. The phone sees who came and went.
//! `turn` is the place in that order of the last change this phone knows: the room takes a change or a message only from
//! a phone that knows the last one. A change of ours counts once it comes back from the room, never before.
use chacha20poly1305::{aead::AeadInOut, ChaCha20Poly1305};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hmac::{Hmac, KeyInit, Mac};
use openmls::prelude::{tls_codec::{Deserialize as _, Serialize as _}, *};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::RustCrypto;
use openmls_sqlite_storage::{Codec, SqliteStorageProvider};
use openmls_traits::{random::OpenMlsRand, OpenMlsProvider};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs::{self, File}, io::{Read, Seek, SeekFrom, Write}};

const SUITE: Ciphersuite = Ciphersuite::MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519;
const PADDING: usize = 128; // so that the length says less

#[derive(Debug)]
pub struct Fault(String);
impl<E: std::error::Error> From<E> for Fault {
    fn from(e: E) -> Self { Fault(format!("{e:?}")) }
}
fn fault<T>(why: &str) -> Result<T, Fault> { Err(Fault(why.into())) }
type Or<T> = Result<T, Fault>;

#[derive(Default)]
struct Json;
impl Codec for Json {
    type Error = serde_json::Error;
    fn to_vec<T: Serialize>(v: &T) -> Result<Vec<u8>, Self::Error> { serde_json::to_vec(v) }
    fn from_slice<T: DeserializeOwned>(b: &[u8]) -> Result<T, Self::Error> { serde_json::from_slice(b) }
}
struct Kit<'a> { crypto: &'a RustCrypto, store: SqliteStorageProvider<Json, &'a Connection> }
impl<'a> OpenMlsProvider for Kit<'a> {
    type CryptoProvider = RustCrypto;
    type RandProvider = RustCrypto;
    type StorageProvider = SqliteStorageProvider<Json, &'a Connection>;
    fn storage(&self) -> &Self::StorageProvider { &self.store }
    fn crypto(&self) -> &RustCrypto { self.crypto }
    fn rand(&self) -> &RustCrypto { self.crypto }
}

pub struct Lock { db: Connection, crypto: RustCrypto }

/// A row of the family's room. `s`: what is locked, `c`: the promise that proves a report, `phone`: whose change it is
#[derive(Deserialize)]
struct Row { id: String, kind: String, by: String, at: i64, rev: i64, #[serde(default)] s: Option<String>, #[serde(default)] c: Option<String>, #[serde(default)] phone: Option<String> }
/// What is inside. `d` stays letter for letter as it was written, because `c` is made from it
#[derive(Serialize, Deserialize)]
struct Inside { k: String, d: String }

#[derive(Deserialize)]
struct Along { name: String, path: String }

#[derive(Serialize, Deserialize, PartialEq, Clone)]
struct Phone { user: String, phone: String }

#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
enum Ask {
    /// Whose phone this is. Another person than before starts with nothing
    Me { user: String },
    /// The first phone of a family makes the group
    Start { space: String },
    /// Any other lets itself in, by what the room keeps for that (`info`)
    Join { space: String, info: String },
    /// Takes out every phone that our server does not name, or without a list only renews the keys
    Tidy { space: String, #[serde(default)] stay: Option<Vec<Phone>> },
    /// The room did not take our change
    Undo { space: String },
    Seal { space: String, id: String, kind: String, data: String },
    /// Rows of the room in their order
    Hear { space: String, rows: Vec<Row> },
    /// Messages before that one, and everything else that was locked and hangs on them
    Said { space: String, before: i64, n: i64 },
    /// What proves a message to our server when someone reports it
    Proof { space: String, id: String },
    Phones { space: String },
    /// Messages from before that moment go, and all from people who are not in the family any more. Without both: everything
    Drop { space: String, #[serde(default)] before: Option<i64>, #[serde(default)] people: Option<Vec<String>> },
    /// The password of this person's backup. Only what is made from it stays here, for the next ones
    Password { password: String },
    /// Everything this person can read, into one file: with a key for another phone, or locked with the password of the backup.
    /// user: whose backup it must be. files: photos and files that go along, by the name the app gives them
    Save { to: String, #[serde(default)] user: Option<String>, #[serde(default)] space: Option<String>, #[serde(default)] key: Option<String>, #[serde(default)] files: Vec<Along> },
    /// The way back, first into a place of its own. Files go into the folder `into`, or are left out
    Load { from: String, #[serde(default)] key: Option<String>, #[serde(default)] password: Option<String>, #[serde(default)] into: Option<String> },
    /// Of what was brought, only what our server still has for this person, word for word as it was sent: it was promised (`c`)
    Merge { space: String, stamps: Vec<Row> },
    /// All of it was looked at
    Loaded {},
    /// What both phones show, so that nobody else can be given the chat: of a phone that is in the lock
    Code { space: String, phone: String },
    /// This person signs out: nothing of theirs stays
    Forget {},
    /// Locks a photo or a piece of a file for the way to another phone. The same one always comes out the same, so that any
    /// phone that has it can hand it on. `n`: which one of this key, never the same for two different ones
    Pack { from: String, #[serde(default)] to: Option<String>, key: String, n: u32, #[serde(default)] at: u64, #[serde(default)] most: Option<u64> },
    /// The way back, into `to` from there on. It fails when it is not the very same
    Unpack { from: String, to: String, key: String, n: u32, #[serde(default)] at: u64 },
}

pub fn promise(k: &[u8], id: &str, kind: &str, by: &str, data: &str) -> Vec<u8> {
    let mut m = Hmac::<Sha256>::new_from_slice(k).expect("any length");
    for part in [id, kind, by, data] { m.update(&(part.len() as u32).to_be_bytes()); m.update(part.as_bytes()); }
    m.finalize().into_bytes().to_vec()
}
fn cipher(key: &str) -> Or<ChaCha20Poly1305> { Ok(ChaCha20Poly1305::new_from_slice(&B64.decode(key)?).map_err(|_| Fault("key".into()))?) }
fn nonce(n: u32) -> [u8; 12] { let mut b = [0; 12]; b[8..].copy_from_slice(&n.to_be_bytes()); b }
fn aad(id: &str, kind: &str) -> Vec<u8> { format!("{kind} {id}").into_bytes() }
fn who(c: &Credential) -> Option<Phone> {
    let text = String::from_utf8(BasicCredential::try_from(c.clone()).ok()?.identity().to_vec()).ok()?;
    text.split_once(' ').map(|(u, p)| Phone { user: u.into(), phone: p.into() })
}
fn join_config() -> MlsGroupJoinConfig {
    MlsGroupJoinConfig::builder().padding_size(PADDING).use_ratchet_tree_extension(true).wire_format_policy(PURE_PLAINTEXT_WIRE_FORMAT_POLICY)
        .sender_ratchet_configuration(SenderRatchetConfiguration::new(0, 20_000)).build()
}

impl Lock {
    pub fn open(path: &str) -> Or<Lock> {
        let mut db = Connection::open(path)?;
        db.execute_batch("pragma journal_mode = wal; pragma synchronous = full; pragma secure_delete = on; pragma foreign_keys = off;")?;
        SqliteStorageProvider::<Json, &mut Connection>::new(&mut db).run_migrations()?;
        db.execute_batch(
            "create table if not exists me (one integer primary key check (one = 1), user text not null, phone text not null, key blob not null);
             create table if not exists said (space text, id text, kind text not null, by text not null, at integer not null, rev integer not null, data text not null, k text not null, primary key (space, id)) without rowid;
             create index if not exists said_rev on said (space, kind, rev);
             create table if not exists mine (space text, c text, id text not null, data text not null, k text not null, primary key (space, c)) without rowid;
             create table if not exists brought (space text, id text, kind text not null, by text not null, data text not null, k text not null, primary key (space, id)) without rowid;
             create table if not exists backup (one integer primary key check (one = 1), salt blob not null, key blob not null);
             create table if not exists groups (space text primary key, turn integer, began integer, trying text) without rowid;",
        )?;
        Ok(Lock { db, crypto: RustCrypto::default() })
    }

    /// One question in, one answer out, and either all of it is kept or nothing
    pub fn call(&mut self, question: &str) -> String {
        let out = serde_json::from_str::<Ask>(question).map_err(Fault::from).and_then(|ask| {
            let tx = self.db.unchecked_transaction()?;
            let r = Work { db: &tx, kit: Kit { crypto: &self.crypto, store: SqliteStorageProvider::new(&tx) } }.go(ask)?;
            tx.commit()?;
            Ok(r)
        });
        out.unwrap_or_else(|Fault(why)| json!({ "fault": why })).to_string()
    }
}

struct Work<'a> { db: &'a Connection, kit: Kit<'a> }
struct Me { user: String, phone: String, signer: SignatureKeyPair, card: CredentialWithKey }

impl Work<'_> {
    fn go(&self, ask: Ask) -> Or<Value> {
        match ask {
            Ask::Me { user } => self.set_me(&user),
            Ask::Start { space } => {
                let me = self.me()?;
                self.forget_group(&space)?;
                let config = MlsGroupCreateConfig::builder().ciphersuite(SUITE).padding_size(PADDING).use_ratchet_tree_extension(true)
                    .wire_format_policy(PURE_PLAINTEXT_WIRE_FORMAT_POLICY).sender_ratchet_configuration(SenderRatchetConfiguration::new(0, 20_000)).build();
                let g = MlsGroup::new_with_group_id(&self.kit, &me.signer, &config, GroupId::from_slice(space.as_bytes()), me.card.clone())?;
                let s = B64.encode(self.kit.rand().random_array::<16>()?); // only a mark: for the others the old group ends here
                self.trying(&space, &s)?;
                Ok(json!({ "s": s, "info": self.info(&g, &me)? }))
            }
            Ask::Join { space, info } => {
                let me = self.me()?;
                self.forget_group(&space)?;
                let MlsMessageBodyIn::GroupInfo(info) = MlsMessageIn::tls_deserialize_exact(B64.decode(info)?)?.extract() else { return fault("not a group") };
                if info.group_id().as_slice() != space.as_bytes() { return fault("another family") }
                let (g, bundle) = MlsGroup::external_commit_builder().with_config(join_config()).skip_lifetime_validation().build_group(&self.kit, info, me.card.clone())?
                    .load_psks(self.kit.storage())?.build(self.kit.rand(), self.kit.crypto(), &me.signer, |_| true)?.finalize(&self.kit)?;
                let s = B64.encode(bundle.into_commit().tls_serialize_detached()?);
                self.trying(&space, &s)?;
                Ok(json!({ "s": s, "info": self.info(&g, &me)? }))
            }
            Ask::Tidy { space, stay } => {
                let me = self.me()?;
                let (mut g, turn) = self.group(&space)?;
                g.clear_pending_commit(self.kit.storage())?;
                let out: Vec<_> = g.members().filter(|m| m.index != g.own_leaf_index() && stay.as_ref().is_some_and(|all| who(&m.credential).is_none_or(|p| !all.contains(&p)))).map(|m| m.index).collect();
                let bundle = g.commit_builder().force_self_update(true).propose_removals(out).load_psks(self.kit.storage())?.create_group_info(true).use_ratchet_tree_extension(true)
                    .build(self.kit.rand(), self.kit.crypto(), &me.signer, |_| true)?.stage_commit(&self.kit)?;
                let (commit, _, info) = bundle.into_messages();
                let Some(info) = info else { return fault("no info") };
                let s = B64.encode(commit.tls_serialize_detached()?);
                self.trying(&space, &s)?;
                Ok(json!({ "s": s, "info": B64.encode(info.tls_serialize_detached()?), "turn": turn }))
            }
            Ask::Undo { space } => {
                match self.group(&space) {
                    Ok((mut g, _)) => { g.clear_pending_commit(self.kit.storage())?; self.db.execute("update groups set trying = null where space = ?", [&space])?; }
                    _ => self.forget_group(&space)?,
                }
                Ok(json!({}))
            }
            Ask::Seal { space, id, kind, data } => {
                let me = self.me()?;
                let (mut g, turn) = self.group(&space)?;
                if g.pending_commit().is_some() { return fault("busy") }
                let key: [u8; 32] = self.kit.rand().random_array()?;
                let (k, c) = (B64.encode(key), B64.encode(promise(&key, &id, &kind, &me.user, &data)));
                g.set_aad(aad(&id, &kind));
                let inside = Inside { k: k.clone(), d: data.clone() };
                let s = g.create_message(&self.kit, &me.signer, &serde_json::to_vec(&inside)?)?;
                self.db.execute("insert or replace into mine values (?, ?, ?, ?, ?)", params![space, c, id, data, k])?;
                Ok(json!({ "s": B64.encode(s.tls_serialize_detached()?), "c": c, "turn": turn }))
            }
            Ask::Hear { space, rows } => self.hear(&space, rows),
            Ask::Said { space, before, n } => {
                let mut msgs = self.said("select id, kind, by, at, rev, data from said where space = ?1 and kind in ('msg', 'phone', 'hand') and rev < ?2 order by rev desc limit ?3", params![space, before, n + 1])?;
                let end = msgs.len() as i64 <= n;
                msgs.truncate(n as usize);
                msgs.reverse();
                let mut all = Vec::new();
                for m in &msgs {
                    let id = m["id"].as_str().unwrap_or_default();
                    all.extend(self.said("select id, kind, by, at, rev, data from said where space = ?1 and id > ?2 and id < ?3", params![space, format!("{id}:"), format!("{id};")])?);
                }
                msgs.extend(all);
                let rev: i64 = self.db.query_row("select max(coalesce((select max(rev) from said where space = ?1), 0), coalesce((select turn from groups where space = ?1), 0))", [&space], |r| r.get(0))?;
                Ok(json!({ "things": msgs, "end": end, "rev": rev })) // rev: the room has nothing for this phone up to there
            }
            Ask::Proof { space, id } => {
                let r = self.db.query_row("select data, k from said where space = ? and id = ? and k <> ''", params![space, id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional()?;
                Ok(r.map_or(Value::Null, |(data, k)| json!({ "data": data, "k": k })))
            }
            Ask::Phones { space } => Ok(match self.group(&space) {
                Ok((g, turn)) => json!({ "phones": phones(&g), "turn": turn, "me": self.me()?.phone }),
                _ => Value::Null,
            }),
            Ask::Drop { space, before, people } => {
                let all = before.is_none() && people.is_none();
                if let Some(people) = people {
                    let known: Vec<String> = self.db.prepare("select distinct by from said where space = ?")?.query_map([&space], |r| r.get(0))?.collect::<Result<_, _>>()?;
                    for by in known.iter().filter(|b| !people.contains(b)) {
                        self.db.execute("delete from said where space = ?1 and kind <> 'msg' and substr(id, 1, 36) in (select id from said where space = ?1 and kind = 'msg' and by = ?2)", params![space, by])?;
                        self.db.execute("delete from said where space = ? and by = ?", params![space, by])?;
                    }
                }
                if let Some(at) = before {
                    self.db.execute("delete from said where space = ?1 and kind <> 'msg' and substr(id, 1, 36) in (select id from said where space = ?1 and kind = 'msg' and at < ?2)", params![space, at])?;
                    self.db.execute("delete from said where space = ? and kind in ('msg', 'phone', 'hand') and at < ?", params![space, at])?;
                }
                if all {
                    self.forget_group(&space)?;
                    for t in ["said", "mine"] { self.db.execute(&format!("delete from {t} where space = ?"), [&space])?; }
                }
                Ok(json!({}))
            }
            Ask::Password { password } => {
                let salt: [u8; 16] = self.kit.rand().random_array()?;
                self.keep_key(&salt, &archive::slow(password.as_bytes(), &salt)?)?;
                Ok(json!({}))
            }
            Ask::Save { to, user, space, key, files } => {
                if user.is_some_and(|u| self.me().map_or(true, |m| m.user != u)) { return fault("someone else") }
                let (salt, key): ([u8; 16], [u8; 32]) = match key {
                    Some(k) => ([0; 16], B64.decode(k)?.try_into().map_err(|_| Fault("key".into()))?),
                    None => match self.db.query_row("select salt, key from backup", [], |r| Ok((r.get(0)?, r.get(1)?))).optional()? { Some(b) => b, None => return fault("no password") },
                };
                let mut pen = archive::Pen::new(&to, &key, (salt, self.kit.rand().random_array()?))?;
                pen.row(&json!({ "user": self.me()?.user, "v": 1 }))?;
                let mut q = self.db.prepare("select space, id, kind, by, data, k from said where k <> '' and kind in ('msg', 'react', 'vote') and (?1 is null or space = ?1)")?;
                let mut rows = q.query([&space])?;
                let mut count = 0;
                while let Some(r) = rows.next()? {
                    let (space, id, kind, by, data, k): (String, String, String, String, String, String) = (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?);
                    if kind == "msg" { count += 1; }
                    pen.row(&json!({ "space": space, "id": id, "kind": kind, "by": by, "data": data, "k": k }))?;
                }
                for f in files { pen.file(&f.name, &f.path)?; }
                Ok(json!({ "bytes": pen.done()?, "messages": count }))
            }
            Ask::Load { from, key, password, into } => {
                self.db.execute("delete from brought", [])?;
                let mut read = archive::Reader::new(&from, match (&key, &password) { (Some(k), _) => archive::Secret::Key(k), (_, Some(p)) => archive::Secret::Password(p), _ => return fault("no key") })?;
                let Some(head) = read.row()? else { return fault("empty") };
                if password.is_some() && head["user"] != self.me()?.user.as_str() { return fault("someone else") }
                let mut files = vec![];
                while let Some(v) = read.row()? {
                    if let Some(name) = v["file"].as_str() {
                        let ok = !name.is_empty() && name.len() < 200 && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) && !name.starts_with('.');
                        let to = into.as_ref().filter(|_| ok).map(|d| format!("{d}/{name}"));
                        read.file(v["bytes"].as_u64().unwrap_or(0), to.as_deref())?;
                        if to.is_some() { files.push(name.to_string()); }
                        continue;
                    }
                    let t = |n: &str| v[n].as_str().unwrap_or_default();
                    self.db.execute("insert or replace into brought values (?, ?, ?, ?, ?, ?)", params![t("space"), t("id"), t("kind"), t("by"), t("data"), t("k")])?;
                }
                let spaces: Vec<Value> = self.db.prepare("select space, count(*) from brought where kind = 'msg' group by space")?.query_map([], |r| Ok(json!({ "space": r.get::<_, String>(0)?, "messages": r.get::<_, i64>(1)? })))?.collect::<Result<_, _>>()?;
                Ok(json!({ "spaces": spaces, "files": files }))
            }
            Ask::Merge { space, stamps } => {
                let mut added = 0;
                for r in stamps {
                    let Some(c) = &r.c else { continue };
                    let Some((kind, by, data, k)) = self.db.query_row("select kind, by, data, k from brought where space = ? and id = ?", params![space, r.id], |q| Ok((q.get::<_, String>(0)?, q.get::<_, String>(1)?, q.get::<_, String>(2)?, q.get::<_, String>(3)?))).optional()? else { continue };
                    if kind != r.kind || by != r.by || &B64.encode(promise(&B64.decode(&k)?, &r.id, &kind, &by, &data)) != c { continue } // changed since, or never said
                    let has: Option<String> = self.db.query_row("select k from said where space = ? and id = ?", params![space, r.id], |q| q.get(0)).optional()?;
                    if has.is_some_and(|k| !k.is_empty()) { continue }
                    self.db.execute("insert or replace into said values (?, ?, ?, ?, ?, ?, ?, ?)", params![space, r.id, kind, by, r.at, r.rev, data, k])?;
                    if kind == "msg" { added += 1; }
                }
                Ok(json!({ "added": added }))
            }
            Ask::Loaded {} => { self.db.execute("delete from brought", [])?; Ok(json!({})) }
            Ask::Code { space, phone } => {
                let (g, _) = self.group(&space)?;
                let Some(m) = g.members().find(|m| who(&m.credential).is_some_and(|p| p.phone == phone)) else { return fault("not in") };
                let mut b = m.signature_key.clone();
                b.extend_from_slice(m.credential.serialized_content());
                let n = u64::from_be_bytes(archive::slow(&b, b"zia: another phone")?[..8].try_into().map_err(|_| Fault("short".into()))?) % 1_000_000_000_000;
                Ok(json!({ "code": format!("{n:012}") }))
            }
            Ask::Forget {} => { self.wipe()?; Ok(json!({})) }
            Ask::Pack { from, to, key, n, at, most } => {
                let mut b = Vec::new();
                let mut f = File::open(from)?;
                f.seek(SeekFrom::Start(at))?;
                f.take(most.unwrap_or(u64::MAX)).read_to_end(&mut b)?;
                cipher(&key)?.encrypt_in_place(&nonce(n).into(), b"", &mut b).map_err(|_| Fault("too long".into()))?;
                if let Some(to) = to { fs::write(to, &b)?; } // without: only its print
                Ok(json!({ "print": Sha256::digest(&b).iter().map(|x| format!("{x:02x}")).collect::<String>() }))
            }
            Ask::Unpack { from, to, key, n, at } => {
                let mut b = fs::read(from)?;
                cipher(&key)?.decrypt_in_place(&nonce(n).into(), b"", &mut b).map_err(|_| Fault("another one".into()))?;
                let mut f = fs::OpenOptions::new().create(true).write(true).truncate(false).open(to)?;
                f.set_len(at)?; // half a piece may lie there, from when Zia was closed
                f.seek(SeekFrom::Start(at))?;
                f.write_all(&b)?;
                Ok(json!({ "bytes": b.len() }))
            }
        }
    }

    // ---------- this phone ----------

    fn set_me(&self, user: &str) -> Or<Value> {
        if user.is_empty() || user.contains(' ') { return fault("no name") }
        if self.db.query_row("select user from me", [], |r| r.get::<_, String>(0)).optional()?.as_deref() != Some(user) {
            self.wipe()?;
            let pair = SignatureKeyPair::new(SUITE.signature_algorithm())?;
            pair.store(self.kit.storage())?;
            let name: [u8; 16] = self.kit.rand().random_array()?;
            let phone: String = name.iter().map(|b| format!("{b:02x}")).collect();
            self.db.execute("insert into me values (1, ?, ?, ?)", params![user, phone, pair.to_public_vec()])?;
        }
        Ok(json!({ "phone": self.me()?.phone }))
    }
    fn keep_key(&self, salt: &[u8; 16], key: &[u8; 32]) -> Or<()> { self.db.execute("insert or replace into backup values (1, ?, ?)", params![salt, key])?; Ok(()) }
    fn wipe(&self) -> Or<()> {
        let spaces: Vec<String> = self.db.prepare("select space from groups")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
        for s in spaces { self.forget_group(&s)?; }
        if let Ok(me) = self.me() { SignatureKeyPair::delete(self.kit.storage(), me.signer.public(), SUITE.signature_algorithm())?; }
        for t in ["said", "mine", "me", "brought", "backup"] { self.db.execute(&format!("delete from {t}"), [])?; }
        Ok(())
    }
    fn me(&self) -> Or<Me> {
        let Some((user, phone, key)) = self.db.query_row("select user, phone, key from me", [], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Vec<u8>>(2)?))).optional()? else { return fault("nobody") };
        let Some(signer) = SignatureKeyPair::read(self.kit.storage(), &key, SUITE.signature_algorithm()) else { return fault("no key") };
        let card = CredentialWithKey { credential: BasicCredential::new(format!("{user} {phone}").into_bytes()).into(), signature_key: key.into() };
        Ok(Me { user, phone, signer, card })
    }

    // ---------- the group ----------

    /// The group, once the room has taken this phone in, and the last change it knows
    fn group(&self, space: &str) -> Or<(MlsGroup, i64)> {
        let turn = self.db.query_row("select turn from groups where space = ?", [space], |r| r.get::<_, Option<i64>>(0)).optional()?.flatten();
        match (MlsGroup::load(self.kit.storage(), &GroupId::from_slice(space.as_bytes()))?, turn) { (Some(g), Some(t)) if g.is_active() => Ok((g, t)), _ => fault("outside") }
    }
    fn forget_group(&self, space: &str) -> Or<()> {
        if let Some(mut g) = MlsGroup::load(self.kit.storage(), &GroupId::from_slice(space.as_bytes()))? { g.delete(self.kit.storage())?; }
        self.db.execute("delete from groups where space = ?", [space])?;
        Ok(())
    }
    fn trying(&self, space: &str, s: &str) -> Or<()> {
        self.db.execute("insert into groups (space, trying) values (?, ?) on conflict (space) do update set trying = excluded.trying", [space, s])?;
        Ok(())
    }
    fn info(&self, g: &MlsGroup, me: &Me) -> Or<String> {
        Ok(B64.encode(g.export_group_info(self.kit.crypto(), &me.signer, true)?.tls_serialize_detached()?))
    }

    // ---------- what comes from the room ----------

    fn hear(&self, space: &str, rows: Vec<Row>) -> Or<Value> {
        let me = self.me()?;
        let mut g = self.group(space).ok().map(|g| g.0);
        let (mut things, mut came, mut went) = (vec![], vec![], vec![]);
        for r in rows {
            if r.kind == "lock" {
                let turn: Option<i64> = self.db.query_row("select turn from groups where space = ?", [space], |q| q.get(0)).optional()?.flatten();
                if turn.is_some_and(|t| r.rev <= t) { continue } // heard twice
                if r.s.is_some() && self.db.query_row("select trying from groups where space = ?", [space], |q| q.get::<_, Option<String>>(0)).optional()?.flatten() == r.s {
                    if let Some(group) = g.as_mut() {
                        let before = phones(group);
                        group.merge_pending_commit(&self.kit)?;
                        news(&before, &phones(group), &mut came, &mut went);
                    }
                    self.db.execute("update groups set turn = ?2, began = coalesce(began, ?2), trying = null where space = ?1", params![space, r.rev])?;
                    if g.is_none() { g = Some(self.group(space)?.0); }
                    continue;
                }
                let Some(group) = g.as_mut() else { continue };
                let before = phones(group);
                match self.change(group, &r) {
                    Ok(()) if group.is_active() => {
                        let after = phones(group);
                        // someone who was here before reads on another phone now: everyone sees that, themselves too, as it could be somebody else
                        for p in after.iter().filter(|p| !before.contains(p) && p.phone != me.phone) {
                            if before.iter().any(|b| b.user == p.user) || self.db.query_row("select 1 from said where space = ? and by = ? limit 1", params![space, p.user], |_| Ok(())).optional()?.is_some() {
                                self.db.execute("insert or replace into said values (?, ?, 'phone', ?, ?, ?, ?, '')", params![space, r.id, p.user, r.at, r.rev, json!({ "phone": p.phone }).to_string()])?;
                                things.push(json!({ "id": r.id, "kind": "phone", "by": p.user, "at": r.at, "rev": r.rev, "data": { "phone": p.phone } }));
                            }
                        }
                        news(&before, &after, &mut came, &mut went);
                        self.db.execute("update groups set turn = ?2, trying = null where space = ?1", params![space, r.rev])?;
                    }
                    _ => { self.forget_group(space)?; g = None; } // taken out, or not what the others have: in again from here
                }
                continue;
            }
            let Some(s) = &r.s else {
                // deleted, or its words are no longer in the room: then what this phone has stays
                if r.c.is_none() { self.db.execute("delete from said where space = ?1 and (id = ?2 or (id > ?2 || ':' and id < ?2 || ';'))", params![space, r.id])?; things.push(json!({ "id": r.id, "kind": r.kind, "by": r.by, "at": r.at, "rev": r.rev, "data": null })); }
                else if let Some(t) = self.said("select id, kind, by, at, rev, data from said where space = ? and id = ?", params![space, r.id])?.pop() { things.push(t); }
                continue;
            };
            let Some(c) = &r.c else { continue };
            let mine: Option<(String, String)> = self.db.query_row("select data, k from mine where space = ? and c = ?", params![space, c], |q| Ok((q.get(0)?, q.get(1)?))).optional()?;
            let known: Option<(String, String)> = self.db.query_row("select data, k from said where space = ? and id = ? and rev = ?", params![space, r.id, r.rev], |q| Ok((q.get(0)?, q.get(1)?))).optional()?;
            let opened = match (mine, known, g.as_mut()) {
                (Some(m), _, _) if r.by == me.user => Some(m),
                (_, Some(k), _) => Some(k),
                (_, _, Some(group)) => self.opened(group, &r, s, c).ok(),
                _ => None,
            };
            let (data, k) = opened.unwrap_or_else(|| ("{\"shut\":true}".into(), String::new())); // sent while this phone was not in
            self.db.execute("insert or replace into said values (?, ?, ?, ?, ?, ?, ?, ?)", params![space, r.id, r.kind, r.by, r.at, r.rev, data, k])?;
            self.db.execute("delete from mine where space = ? and id = ?", params![space, r.id])?;
            things.push(json!({ "id": r.id, "kind": r.kind, "by": r.by, "at": r.at, "rev": r.rev, "data": serde_json::from_str::<Value>(&data)? }));
        }
        let (turn, began) = self.db.query_row("select turn, began from groups where space = ?", [space], |q| Ok((q.get::<_, Option<i64>>(0)?, q.get::<_, Option<i64>>(1)?))).optional()?.unwrap_or_default();
        Ok(json!({ "things": things, "came": came, "went": went, "outside": turn.is_none(), "turn": turn, "began": began, "phones": g.as_ref().map(phones) }))
    }

    /// Someone's phone came in, or phones were taken out. Nothing else counts, and only by whom our server says
    fn change(&self, g: &mut MlsGroup, r: &Row) -> Or<()> {
        let done = self.kit_message(g, r.s.as_deref().unwrap_or_default())?;
        let from = who(done.credential());
        if !from.is_some_and(|p| p.user == r.by && Some(&p.phone) == r.phone.as_ref()) { return fault("someone else") }
        let ProcessedMessageContent::StagedCommitMessage(staged) = done.into_content() else { return fault("not a change") };
        if staged.add_proposals().next().is_some() || staged.psk_proposals().next().is_some() { return fault("not allowed") }
        g.clear_pending_commit(self.kit.storage())?; // ours came too late
        g.merge_staged_commit(&self.kit, *staged)?;
        Ok(())
    }
    fn opened(&self, g: &mut MlsGroup, r: &Row, s: &str, c: &str) -> Or<(String, String)> {
        let done = self.kit_message(g, s)?;
        if done.aad() != aad(&r.id, &r.kind) || who(done.credential()).is_none_or(|p| p.user != r.by) { return fault("not what it says") }
        let ProcessedMessageContent::ApplicationMessage(m) = done.into_content() else { return fault("not a message") };
        let i: Inside = serde_json::from_slice(&m.into_bytes())?;
        // without the right promise it could not be reported, so it does not count
        if B64.encode(promise(&B64.decode(&i.k)?, &r.id, &r.kind, &r.by, &i.d)) != c { return fault("no promise") }
        Ok((i.d, i.k))
    }
    fn kit_message(&self, g: &mut MlsGroup, s: &str) -> Or<ProcessedMessage> {
        Ok(g.process_message(&self.kit, MlsMessageIn::tls_deserialize_exact(B64.decode(s)?)?.try_into_protocol_message()?)?)
    }

    fn said(&self, sql: &str, p: impl rusqlite::Params) -> Or<Vec<Value>> {
        let mut q = self.db.prepare_cached(sql)?;
        let rows = q.query_map(p, |r| Ok((json!({ "id": r.get::<_, String>(0)?, "kind": r.get::<_, String>(1)?, "by": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?, "rev": r.get::<_, i64>(4)? }), r.get::<_, String>(5)?)))?;
        rows.map(|r| { let (mut v, d) = r?; v["data"] = serde_json::from_str(&d)?; Ok(v) }).collect()
    }
}

fn phones(g: &MlsGroup) -> Vec<Phone> { g.members().filter_map(|m| who(&m.credential)).collect() }
fn news(before: &[Phone], after: &[Phone], came: &mut Vec<Phone>, went: &mut Vec<Phone>) {
    came.extend(after.iter().filter(|p| !before.contains(p)).cloned());
    went.extend(before.iter().filter(|p| !after.contains(p)).cloned());
}

mod archive;
#[cfg(target_os = "android")]
mod android;
#[cfg(test)]
mod test;
