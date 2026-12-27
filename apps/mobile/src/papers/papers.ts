// The files of the chat, from everything it holds. Pure, tested in Node.
import { FILE, refused, typeOf, type Papers } from '@zia/shared';
import type { Message } from '../things/chat';

export type Paper = Message & { file: Papers };
export const papersOf = (messages: Message[]) => messages.filter((m): m is Paper => !!m.file).reverse(); // the newest first
export const mb = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0).replace(/\.0$/, '')} MB`);
export const kindOf = (name: string) => typeOf(name)?.slice(0, 4).toUpperCase() ?? '';
export const titleOf = (name: string) => name.slice(0, name.lastIndexOf('.'));
export const alone = (f: Papers) => f.bytes <= FILE.alone; // comes without asking
export type Why = 'kind' | 'photo' | 'empty' | 'big';
export const whyNot = (name: string, bytes: number, plus: boolean): Why | null => refused(name) ?? (bytes < 1 ? 'empty' : bytes > FILE[plus ? 'plus' : 'free'] ? 'big' : null);
const WEEK = 7 * 86_400_000;
export const byWeek = <T extends { at: number }>(all: T[], now: number) => ({ week: all.filter((m) => m.at > now - WEEK), earlier: all.filter((m) => m.at <= now - WEEK) });
