//! What Kotlin calls: ZiaLockModule.kt
use crate::Lock;
use jni::{errors::{Error, ThrowRuntimeExAndDefault}, objects::{JClass, JString}, EnvUnowned};
use std::sync::{Mutex, PoisonError};

static LOCK: Mutex<Option<Lock>> = Mutex::new(None);

/// path: the database, opened at the first question. A fault comes back in the answer, never as a crash
#[unsafe(no_mangle)]
pub extern "system" fn Java_studio_midnightpoetry_lock_ZiaLock_ask<'a>(mut env: EnvUnowned<'a>, _class: JClass<'a>, path: JString<'a>, question: JString<'a>) -> JString<'a> {
    env.with_env(|env| -> Result<_, Error> {
        let (path, question) = (path.to_string(), question.to_string());
        let mut lock = LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        if lock.is_none() {
            match Lock::open(&path) {
                Ok(l) => *lock = Some(l),
                Err(why) => return JString::from_str(env, serde_json::json!({ "fault": format!("{why:?}") }).to_string()),
            }
        }
        let answer = lock.as_mut().map(|l| l.call(&question)).unwrap_or_default();
        JString::from_str(env, answer)
    })
    .resolve::<ThrowRuntimeExAndDefault>()
}
