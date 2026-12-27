// What a photo or a piece of a file is known by: SHA-256
import * as Crypto from 'expo-crypto';

// A key of its own for each photo or file of the chat
export const newKey = () => btoa(String.fromCharCode(...Crypto.getRandomBytes(32)));
export const printOf = async (b: Uint8Array) => Array.from(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, '0')).join('');
