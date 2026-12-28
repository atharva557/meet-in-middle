// Places picked by Atharva · https://github.com/atharva557/meet-in-middle
// Our own picks (★ in the app). They get a head start over the ~1,100 places in
// places-open.json, which a script refreshes (`npm run fetch-places`). Every entry here should be somewhere a group
// of friends would actually sit down together. No takeaway counters, shops, hostel
// canteens, or anything inside the airport terminals.
//
// To add, fix or remove a place, edit one line. `npm run check-places` (also part of
// `npm run build`) rejects duplicates, positions outside the city box, and positions too
// far from a road for the router to use.
//
// Names and positions come from OpenStreetMap and the venues' public listings, checked
// December 2026. Places close and move, so give this list a read now and then.
//
// When several places share a spot (a mall and the cafés inside it) the earlier line
// wins, which is why malls come first.
import type { Venue, VenueKind } from '../graph/osm.ts';

type Row = [name: string, area: string, lat: number, lon: number];

const MALLS: Row[] = [
  ['Nexus Ahmedabad One', 'Vastrapur', 23.0398, 72.5312],
  ['Palladium Ahmedabad', 'Thaltej', 23.0581, 72.5209],
  ['Acropolis Mall', 'Thaltej', 23.0490, 72.5161],
  ['Himalaya Mall', 'Drive-In Road', 23.0468, 72.5310],
  ['Iscon Mega Mall', 'SG Highway', 23.0305, 72.5071],
  ['SoBo Center', 'South Bopal', 23.0172, 72.4754],
  ['Arved Transcube Plaza', 'Ranip', 23.0680, 72.5761],
  ['4D Square Mall', 'Motera', 23.1029, 72.5955],
  ['Vithhal The Mall', 'Chandkheda', 23.1067, 72.5982],
  ['Agora Mall', 'Bhat', 23.1185, 72.6246],
  ['10 Acres Mall', 'Raipur', 23.0152, 72.5966],
  ['Kanku Bag Mall', 'Vastral', 22.9998, 72.6581],
];

