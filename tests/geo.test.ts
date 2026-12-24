import assert from 'node:assert/strict';
import { isGoogleMapsUrl, isValidRating, normaliseRating, parseGoogleMapsText } from '../src/geo.ts';
import { formatError } from '../src/errors.ts';

const at = parseGoogleMapsText('https://www.google.com/maps/@28.6506,77.2334,17z');
assert.equal(at.lat, 28.6506);
assert.equal(at.lng, 77.2334);

const place = parseGoogleMapsText(
  'https://www.google.com/maps/place/Karim%27s/@28.65,77.23,17z/data=!3d28.6506!4d77.2334',
);
assert.equal(place.lat, 28.6506);
assert.equal(place.query, "Karim's");

const query = parseGoogleMapsText('https://maps.google.com/?q=Big+Chill+Khan+Market+Delhi');
assert.equal(query.query, 'Big Chill Khan Market Delhi');
assert.equal(query.lat, undefined);

const short = parseGoogleMapsText('Check this out https://maps.app.goo.gl/abc123');
assert.equal(short.isShortLink, true);
assert.equal(short.lat, undefined);

const coords = parseGoogleMapsText('28.5703, 77.3244');
assert.equal(coords.lat, 28.5703);

assert.equal(isValidRating(1), true);
assert.equal(isValidRating(10), true);
assert.equal(isValidRating(0), false);
assert.equal(isValidRating(11), false);
assert.equal(isValidRating(7.5), false);
assert.equal(normaliseRating('8'), 8);
assert.equal(normaliseRating('8.5'), null);
assert.equal(normaliseRating(''), null);

console.log('geo parser + rating tests passed');

const kents = parseGoogleMapsText(
  'https://www.google.com/maps/place/kents+defence+colony/data=!4m2!3m1!1s0x390ce3b51c689797:0xbd8348591e1776c7?sa=X&ved=1t:242&ictx=111',
);
assert.equal(kents.query, 'kents defence colony');
assert.equal(kents.lat, undefined);
const searchLink = parseGoogleMapsText(
  'https://www.google.com/maps/search/karim+hotel/data=!4m2!3m1!1s0x390ce31b00000001:0x8896556',
);
assert.equal(searchLink.query, 'karim hotel');
assert.equal(searchLink.lat, undefined);
assert.equal(isGoogleMapsUrl('https://www.google.com/maps/place/kents+defence+colony'), true);
assert.equal(isGoogleMapsUrl('https://maps.app.goo.gl/abc123'), true);
assert.equal(isGoogleMapsUrl('https://example.com/maps/place/x'), false);
assert.equal(isGoogleMapsUrl('https://www.google.com/search?q=kents'), false);

assert.equal(
  formatError({ message: 'new row violates row-level security policy', details: 'Failing row contains...', code: '42501' }),
  'new row violates row-level security policy — Failing row contains... (42501)',
);
assert.equal(formatError(new Error('boom')), 'boom');
assert.equal(formatError(null, 'Could not save.'), 'Could not save.');
