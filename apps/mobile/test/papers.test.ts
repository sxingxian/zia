import assert from 'node:assert/strict';
import { test } from 'vitest';
import { fileName, refused, typeOf } from '@zia/shared';
import { byWeek, kindOf, mb, titleOf, whyNot } from '../src/papers/papers.ts';

test('a file name is safe on every phone, and still says what it is', () => {
  assert.equal(fileName('Trip form.pdf'), 'Trip form.pdf');
  assert.equal(fileName('../../etc/a:b?.pdf'), 'etc a b .pdf');
  assert.equal(fileName('invoice\u202Efdp.exe'), 'invoicefdp.exe'); // letters that turn round would hide the end
  assert.equal(fileName(' .hidden.pdf. '), 'hidden.pdf');
  const long = fileName(`${'x'.repeat(300)}.pdf`);
  assert.equal(long.length, 100); assert.ok(long.endsWith('.pdf'));
  for (const n of ['a.pdf', 'Größe 😀.docx', `${'é '.repeat(90)}.zip`, '../x.pdf']) assert.equal(fileName(fileName(n)), fileName(n));
});
test('what runs by itself is refused, photos go as photos', () => {
  for (const n of ['a.apk', 'a.pdf.EXE', 'a.html', 'a.docm', 'noend', '.pdf', 'a.', 'a.b c']) assert.equal(refused(n), 'kind', n);
  for (const n of ['a.jpg', 'a.HEIC']) assert.equal(refused(n), 'photo');
  for (const n of ['a.pdf', 'b.docx', 'c.zip', 'd.mp3']) assert.equal(refused(n), null);
  assert.equal(typeOf('A.tar.GZ'), 'gz');
});
test('how it is told', () => {
  assert.deepEqual([mb(400), mb(84_000), mb(1_200_000), mb(12_345_678), mb(5_000_000)], ['1 KB', '84 KB', '1.2 MB', '12 MB', '5 MB']);
  assert.equal(titleOf('Trip.form.pdf'), 'Trip.form'); assert.equal(kindOf('a.numbers'), 'NUMB');
  assert.equal(whyNot('a.pdf', 20_000_001, false), 'big'); assert.equal(whyNot('a.pdf', 20_000_001, true), null); assert.equal(whyNot('a.pdf', 0, true), 'empty');
  const day = 86_400_000, { week, earlier } = byWeek([{ at: 9 * day }, { at: day }], 10 * day);
  assert.equal(week.length, 1); assert.equal(earlier.length, 1);
});