const CAFES: Row[] = [
  // Navrangpura, CG Road, Law Garden, Ambawadi
  ['Zen Cafe', 'Navrangpura', 23.0362, 72.5494],
  ['Unlocked', 'Navrangpura', 23.0330, 72.5577],
  ['Mleko', 'Navrangpura', 23.0405, 72.5529],
  ['Little French House', 'Navrangpura', 23.0397, 72.5618],
  ['Crush Coffee', 'CG Road', 23.0330, 72.5573],
  ['Tim Hortons', 'Navrangpura', 23.0329, 72.5580],
  ['Third Wave Coffee', 'Navrangpura', 23.0331, 72.5580],
  ['Loko by House of Makeba', 'CG Road', 23.0328, 72.5568],
  ['Cafe Maangi', 'CG Road', 23.0382, 72.5619],
  ['Coffee Stand', 'CG Road', 23.0359, 72.5611],
  ['The Chocolate Room', 'Mithakhali', 23.0328, 72.5653],
  ['Four Coffee', 'Law Garden', 23.0268, 72.5585],
  ['Starbucks', 'Law Garden', 23.0242, 72.5582],
  ['Wagh Bakri Tea Lounge', 'Ellis Bridge', 23.0200, 72.5604],
  ['Niro by Nini’s', 'Gulbai Tekra', 23.0267, 72.5529],
  ['The Project Cafe', 'Ambawadi', 23.0248, 72.5480],
  ['Tea Post', 'Ambawadi', 23.0213, 72.5530],
  ['Upper Crust Cafe', 'Vijay Cross Roads', 23.0412, 72.5486],
  ['The Cafe Baraco', 'Memnagar', 23.0445, 72.5505],
  ['Oven The Bakery & Cafe', 'Naranpura', 23.0538, 72.5590],
  // Bodakdev, Thaltej, Prahlad Nagar
  ['Mocha', 'Bodakdev', 23.0318, 72.5113],
  ['Starbucks', 'Bodakdev', 23.0320, 72.5108],
  ['Soul Square', 'Bodakdev', 23.0340, 72.5121],
  ['Roastery Cultur', 'Bodakdev', 23.0349, 72.5217],
  ['Crema Coffee Co.', 'Bodakdev', 23.0378, 72.5144],
  ['Brown Butter', 'Bodakdev', 23.0412, 72.5174],
  ['Kamla Cafe', 'Bodakdev', 23.0442, 72.5176],
  ['Starbucks', 'Palladium, Thaltej', 23.0576, 72.5215],
  ['Camilo Coffee', 'Sindhu Bhavan Road', 23.0455, 72.4917],
  ['Theobroma', 'Prahlad Nagar', 23.0117, 72.5054],
  // Science City, Sola, Gota
  ['The Chapter Four', 'Science City Road', 23.0725, 72.5151],
  ['Oven The Bakery & Cafe', 'Science City Road', 23.0763, 72.5087],
  ['Coffea', 'Science City Road', 23.0790, 72.5017],
  ['Caferita Cafe', 'Science City', 23.0814, 72.4985],
  ['Loko by House of Makeba', 'Science City Road', 23.0606, 72.5001],
  ['The Gyan Café', 'Gota', 23.1048, 72.5380],
  // Bopal, Ambli, Makarba
  ['Cafe Casino', 'South Bopal', 23.0240, 72.4716],
  ['Brew Spresso', 'South Bopal', 23.0169, 72.4730],
  ['Dunoara Cafe', 'Sindhu Bhavan Road', 23.0423, 72.4808],
  ['Beanzy Cafe', 'Makarba', 23.0128, 72.4858],
  ['Swat Coffee', 'Makarba', 23.0090, 72.4787],
  // Maninagar, Old City
  ['Charlie The Coffee Junction', 'Maninagar', 22.9951, 72.6048],
  ['Theobroma', 'Maninagar', 22.9952, 72.6005],
  ['Wiseguys Cafe', 'Maninagar', 22.9952, 72.6076],
  ['Green House, House of MG', 'Lal Darwaja', 23.0273, 72.5816],
  // Nikol, Naroda, Bapunagar, Vastral, Shahibaug
  ['Crush Coffee', 'Nikol', 23.0455, 72.6802],
  ['Coffee Stand', 'Nikol', 23.0382, 72.6773],
  ['The Soraa Rooftop Cafe', 'Nikol', 23.0613, 72.6716],
  ['Crush Culture Cafe', 'Naroda', 23.0876, 72.6840],
  ['Aristo Cafe', 'Bapunagar', 23.0386, 72.6291],
  ['Danny’s Coffee Bar', 'Vastral', 22.9984, 72.6571],
  ['Gupshup Delights', 'Shahibaug', 23.0567, 72.5990],
  // Chandkheda, Motera
  ['Cafe TT', 'Tapovan Circle', 23.1190, 72.6133],
  ['Huber & Holly', 'Chandkheda', 23.1105, 72.6031],
  ['The Chocolate Room', 'Motera', 23.1034, 72.5960],
];

