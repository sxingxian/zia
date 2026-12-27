// A family with a pretend room: it keeps rows in order and takes a change only if nobody was faster
use super::*;

struct Hand { lock: Lock, user: &'static str, seen: usize }
#[derive(Default)]
struct Room { rows: Vec<Value>, info: String, turn: usize }
const S: &str = "home";

impl Hand {
    fn new(user: &'static str) -> Hand {
        let mut p = Hand { lock: Lock::open(":memory:").unwrap(), user, seen: 0 };
        p.ask(json!({ "do": "me", "user": user }));
        p
    }
    fn try_ask(&mut self, q: Value) -> Value { serde_json::from_str(&self.lock.call(&q.to_string())).unwrap() }
    fn ask(&mut self, q: Value) -> Value { let a = self.try_ask(q.clone()); assert!(a["fault"].is_null(), "{q}: {a}"); a }
    fn name(&mut self) -> String { let user = self.user; self.ask(json!({ "do": "me", "user": user }))["phone"].as_str().unwrap().into() }
    fn enter(&mut self, r: &mut Room) {
        let a = if r.info.is_empty() { self.ask(json!({ "do": "start", "space": S })) } else { self.ask(json!({ "do": "join", "space": S, "info": r.info })) };
        assert!(self.change(r, &a, r.turn));
        self.seen = r.rows.len() - 1;
        assert_eq!(self.hear(r)["outside"], false);
    }
    fn change(&mut self, r: &mut Room, a: &Value, turn: usize) -> bool {
        if turn != r.turn { return false }
        let phone = self.name();
        r.turn = r.rows.len() + 1;
        r.rows.push(json!({ "id": format!("lock{}", r.turn), "kind": "lock", "by": self.user, "phone": phone, "at": 0, "rev": r.turn, "s": a["s"] }));
        r.info = a["info"].as_str().unwrap().into();
        true
    }
    fn tidy(&mut self, r: &mut Room, stay: &[Value]) -> bool {
        let a = self.ask(json!({ "do": "tidy", "space": S, "stay": stay }));
        let ok = self.change(r, &a, a["turn"].as_u64().unwrap() as usize);
        if !ok { self.ask(json!({ "do": "undo", "space": S })); }
        ok
    }
    fn card(&mut self) -> Value { json!({ "user": self.user, "phone": self.name() }) }
    fn say(&mut self, r: &mut Room, id: &str, text: &str) { let row = self.sealed(r, id, text); r.rows.push(row); }
    fn sealed(&mut self, r: &Room, id: &str, text: &str) -> Value {
        let a = self.ask(json!({ "do": "seal", "space": S, "id": id, "kind": "msg", "data": json!({ "text": text }).to_string() }));
        assert_eq!(a["turn"], r.turn);
        json!({ "id": id, "kind": "msg", "by": self.user, "at": r.rows.len(), "rev": r.rows.len() + 1, "s": a["s"], "c": a["c"] })
    }
    fn hear(&mut self, r: &Room) -> Value { let a = self.hears(r.rows[self.seen..].to_vec()); self.seen = r.rows.len(); a }
    fn hears(&mut self, rows: Vec<Value>) -> Value { self.ask(json!({ "do": "hear", "space": S, "rows": rows })) }
}
fn row(r: &Room, id: &str) -> Value { r.rows.iter().find(|x| x["id"] == id).unwrap().clone() }
fn texts(a: &Value) -> Vec<String> { a["things"].as_array().unwrap().iter().map(|t| if t["data"]["shut"] == true { "shut".into() } else { t["data"]["text"].as_str().unwrap_or("gone").into() }).collect() }

#[test]
fn a_family_talks() {
    let (mut r, mut mum, mut dad, mut kid) = (Room::default(), Hand::new("mum"), Hand::new("dad"), Hand::new("kid"));
    mum.enter(&mut r);
    mum.say(&mut r, "a", "Only me here");
    dad.enter(&mut r);
    let a = mum.hear(&r);
    assert_eq!(texts(&a), ["Only me here"]);
    assert_eq!(a["came"][0]["user"], "dad");
    mum.say(&mut r, "b", "Dinner at 7?");
    dad.hear(&r);
    dad.say(&mut r, "c", "Yes");
    kid.enter(&mut r);
    let late = mum.ask(json!({ "do": "seal", "space": S, "id": "x", "kind": "msg", "data": "{}" }));
    assert_ne!(late["turn"], r.turn); // the room would not take it
    assert_eq!(texts(&mum.hear(&r)), ["Dinner at 7?", "Yes"]);
    mum.say(&mut r, "d", "Hello, kid");
    assert_eq!(texts(&kid.hear(&r)), ["Hello, kid"]);
    assert_eq!(texts(&dad.hear(&r)), ["Yes", "Hello, kid"]);
    // nothing in the room can be read there, and a stranger's phone opens nothing
    let all = serde_json::to_string(&r.rows).unwrap();
    assert!(!all.contains("Dinner") && !all.contains(&B64.encode("Dinner at 7?")));
    assert_eq!(texts(&kid.hears(vec![row(&r, "b")])), ["shut"]); // from before
    // heard twice counts once
    assert_eq!(texts(&dad.hears(vec![row(&r, "b"), row(&r, "a")])), ["Dinner at 7?", "shut"]);
}

#[test]
fn who_is_taken_out_reads_no_more() {
    let (mut r, mut mum, mut dad, mut lost) = (Room::default(), Hand::new("mum"), Hand::new("dad"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); lost.enter(&mut r);
    mum.hear(&r); dad.hear(&r);
    let stay = [mum.card(), dad.card()];
    assert!(mum.tidy(&mut r, &stay));
    assert!(!dad.tidy(&mut r, &stay)); // both at once: the room takes the first
    assert_eq!(mum.hear(&r)["went"], json!([lost.card()]));
    let a = dad.hear(&r);
    assert_eq!((&a["went"], &a["phones"]), (&json!([lost.card()]), &json!(stay)));
    mum.say(&mut r, "a", "Found it?");
    assert_eq!(texts(&dad.hear(&r)), ["Found it?"]);
    let a = lost.hear(&r);
    assert_eq!((a["outside"].as_bool(), texts(&a)), (Some(true), vec!["shut".to_string()]));
    // and comes back in once it may
    lost.enter(&mut r);
    let a = mum.hear(&r); // and the others are told
    assert!(a["things"].as_array().unwrap().iter().any(|t| t["kind"] == "phone" && t["by"] == "dad"), "{a}");
    mum.say(&mut r, "b", "Welcome back");
    assert_eq!(texts(&lost.hear(&r)), ["Welcome back"]);
    dad.hear(&r);
    // the family begins anew when what the room keeps for coming in is no good: everyone else follows
    let a = dad.ask(json!({ "do": "start", "space": S }));
    let t = r.turn;
    assert!(dad.change(&mut r, &a, t));
    assert_eq!(dad.hear(&r)["outside"], false);
    assert_eq!(mum.hear(&r)["outside"], true);
    mum.enter(&mut r); dad.hear(&r);
    mum.say(&mut r, "c", "Here again");
    assert_eq!(texts(&dad.hear(&r)), ["Here again"]);
}

// The app was closed before the room answered: whatever became of it, the phone finds out from the rows
#[test]
fn an_answer_that_never_came() {
    let (mut r, mut mum, mut dad) = (Room::default(), Hand::new("mum"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); mum.hear(&r);
    let renewed = mum.ask(json!({ "do": "tidy", "space": S }));
    let t = r.turn;
    assert!(mum.change(&mut r, &renewed, t));
    dad.hear(&r);
    dad.say(&mut r, "a", "With new keys");
    assert_eq!(texts(&mum.hear(&r)), ["With new keys"]);
    let row = mum.sealed(&r, "b", "Did this arrive?");
    r.rows.push(row);
    mum.sealed(&r, "b", "Did this arrive?"); // sealed again, but the room had the first
    assert_eq!(texts(&mum.hear(&r)), ["Did this arrive?"]);
    assert_eq!(texts(&dad.hear(&r)), ["With new keys", "Did this arrive?"]);
}

#[test]
fn nobody_speaks_for_someone_else() {
    let (mut r, mut mum, mut dad) = (Room::default(), Hand::new("mum"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); mum.hear(&r);
    let good = dad.sealed(&r, "a", "I did it");
    for (what, value) in [("by", json!("kid")), ("id", json!("b")), ("kind", json!("react")), ("c", json!(B64.encode([0; 32])))] {
        let mut bad = good.clone();
        bad[what] = value;
        assert_eq!(texts(&mum.hears(vec![bad])), ["shut"], "{what}");
    }
    // a phone that says it is someone else's is not let in
    let mut fake = Hand::new("kid");
    let a = fake.ask(json!({ "do": "join", "space": S, "info": r.info }));
    let phone = fake.name();
    let a = mum.hears(vec![json!({ "id": "lock9", "kind": "lock", "by": "dad", "phone": phone, "at": 0, "rev": 99, "s": a["s"] })]);
    assert_eq!(a["outside"], true);
}

#[test]
fn a_report_can_be_proven() {
    let (mut r, mut mum, mut dad) = (Room::default(), Hand::new("mum"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); mum.hear(&r);
    dad.say(&mut r, "a", "something bad");
    mum.hear(&r);
    let p = mum.ask(json!({ "do": "proof", "space": S, "id": "a" }));
    let (k, data) = (B64.decode(p["k"].as_str().unwrap()).unwrap(), p["data"].as_str().unwrap());
    assert_eq!(json!(B64.encode(promise(&k, "a", "msg", "dad", data))), r.rows.last().unwrap()["c"]);
    assert_ne!(json!(B64.encode(promise(&k, "a", "msg", "dad", "{\"text\":\"worse\"}"))), r.rows.last().unwrap()["c"]);
    // the same everywhere: the server makes it again in apps/api/src/things.ts
    assert_eq!(B64.encode(promise(&[7; 32], "a", "msg", "dad", "{\"text\":\"é\"}")), PROMISE);
}
const PROMISE: &str = "jg+U/4tUuxxQKyXwOOWc9W+MNP1Wg/1VoHXIZlwLXBs=";

#[test]
fn history_stays_on_the_phone() {
    let mut r = Room::default();
    let mut mum = Hand::new("mum");
    mum.enter(&mut r);
    for i in 0..5 { mum.say(&mut r, &format!("0000000{i}-0000-4000-8000-000000000000"), &format!("n{i}")); }
    mum.hear(&r);
    let a = mum.ask(json!({ "do": "said", "space": S, "before": 5, "n": 2 }));
    assert_eq!((texts(&a), a["end"].as_bool()), (vec!["n1".into(), "n2".into()], Some(false)));
    // deleted for everyone; and words that only left the room
    let mut stripped = row(&r, "00000001-0000-4000-8000-000000000000"); stripped["s"] = Value::Null;
    let mut deleted = row(&r, "00000002-0000-4000-8000-000000000000"); deleted["s"] = Value::Null; deleted["c"] = Value::Null;
    assert_eq!(texts(&mum.hears(vec![stripped, deleted])), ["n1", "gone"]);
    mum.ask(json!({ "do": "drop", "space": S, "before": 2 }));
    assert_eq!(texts(&mum.ask(json!({ "do": "said", "space": S, "before": 99, "n": 9 }))), ["n1", "n3", "n4"]);
    mum.ask(json!({ "do": "drop", "space": S, "people": ["dad"] })); // she left
    assert_eq!(texts(&mum.ask(json!({ "do": "said", "space": S, "before": 99, "n": 9 }))).len(), 0);
    // someone else signs in on this phone
    mum.ask(json!({ "do": "me", "user": "dad" }));
    assert_eq!(texts(&mum.ask(json!({ "do": "said", "space": S, "before": 99, "n": 9 }))).len(), 0);
    assert_eq!(mum.try_ask(json!({ "do": "seal", "space": S, "id": "a", "kind": "msg", "data": "{}" }))["fault"], "outside");
}

#[test]
fn a_thousand_messages_are_quick() {
    let (mut r, mut mum, mut dad) = (Room::default(), Hand::new("mum"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); mum.hear(&r);
    let t = std::time::Instant::now();
    for i in 0..1000 { mum.say(&mut r, &format!("m{i}"), "How is everyone? Dinner is at seven."); }
    let sealing = t.elapsed();
    let t = std::time::Instant::now();
    let missed: Vec<Value> = r.rows.drain(..).enumerate().filter(|(i, _)| i % 3 != 0).map(|(_, v)| v).collect(); // deleted before they came
    assert!(texts(&dad.hears(missed)).iter().all(|t| t != "shut"));
    println!("seal {sealing:?}, open {:?}", t.elapsed());
}

#[test]
fn a_photo_travels_locked() {
    let dir = std::env::temp_dir().join(format!("zia-lock-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let at = |n: &str| dir.join(n).to_str().unwrap().to_string();
    let (key, mut p) = (B64.encode([9; 32]), Hand::new("mum"));
    fs::write(at("a"), b"0123456789").unwrap();
    let mut pack = |to: &str, n: u32, from: u64| p.ask(json!({ "do": "pack", "from": at("a"), "to": at(to), "key": key, "n": n, "at": from, "most": 6 }))["print"].clone();
    let (one, two) = (pack("1", 2, 0), pack("2", 3, 6));
    assert_eq!(pack("again", 2, 0), one); // from any phone the same
    assert_ne!(one, two);
    assert!(!fs::read(at("1")).unwrap().windows(4).any(|w| w == b"0123"));
    p.ask(json!({ "do": "unpack", "from": at("1"), "to": at("b"), "key": key, "n": 2 }));
    assert_eq!(p.ask(json!({ "do": "unpack", "from": at("2"), "to": at("b"), "key": key, "n": 3, "at": 6 }))["bytes"], 4);
    assert_eq!(fs::read(at("b")).unwrap(), b"0123456789");
    assert!(p.try_ask(json!({ "do": "unpack", "from": at("2"), "to": at("b"), "key": key, "n": 2 }))["fault"].is_string()); // another piece
    assert_eq!(fs::read(at("b")).unwrap(), b"0123456789"); // and nothing is lost by it
    assert_eq!(p.ask(json!({ "do": "pack", "from": at("a"), "key": key, "n": 2, "most": 6 }))["print"], one); // only its print
    let name = p.ask(json!({ "do": "me", "user": "mum" }))["phone"].clone();
    p.ask(json!({ "do": "forget" }));
    assert_eq!(p.try_ask(json!({ "do": "seal", "space": S, "id": "a", "kind": "msg", "data": "{}" }))["fault"], "nobody");
    assert_ne!(p.ask(json!({ "do": "me", "user": "mum" }))["phone"], name);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_chat_moves_to_another_phone() {
    let dir = std::env::temp_dir().join(format!("zia-move-{}", std::process::id()));
    fs::create_dir_all(dir.join("in")).unwrap();
    let at = |n: &str| dir.join(n).to_str().unwrap().to_string();
    let (mut r, mut mum, mut dad) = (Room::default(), Hand::new("mum"), Hand::new("dad"));
    mum.enter(&mut r); dad.enter(&mut r); mum.hear(&r);
    for i in 0..300 { mum.say(&mut r, &format!("m{i}"), &format!("Words {i}")); }
    mum.hear(&r); dad.hear(&r);
    fs::write(at("photo"), vec![7; 200_000]).unwrap();
    // a new phone, and both show the same code
    let mut new = Hand::new("dad");
    new.enter(&mut r); mum.hear(&r);
    let phone = new.name();
    let code = mum.ask(json!({ "do": "code", "space": S, "phone": phone }))["code"].clone();
    assert_eq!(new.ask(json!({ "do": "code", "space": S, "phone": phone }))["code"], code);
    assert_eq!(code.as_str().unwrap().len(), 12);
    let key = B64.encode([3; 32]);
    let made = mum.ask(json!({ "do": "save", "to": at("z"), "space": S, "key": key, "files": [{ "name": "m1.big.jpg", "path": at("photo") }] }));
    assert_eq!(made["messages"], 300);
    assert!(new.try_ask(json!({ "do": "load", "from": at("z"), "key": B64.encode([4; 32]) }))["fault"].is_string());
    let got = new.ask(json!({ "do": "load", "from": at("z"), "key": key, "into": at("in") }));
    assert_eq!((&got["spaces"][0]["messages"], &got["files"][0]), (&json!(300), &json!("m1.big.jpg")));
    assert_eq!(fs::read(at("in/m1.big.jpg")).unwrap(), vec![7; 200_000]);
    // our server has one no more, another one it promises otherwise
    let mut stamps: Vec<Value> = r.rows.iter().filter(|x| x["kind"] == "msg" && x["id"] != "m5").cloned().collect();
    stamps[0]["c"] = json!("other");
    assert_eq!(new.ask(json!({ "do": "merge", "space": S, "stamps": stamps }))["added"], 298);
    assert_eq!(new.ask(json!({ "do": "merge", "space": S, "stamps": stamps }))["added"], 0); // twice does nothing
    new.ask(json!({ "do": "loaded" }));
    let said = new.ask(json!({ "do": "said", "space": S, "before": 9999, "n": 999 }));
    assert_eq!((texts(&said).len(), &texts(&said)[0]), (298, &"Words 1".to_string()));
    // and a backup, with a password
    assert_eq!(new.try_ask(json!({ "do": "save", "to": at("b") }))["fault"], "no password");
    new.ask(json!({ "do": "password", "password": "blue teapot 7" }));
    new.ask(json!({ "do": "save", "to": at("b") }));
    let mut later = Hand::new("dad");
    assert_eq!(later.try_ask(json!({ "do": "load", "from": at("b"), "password": "blue teapot" }))["fault"], "password");
    assert_eq!(later.ask(json!({ "do": "load", "from": at("b"), "password": "blue teapot 7" }))["spaces"][0]["messages"], 298);
    assert_eq!(later.try_ask(json!({ "do": "save", "to": at("b2") }))["fault"], "no password"); // opening one never changes the lock of the next
    assert_eq!(new.try_ask(json!({ "do": "save", "to": at("b2"), "user": "mum" }))["fault"], "someone else");
    assert_eq!(Hand::new("mum").try_ask(json!({ "do": "load", "from": at("b"), "password": "blue teapot 7" }))["fault"], "someone else");
    // one byte changed, or the end cut off: nothing of it is taken
    let whole = fs::read(at("b")).unwrap();
    for bad in [whole[..whole.len() - 1].to_vec(), { let mut b = whole.clone(); let n = b.len() / 2; b[n] ^= 1; b }] {
        fs::write(at("bad"), bad).unwrap();
        assert!(later.try_ask(json!({ "do": "load", "from": at("bad"), "password": "blue teapot 7" }))["fault"].is_string());
    }
    fs::remove_dir_all(&dir).unwrap();
}
