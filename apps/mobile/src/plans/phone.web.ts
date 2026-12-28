// A browser has no calendar of the phone. Trial builds show a pretend one
import { dayAt, momentOf, plusDays } from '@zia/shared';
import { TRIAL } from '../trial';
import type { PhoneEvent } from './bring';
import type { May, Read } from './phone';

export const canBring = TRIAL;
let may: May = 'ask';
export const mayBring = async (): Promise<May> => may;
export const askToBring = async (): Promise<May> => (may = 'yes');
export async function readPhone(from: number, _to: number, here: string): Promise<Read> {
  const today = dayAt(from, here), at = (days: number, time: string) => momentOf(plusDays(today, days), time, here);
  const one = (id: string, calendar: string, title: string, day: number, start: string, end: string, more: Partial<PhoneEvent> = {}): PhoneEvent => ({ id, calendar, title, place: '', start: at(day, start), end: at(day, end), whole: false, zone: here, rule: null, says: '', ...more });
  const trip = { ...one('trip', 'own', 'Holiday in Penang', 5, '00:00', '00:00'), whole: true, end: at(9, '00:00') };
  return {
    lost: [],
    calendars: [{ id: 'own', name: 'Personal', from: 'you@example.com' }, { id: 'work', name: 'Work', from: 'you@example.com' }],
    events: [
      one('dentist', 'own', 'Dentist', 1, '09:00', '09:45', { place: 'Raffles Place' }), one('budget', 'work', 'Budget review', 1, '14:00', '15:00', { place: 'https://meet.example.com/abc' }),
      ...Array.from({ length: 26 }, (_, i) => one('piano', 'own', 'Piano lesson', 2 + 14 * i, '16:00', '17:00', { rule: { every: 'week', step: 2, ends: null, counted: false }, says: 'w2' })),
      one('school', 'own', 'Parents’ evening', 3, '18:30', '20:00', { place: 'School hall' }), trip,
    ],
  };
}
