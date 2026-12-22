import assert from 'node:assert/strict';
import { sampleState } from '../src/sampleData.ts';
import { visibleEntries, visiblePlaces } from '../src/visibility.ts';
import { migrateState } from '../src/stateMigration.ts';

const places = visiblePlaces(sampleState);
const placeIds = new Set(places.map((place) => place.id));
// Accepted friends' recs visible
assert.equal(placeIds.has('p-bigchill'), true);
assert.equal(placeIds.has('p-andhra'), true);
// Pending incoming/outgoing and stranger recs hidden
assert.equal(placeIds.has('p-social-noida'), false);
assert.equal(placeIds.has('p-rohan-hidden'), false);
assert.equal(placeIds.has('p-sana-hidden'), false);

const entries = visibleEntries(sampleState);
// Friend's private entry hidden even on a visible place
assert.equal(entries.some((entry) => entry.id === 'e15'), false);
// Own private entry visible to self
assert.equal(entries.some((entry) => entry.id === 'e9'), true);
// All visible ratings are integers 1-10
for (const entry of entries) {
  if (entry.rating != null) {
    assert.equal(Number.isInteger(entry.rating), true);
    assert.ok(entry.rating >= 1 && entry.rating <= 10);
  }
}

// Accepting Aarav reveals his recs; removing Meera hides hers.
const accepted = structuredClone(sampleState);
accepted.friendships = accepted.friendships.map((f) =>
  f.id === 'f-aarav' ? { ...f, status: 'accepted' as const } : f,
);
assert.equal(visiblePlaces(accepted).some((place) => place.id === 'p-social-noida'), true);

const removed = structuredClone(sampleState);
removed.friendships = removed.friendships.filter((f) => f.id !== 'f-meera');
assert.equal(visiblePlaces(removed).some((place) => place.id === 'p-bigchill'), true); // own entry remains
assert.equal(visibleEntries(removed).some((entry) => entry.userId === 'demo-meera'), false);

// v1 group backup migrates to friend graph with 1-10 ratings.
const migrated = migrateState({
  version: 1,
  currentUserId: 'u1',
  users: [
    { id: 'u1', name: 'Akshat (you)', initials: 'AK', color: '#000' },
    { id: 'u2', name: 'Meera', initials: 'ME', color: '#111' },
  ],
  places: [{ id: 'p1', name: 'X', city: 'Delhi', area: 'CP', cuisine: [], tags: [], priceLevel: 2, lat: 28.6, lng: 77.2, sourceUrl: '', addedBy: 'u2', createdAt: '2026-01-01' }],
  entries: [{ id: 'e1', placeId: 'p1', userId: 'u2', status: 'visited', rating: 4, mustOrder: '', notes: '', updatedAt: '2026-01-01' }],
});
assert.ok(migrated);
assert.equal(migrated.friendships[0].status, 'accepted');
assert.equal(migrated.entries[0].rating, 8);
assert.equal(migrated.places[0].country, 'India');

console.log('visibility + migration tests passed');
