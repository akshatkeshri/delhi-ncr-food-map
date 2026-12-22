import type { CollectionState } from './types';

const now = '2026-12-22T00:00:00.000Z';

/**
 * Demo social graph for Akshat:
 *  - Meera and Kabir are accepted friends, so their friends-visible recs show.
 *  - Aarav has sent an incoming request; his recs stay hidden until accepted.
 *  - Rohan has an outgoing request from Akshat; his recs stay hidden for now.
 *  - Sana is a stranger (no relationship); her rec never shows on Akshat's map.
 *  - Meera also has one private entry, which Akshat cannot see.
 */
export const sampleState: CollectionState = {
  version: 2,
  currentUserId: 'demo-akshat',
  friendInviteCode: 'DEMO-AKSHAT-FOOD',
  users: [
    { id: 'demo-akshat', username: 'akshat', name: 'Akshat (you)', initials: 'AK', color: '#c2410c', homeCity: 'Delhi', onboarded: true },
    { id: 'demo-meera', username: 'meera.eats', name: 'Meera · sample friend', initials: 'ME', color: '#0f766e', isSample: true },
    { id: 'demo-kabir', username: 'kabirbites', name: 'Kabir · sample friend', initials: 'KA', color: '#7c3aed', isSample: true },
    { id: 'demo-aarav', username: 'aarav', name: 'Aarav · sample request', initials: 'AA', color: '#0369a1', isSample: true },
    { id: 'demo-rohan', username: 'rohanfoodie', name: 'Rohan · sample pending', initials: 'RO', color: '#be185d', isSample: true },
    { id: 'demo-sana', username: 'sana', name: 'Sana · sample stranger', initials: 'SA', color: '#78716c', isSample: true },
  ],
  friendships: [
    { id: 'f-meera', requesterId: 'demo-akshat', addresseeId: 'demo-meera', status: 'accepted', createdAt: now, updatedAt: now },
    { id: 'f-kabir', requesterId: 'demo-kabir', addresseeId: 'demo-akshat', status: 'accepted', createdAt: now, updatedAt: now },
    { id: 'f-aarav', requesterId: 'demo-aarav', addresseeId: 'demo-akshat', status: 'pending', createdAt: now, updatedAt: now },
    { id: 'f-rohan', requesterId: 'demo-akshat', addresseeId: 'demo-rohan', status: 'pending', createdAt: now, updatedAt: now },
  ],
  places: [
    { id: 'p-karims', name: 'Karim’s', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Jama Masjid, Old Delhi', cuisine: ['Mughlai', 'Kebab'], tags: ['iconic', 'non-veg'], priceLevel: 2, lat: 28.6506, lng: 77.2334, sourceUrl: '', addedBy: 'demo-akshat', createdAt: now },
    { id: 'p-bigchill', name: 'The Big Chill', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Khan Market', cuisine: ['Italian', 'Continental'], tags: ['date-night', 'dessert'], priceLevel: 3, lat: 28.6003, lng: 77.2273, sourceUrl: '', addedBy: 'demo-meera', createdAt: now },
    { id: 'p-saravana', name: 'Saravana Bhavan', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Connaught Place', cuisine: ['South Indian'], tags: ['breakfast', 'filter-coffee'], priceLevel: 2, lat: 28.6328, lng: 77.2195, sourceUrl: '', addedBy: 'demo-akshat', createdAt: now },
    { id: 'p-andhra', name: 'Andhra Bhavan Canteen', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Ashoka Road', cuisine: ['Andhra', 'Thali'], tags: ['spicy', 'value'], priceLevel: 1, lat: 28.6219, lng: 77.2187, sourceUrl: '', addedBy: 'demo-kabir', createdAt: now },
    { id: 'p-majnu', name: 'Majnu Ka Tilla cafés', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Majnu Ka Tilla', cuisine: ['Tibetan', 'Korean'], tags: ['momos', 'explore'], priceLevel: 1, lat: 28.7006, lng: 77.2274, sourceUrl: '', addedBy: 'demo-meera', createdAt: now },
    { id: 'p-bikanervala-noida', name: 'Bikanervala', city: 'Noida', state: 'Uttar Pradesh', country: 'India', area: 'Sector 18', cuisine: ['Chaat', 'Sweets'], tags: ['family', 'quick-bite'], priceLevel: 1, lat: 28.5703, lng: 77.3244, sourceUrl: '', addedBy: 'demo-akshat', createdAt: now },
    { id: 'p-mamagoto-noida', name: 'Mamagoto', city: 'Noida', state: 'Uttar Pradesh', country: 'India', area: 'DLF Mall of India, Sector 18', cuisine: ['Pan-Asian'], tags: ['mall', 'noodles'], priceLevel: 3, lat: 28.5676, lng: 77.3213, sourceUrl: '', addedBy: 'demo-meera', createdAt: now },
    { id: 'p-sector62', name: 'Sector 62 food street (sample pin)', city: 'Noida', state: 'Uttar Pradesh', country: 'India', area: 'Sector 62', cuisine: ['Street Food'], tags: ['late-night', 'rolls'], priceLevel: 1, lat: 28.6270, lng: 77.3649, sourceUrl: '', addedBy: 'demo-kabir', createdAt: now },
    { id: 'p-galleria', name: 'Galleria Market eateries (sample pin)', city: 'Gurgaon', state: 'Haryana', country: 'India', area: 'DLF Phase 4', cuisine: ['Cafe', 'Bakery'], tags: ['brunch', 'coffee'], priceLevel: 2, lat: 28.4688, lng: 77.0936, sourceUrl: '', addedBy: 'demo-meera', createdAt: now },
    { id: 'p-sector29', name: 'Sector 29 food lane (sample pin)', city: 'Gurgaon', state: 'Haryana', country: 'India', area: 'Sector 29', cuisine: ['North Indian', 'Brewpub'], tags: ['group', 'weekend'], priceLevel: 3, lat: 28.4683, lng: 77.0627, sourceUrl: '', addedBy: 'demo-akshat', createdAt: now },
    // Hidden until Akshat accepts Aarav's incoming friend request.
    { id: 'p-social-noida', name: 'Social', city: 'Noida', state: 'Uttar Pradesh', country: 'India', area: 'Sector 18', cuisine: ['Cafe', 'North Indian'], tags: ['group', 'drinks'], priceLevel: 3, lat: 28.5697, lng: 77.3219, sourceUrl: '', addedBy: 'demo-aarav', createdAt: now },
    { id: 'p-cyberhub', name: 'Cyber Hub food picks (sample pin)', city: 'Gurgaon', state: 'Haryana', country: 'India', area: 'DLF Cyber City', cuisine: ['Multi-cuisine'], tags: ['group', 'after-work'], priceLevel: 3, lat: 28.4950, lng: 77.0895, sourceUrl: '', addedBy: 'demo-aarav', createdAt: now },
    // Hidden while Rohan's outgoing request is pending.
    { id: 'p-rohan-hidden', name: 'Rohan’s hidden sample rec', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Hauz Khas Village', cuisine: ['Cafe'], tags: ['sample-hidden'], priceLevel: 2, lat: 28.5535, lng: 77.1945, sourceUrl: '', addedBy: 'demo-rohan', createdAt: now },
    // Stranger's rec: must never appear on Akshat's personalised map.
    { id: 'p-sana-hidden', name: 'Sana’s stranger-only sample rec', city: 'Delhi', state: 'Delhi', country: 'India', area: 'Karol Bagh', cuisine: ['Chaat'], tags: ['sample-hidden'], priceLevel: 1, lat: 28.6519, lng: 77.1907, sourceUrl: '', addedBy: 'demo-sana', createdAt: now },
  ],
  entries: [
    { id: 'e1', placeId: 'p-karims', userId: 'demo-akshat', status: 'want_to_visit', rating: null, mustOrder: 'Mutton korma + khameeri roti', notes: 'Saved from a reel. Go early, expect a queue.', visibility: 'friends', updatedAt: now },
    { id: 'e2', placeId: 'p-karims', userId: 'demo-kabir', status: 'visited', rating: 10, mustOrder: 'Chicken jahangiri', notes: 'Sample friend note: worth the Old Delhi trip.', visibility: 'friends', updatedAt: now },
    { id: 'e3', placeId: 'p-bigchill', userId: 'demo-meera', status: 'visited', rating: 8, mustOrder: 'Pasta + banoffee pie', notes: 'Sample friend note: book ahead on weekends.', visibility: 'friends', updatedAt: now },
    { id: 'e4', placeId: 'p-bigchill', userId: 'demo-akshat', status: 'want_to_visit', rating: null, mustOrder: '', notes: '', visibility: 'friends', updatedAt: now },
    { id: 'e5', placeId: 'p-saravana', userId: 'demo-akshat', status: 'visited', rating: 8, mustOrder: 'Masala dosa + filter coffee', notes: 'Reliable CP breakfast.', visibility: 'friends', updatedAt: now },
    { id: 'e6', placeId: 'p-andhra', userId: 'demo-kabir', status: 'visited', rating: 10, mustOrder: 'Sunday thali', notes: 'Sample friend note: spicy in the best way.', visibility: 'friends', updatedAt: now },
    { id: 'e7', placeId: 'p-majnu', userId: 'demo-meera', status: 'want_to_visit', rating: null, mustOrder: 'Laphing + momos', notes: 'Sample friend note: make it a cafe-hop.', visibility: 'friends', updatedAt: now },
    { id: 'e9', placeId: 'p-bikanervala-noida', userId: 'demo-akshat', status: 'visited', rating: 6, mustOrder: 'Raj kachori', notes: '', visibility: 'private', updatedAt: now },
    { id: 'e10', placeId: 'p-mamagoto-noida', userId: 'demo-meera', status: 'want_to_visit', rating: null, mustOrder: 'Hakka noodles', notes: '', visibility: 'friends', updatedAt: now },
    { id: 'e11', placeId: 'p-sector62', userId: 'demo-kabir', status: 'want_to_visit', rating: null, mustOrder: 'Kathi roll', notes: 'Sample pin — replace with a real rec.', visibility: 'friends', updatedAt: now },
    { id: 'e13', placeId: 'p-galleria', userId: 'demo-meera', status: 'want_to_visit', rating: null, mustOrder: 'Coffee + croissant', notes: 'Sample pin for brunch plans.', visibility: 'friends', updatedAt: now },
    { id: 'e14', placeId: 'p-sector29', userId: 'demo-akshat', status: 'want_to_visit', rating: null, mustOrder: '', notes: 'Weekend Gurgaon run?', visibility: 'friends', updatedAt: now },
    // Meera's private take on a place Akshat can see: the entry itself stays hidden from him.
    { id: 'e15', placeId: 'p-karims', userId: 'demo-meera', status: 'visited', rating: 4, mustOrder: '', notes: 'Private sample note — friends should not see this.', visibility: 'private', updatedAt: now },
    // Pending / stranger entries: hidden from Akshat's map.
    { id: 'e8', placeId: 'p-social-noida', userId: 'demo-aarav', status: 'visited', rating: 8, mustOrder: 'Butter chicken biryani', notes: 'Sample note: appears after you accept Aarav.', visibility: 'friends', updatedAt: now },
    { id: 'e12', placeId: 'p-cyberhub', userId: 'demo-aarav', status: 'visited', rating: 8, mustOrder: '', notes: 'Sample pin — appears after you accept Aarav.', visibility: 'friends', updatedAt: now },
    { id: 'e16', placeId: 'p-rohan-hidden', userId: 'demo-rohan', status: 'want_to_visit', rating: null, mustOrder: '', notes: 'Hidden while the request is pending.', visibility: 'friends', updatedAt: now },
    { id: 'e17', placeId: 'p-sana-hidden', userId: 'demo-sana', status: 'visited', rating: 10, mustOrder: '', notes: 'Stranger rec — never on your map.', visibility: 'friends', updatedAt: now },
  ],
};