const RESTAURANTS: Row[] = [
  // Navrangpura, CG Road, Ellis Bridge, Ashram Road
  ['Tomato’s', 'CG Road', 23.0266, 72.5575],
  ['Swati Snacks', 'Law Garden', 23.0244, 72.5590],
  ['Mirch Masala', 'CG Road', 23.0382, 72.5618],
  ['The House of Makeba', 'CG Road', 23.0328, 72.5569],
  ['Saffron', 'Navrangpura', 23.0329, 72.5586],
  ['Virasat-e-Curry', 'Navrangpura', 23.0308, 72.5480],
  ['Hocco Kitchen', 'Navrangpura', 23.0376, 72.5658],
  ['Cellad Eatery', 'Gulbai Tekra', 23.0301, 72.5475],
  ['Toran Dining Hall', 'Ashram Road', 23.0381, 72.5687],
  ['Sankalp', 'Ashram Road', 23.0375, 72.5702],
  ['China House, Hyatt Regency', 'Usmanpura', 23.0439, 72.5701],
  ['Patang Revolving Restaurant', 'Ashram Road', 23.0264, 72.5722],
  ['Udupi Shree Darshini', 'Ellis Bridge', 23.0231, 72.5718],
  ['Jai Jalaram Parotha House', 'Ellis Bridge', 23.0246, 72.5715],
  ['Gopi Dining Hall', 'Ellis Bridge', 23.0192, 72.5682],
  // Old City
  ['Agashiye, House of MG', 'Lal Darwaja', 23.0270, 72.5816],
  ['New Lucky Restaurant', 'Lal Darwaja', 23.0276, 72.5811],
  ['Chandravilas', 'Manek Chowk', 23.0244, 72.5894],
  // Vastrapur, Memnagar, Thaltej
  ['Chili’s, Nexus Ahmedabad One', 'Vastrapur', 23.0400, 72.5309],
  ['Peshawri, ITC Narmada', 'Vastrapur', 23.0298, 72.5300],
  ['Upri Manzil', 'Vastrapur', 23.0398, 72.5277],
  ['Saffron', 'Memnagar', 23.0465, 72.5362],
  ['Punjab Grill', 'Palladium, Thaltej', 23.0577, 72.5215],
  ['Burma Burma', 'Palladium, Thaltej', 23.0577, 72.5214],
  // Bodakdev, SG Highway, Sindhu Bhavan Road
  ['Gordhan Thal', 'SG Highway', 23.0360, 72.5111],
  ['Atithi Dining Hall', 'Bodakdev', 23.0381, 72.5138],
  ['Honest', 'Bodakdev', 23.0386, 72.5127],
  ['Little Italy', 'SG Highway', 23.0324, 72.5082],
  ['Neem Chowk', 'Bodakdev', 23.0326, 72.5047],
  ['Table Tales', 'Bodakdev', 23.0356, 72.5043],
  ['Hocco Kitchen', 'Sindhu Bhavan Road', 23.0392, 72.5100],
  ['The House of Makeba', 'Sindhu Bhavan Road', 23.0396, 72.5051],
  ['@Mango', 'Sindhu Bhavan Road', 23.0400, 72.5021],
  // Satellite, Prahlad Nagar, Ambawadi, Vasna
  ['Atrangi', 'Prahlad Nagar', 23.0145, 72.5174],
  ['Mirch Masala', 'Satellite', 23.0188, 72.5190],
  ['Desi Rasoi', 'Satellite', 23.0128, 72.5213],
  ['Jassi De Parathe', 'Prahlad Nagar', 23.0124, 72.5110],
  ['Amritsar Haveli', 'Prahlad Nagar', 23.0120, 72.5115],
  ['La Milano Pizzeria', 'Prahlad Nagar', 23.0116, 72.5052],
  ['Vaani – A Southern Tale', 'Ambawadi', 23.0164, 72.5382],
  ['Rajwadu', 'Jivraj Park', 23.0042, 72.5398],
  ['Vishalla', 'Vasna', 22.9936, 72.5357],
  // Bopal, Ambli
  ['1980 – A Royal Culinary Experience', 'Sindhu Bhavan Road', 23.0435, 72.4817],
  ['Sankalp Signature', 'Sindhu Bhavan Road', 23.0434, 72.4817],
  ['Dolce Vita Ristorante', 'Ambli', 23.0523, 72.4787],
  ['Swati Snacks', 'One42, Ambli', 23.0303, 72.4928],
  ['Jalaram Parotha House', 'Ambli-Bopal Road', 23.0285, 72.4767],
  ['La Patron', 'South Bopal', 23.0228, 72.4717],
  ['Angat 22', 'South Bopal', 23.0227, 72.4717],
  ['Dakshin Bhojnam', 'South Bopal', 23.0240, 72.4705],
  ['Hocco Eatery', 'South Bopal', 23.0176, 72.4751],
  ['Honest', 'Bopal', 23.0309, 72.4651],
  // Science City, Sola, Gota
  ['The House of Makeba', 'Science City Road', 23.0751, 72.5097],
  ['O’Vanta by House of Makeba', 'Science City Road', 23.0606, 72.5000],
  ['Hocco Kitchen', 'Science City Road', 23.0712, 72.5181],
  ['Aam Panna', 'Science City Road', 23.0713, 72.5177],
  ['A Magic Masala', 'Science City Road', 23.0725, 72.5149],
  ['Cannella by Two Cloves', 'Science City', 23.0879, 72.4933],
  ['Black Bagheera', 'Sola', 23.0870, 72.5268],
  ['Dakshin Bhojnam', 'Gota', 23.1037, 72.5338],
  ['Myriad 2', 'Gota', 23.1012, 72.5493],
  // Maninagar, Kankaria, Isanpur
  ['Mirch Masala', 'Maninagar', 22.9974, 72.6054],
  ['Sankalp', 'Maninagar', 22.9969, 72.6043],
  ['Pizzaiiolo', 'Maninagar', 22.9955, 72.6052],
  ['Hocco Kitchen', 'Maninagar', 22.9992, 72.6082],
  ['Shree Annapurna Corner', 'Maninagar', 22.9978, 72.6040],
  ['Mad Over Grills', 'Kankaria', 23.0013, 72.5995],
  ['Hocco Eatery', 'Isanpur', 22.9835, 72.5995],
  // Nikol, Naroda, Odhav
  ['Table Tales', 'Nikol', 23.0385, 72.6774],
  ['Barbeque Nation', 'Nikol', 23.0385, 72.6775],
  ['Jeeman by Shivshakti Dhaba', 'Nikol', 23.0385, 72.6775],
  ['1944 The Hocco Kitchen', 'Nikol', 23.0381, 72.6773],
  ['Pizzaiiolo', 'Nikol', 23.0430, 72.6774],
  ['South Masala', 'Odhav', 23.0173, 72.6703],
  ['Kahani Restaurant', 'Naroda', 23.0638, 72.6775],
  ['Beeji Restaurant', 'Naroda', 23.0719, 72.6893],
  ['Saras Che!', 'Naroda', 23.0716, 72.6893],
  ['Honest', 'Naroda Road', 23.0510, 72.6441],
  // Ranip, Chandkheda, Motera
  ['Dosawala', 'Ranip', 23.0682, 72.5762],
  ['Mirch Masala', 'Chandkheda', 23.1067, 72.5982],
  ['Saffron, Ramada', 'Motera', 23.0954, 72.5997],
  ['Pizzaiiolo', 'Chandkheda', 23.1157, 72.6112],
  ['Temptt', 'Tapovan Circle', 23.1190, 72.6133],
  ['The House of Makeba', 'Bhat', 23.1171, 72.6283],
];

