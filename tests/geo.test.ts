import assert from 'node:assert/strict';
import { isValidRating, normaliseRating, parseGoogleMapsText } from '../src/geo.ts';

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
