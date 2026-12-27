//! The lock on a computer, for apps/api/test/lock.e2e.ts: one question a line, one answer a line
use std::io::{stdin, BufRead};

fn main() {
    let mut lock = zia_lock::Lock::open(&std::env::args().nth(1).expect("a path")).expect("a database");
    for line in stdin().lock().lines() { println!("{}", lock.call(&line.expect("a line"))); }
}
