// © 2026 Atharva · https://github.com/atharva557/meet-in-middle
// Areas and junctions people name as "where I am". Address search checks this list first
// (src/geo/search.ts), because OpenStreetMap's own search misses many of them or ranks a
// shop or street of the same name higher.
//
// To add one, add a line: name, wider area, latitude, longitude, then any other spellings.
// Case, punctuation, "char rasta" / "cross roads" and one-letter typos are already handled.
//
// Never fill in a position from memory, or from a lone shop, stop or street that shares the
// name. These were looked up in December 2026. Most are OpenStreetMap's own records of the
// area or junction. Bopal, Ellisbridge, Motera, Bapunagar, Odhav and Kalupur have no
// area record there, so they come from Wikidata, checked against OpenStreetMap landmarks.
// Nikol and Lal Darwaja are in neither: they are the centre of the places in
// places-open.json whose address names them, checked the same way. Ambli and Chandlodia have
// no reliable record anywhere, so they are placed by the landmarks that carry their name
// (lake, bus stop, temple): right neighbourhood, but not an exact centre.

export interface Area { name: string; area: string; lat: number; lon: number; aliases: string[] }

type Row = [name: string, area: string, lat: number, lon: number, ...aliases: string[]];

const ROWS: Row[] = [
  // Junctions, roads and landmarks
  ['Iskcon Cross Roads', 'SG Highway', 23.0273, 72.5075, 'iscon', 'iskon', 'iskcon'],
  ['Pakwan Cross Roads', 'Bodakdev', 23.0387, 72.5118, 'pakwan'],
  ['Shyamal Cross Roads', 'Satellite', 23.0146, 72.5305, 'shyamal'],
  ['Shivranjani', 'Satellite', 23.0243, 72.5313, 'shivranjani cross roads'],
  ['Helmet Cross Road', 'Memnagar', 23.0452, 72.5419, 'helmet circle'],
  ['Nehrunagar Circle', 'Ambawadi', 23.0223, 72.5428, 'nehrunagar', 'nehru nagar', 'nehru nagar circle'],
  ['Vaishnodevi Circle', 'Ahmedabad', 23.1361, 72.5426, 'vaishnodevi', 'vaishno devi', 'vaishno devi circle'],
  ['Narol Circle', 'Ahmedabad', 22.9729, 72.5883, 'narol', 'narol cross roads'],
  ['CTM', 'Amraiwadi', 22.9924, 72.6328, 'c t m', 'ctm cross roads'],
  ['Hatkeshwar', 'Khokhra', 22.9993, 72.6245, 'hatkeshwar circle'],
  ['CG Road', 'Navrangpura', 23.0260, 72.5567, 'c g road', 'c.g. road'],
  ['Ashram Road', 'Ahmedabad', 23.0327, 72.5702],
  ['Law Garden', 'Ellisbridge', 23.0264, 72.5611],
  ['Vastrapur Lake', 'Vastrapur', 23.0384, 72.5289],
  ['Science City', 'Ahmedabad', 23.0779, 72.4948],
  ['Applewoods', 'Ahmedabad', 22.9917, 72.4620, 'applewoods township'],

  // West
  ['South Bopal', 'Ahmedabad', 23.0235, 72.4705],
  ['Bopal', 'Ahmedabad', 23.0320, 72.4678],
  ['Ghuma', 'Ahmedabad', 23.0295, 72.4506],
  ['Ambli', 'Ahmedabad', 23.0287, 72.4817],
  ['Shilaj', 'Ahmedabad', 23.0544, 72.4721],
  ['Thaltej', 'Ahmedabad', 23.0485, 72.5117],
  ['Bodakdev', 'Ahmedabad', 23.0446, 72.5173],
  ['Gurukul', 'Ahmedabad', 23.0457, 72.5268],
  ['Vastrapur', 'Ahmedabad', 23.0401, 72.5290],
  ['Memnagar', 'Ahmedabad', 23.0517, 72.5352],
  ['Satellite', 'Ahmedabad', 23.0276, 72.5212],
  ['Jodhpur', 'Ahmedabad', 23.0169, 72.5204],
  ['Prahladnagar', 'Ahmedabad', 23.0114, 72.5093, 'prahlad nagar'],
  ['Vejalpur', 'Ahmedabad', 23.0069, 72.5208],
  ['Jivraj Park', 'Ahmedabad', 23.0063, 72.5365],
  ['Juhapura', 'Ahmedabad', 23.0041, 72.5285],
  ['Makarba', 'Ahmedabad', 22.9963, 72.5043],
  ['Sarkhej', 'Ahmedabad', 22.9835, 72.5007],
  ['Vasna', 'Ahmedabad', 23.0020, 72.5472],
  ['Paldi', 'Ahmedabad', 23.0146, 72.5635],
  ['Ambawadi', 'Ahmedabad', 23.0226, 72.5491],
  ['Ellisbridge', 'Ahmedabad', 23.0234, 72.5649, 'ellis bridge'],
  ['Navrangpura', 'Ahmedabad', 23.0360, 72.5643],
  ['Naranpura', 'Ahmedabad', 23.0567, 72.5509],
  ['Usmanpura', 'Ahmedabad', 23.0495, 72.5673],

  // North
  ['Sola', 'Ahmedabad', 23.0692, 72.5111],
  ['Ghatlodia', 'Ahmedabad', 23.0756, 72.5497, 'ghatlodiya'],
  ['Chandlodia', 'Ahmedabad', 23.0848, 72.5512, 'chandlodiya'],
  ['Gota', 'Ahmedabad', 23.1010, 72.5408],
  ['Nava Vadaj', 'Ahmedabad', 23.0682, 72.5641, 'vadaj', 'new vadaj'],
  ['Ranip', 'Ahmedabad', 23.0766, 72.5764],
  ['Sabarmati', 'Ahmedabad', 23.0840, 72.5876],
  ['Motera', 'Ahmedabad', 23.0942, 72.5961],
  ['Chandkheda', 'Ahmedabad', 23.1101, 72.5811],

  // East and the old city
  ['Shahibaug', 'Ahmedabad', 23.0556, 72.5966, 'shahi baug'],
  ['Asarwa', 'Ahmedabad', 23.0472, 72.6088],
  ['Kalupur', 'Ahmedabad', 23.0292, 72.6003],
  ['Lal Darwaja', 'Ahmedabad', 23.0249, 72.5824, 'lal darwaza'],
  ['Naroda', 'Ahmedabad', 23.0733, 72.6508],
  ['Nikol', 'Ahmedabad', 23.0497, 72.6729],
  ['Bapunagar', 'Ahmedabad', 23.0384, 72.6305, 'bapu nagar'],
  ['Odhav', 'Ahmedabad', 23.0257, 72.6720],
  ['Vastral', 'Ahmedabad', 22.9949, 72.6624],
  ['Khokhra', 'Ahmedabad', 23.0008, 72.6186],
  ['Maninagar', 'Ahmedabad', 22.9977, 72.6067, 'mani nagar'],
  ['Kankaria', 'Ahmedabad', 23.0018, 72.5941],
  ['Isanpur', 'Ahmedabad', 22.9811, 72.6013],
  ['Ghodasar', 'Ahmedabad', 22.9785, 72.6102],
];

export const AREAS: Area[] = ROWS.map(([name, area, lat, lon, ...aliases]) => ({ name, area, lat, lon, aliases }));