/** Street food and quick bites. The "Restaurant" choice includes these. */
const QUICK_BITES: Row[] = [
  ['Manek Chowk Night Market', 'Old City', 23.0233, 72.5889],
  ['Happy Street', 'Law Garden', 23.0246, 72.5603],
  ['Natural Ice Cream', 'Law Garden Road', 23.0329, 72.5655],
  ['Prince Bhaji Pav', 'Maninagar', 22.9950, 72.6050],
  ['Vadilal Hangout', 'Vastral', 22.9996, 72.6580],
  ['McDonald’s', 'Raipur', 23.0142, 72.5974],
  ['McDonald’s', 'Panchvati', 23.0221, 72.5568],
  ['McDonald’s', 'Vijay Cross Roads', 23.0424, 72.5487],
  ['McDonald’s', 'Ashram Road', 23.0318, 72.5702],
  ['McDonald’s', 'SG Highway', 23.0244, 72.5073],
  ['McDonald’s', 'Bopal', 23.0259, 72.4762],
  ['Domino’s', 'CTM', 22.9912, 72.6324],
];

/**
 * Generated places to leave out: closed, not somewhere to meet, or a second listing of one of
 * ours. Write the name as the app shows it. Survives every refresh of places-open.json.
 */
export const HIDDEN: string[] = [
  'C-cure Invisible Grille', 'Thomas Cook', 'The Cooking Culture Class', 'Woofern.com', 'Prithvi art celebration',
  'Talod Instaserrve', 'Tech & Train', 'Shyam Enclave', 'MadovergrillsManjalpur', 'Mysore palace morbi',
  'Haveli. .Restaurant.And.Cafe', 'Lithosphere Uc', 'Patang Re-Evolve',
];

const rows = (kind: VenueKind, list: Row[]): Venue[] =>
  list.map(([name, area, lat, lon]) => ({ name, kind, area, lat, lon, pick: true }));

export const PLACES: Venue[] = [
  ...rows('mall', MALLS),
  ...rows('cafe', CAFES),
  ...rows('restaurant', RESTAURANTS),
  ...rows('food', QUICK_BITES),
];
