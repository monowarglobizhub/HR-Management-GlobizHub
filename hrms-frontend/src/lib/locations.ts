// State/City + country data for registration and company settings.
// The company-wide clock format (12h/24h) is auto-detected from the country
// (India / US / Gulf → 12h; most of Europe & East Asia → 24h). Admins can
// always override it in Company Settings; the backend re-derives it whenever
// the location changes without an explicit override.

export interface IndiaStateCities {
  state: string;
  cities: string[];
}

export const INDIA_STATES: IndiaStateCities[] = [
  { state: 'Andhra Pradesh', cities: ['Visakhapatnam', 'Vijayawada', 'Guntur', 'Nellore', 'Kurnool', 'Tirupati', 'Rajahmundry', 'Kakinada'] },
  { state: 'Arunachal Pradesh', cities: ['Itanagar', 'Naharlagun', 'Pasighat', 'Ziro'] },
  { state: 'Assam', cities: ['Guwahati', 'Silchar', 'Dibrugarh', 'Jorhat', 'Nagaon', 'Tinsukia'] },
  { state: 'Bihar', cities: ['Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Darbhanga', 'Purnia'] },
  { state: 'Chhattisgarh', cities: ['Raipur', 'Bhilai', 'Bilaspur', 'Korba', 'Durg', 'Rajnandgaon'] },
  { state: 'Goa', cities: ['Panaji', 'Margao', 'Vasco da Gama', 'Mapusa'] },
  { state: 'Gujarat', cities: ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Gandhinagar', 'Bhavnagar', 'Jamnagar', 'Junagadh'] },
  { state: 'Haryana', cities: ['Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Yamunanagar', 'Rohtak', 'Hisar', 'Karnal'] },
  { state: 'Himachal Pradesh', cities: ['Shimla', 'Dharamshala', 'Solan', 'Mandi', 'Kullu'] },
  { state: 'Jharkhand', cities: ['Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro Steel City', 'Deoghar'] },
  { state: 'Karnataka', cities: ['Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi', 'Belagavi', 'Davanagere', 'Kalaburagi', 'Shivamogga'] },
  { state: 'Kerala', cities: ['Thiruvananthapuram', 'Kochi', 'Kozhikode', 'Thrissur', 'Kollam', 'Alappuzha', 'Kannur'] },
  { state: 'Madhya Pradesh', cities: ['Indore', 'Bhopal', 'Jabalpur', 'Gwalior', 'Ujjain', 'Sagar', 'Dewas'] },
  { state: 'Maharashtra', cities: ['Mumbai', 'Pune', 'Nagpur', 'Thane', 'Nashik', 'Aurangabad', 'Solapur', 'Kolhapur', 'Navi Mumbai', 'Amravati'] },
  { state: 'Manipur', cities: ['Imphal', 'Thoubal', 'Churachandpur'] },
  { state: 'Meghalaya', cities: ['Shillong', 'Tura', 'Jowai'] },
  { state: 'Mizoram', cities: ['Aizawl', 'Lunglei', 'Champhai'] },
  { state: 'Nagaland', cities: ['Kohima', 'Dimapur', 'Mokokchung'] },
  { state: 'Odisha', cities: ['Bhubaneswar', 'Cuttack', 'Rourkela', 'Brahmapur', 'Sambalpur'] },
  { state: 'Punjab', cities: ['Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala', 'Mohali', 'Bathinda'] },
  { state: 'Rajasthan', cities: ['Jaipur', 'Jodhpur', 'Udaipur', 'Kota', 'Ajmer', 'Bikaner', 'Alwar'] },
  { state: 'Sikkim', cities: ['Gangtok', 'Namchi', 'Gyalshing'] },
  { state: 'Tamil Nadu', cities: ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli', 'Erode', 'Vellore'] },
  { state: 'Telangana', cities: ['Hyderabad', 'Warangal', 'Nizamabad', 'Karimnagar', 'Ramagundam'] },
  { state: 'Tripura', cities: ['Agartala', 'Udaipur', 'Dharmanagar'] },
  { state: 'Uttar Pradesh', cities: ['Lucknow', 'Kanpur', 'Noida', 'Ghaziabad', 'Varanasi', 'Agra', 'Prayagraj', 'Meerut', 'Gorakhpur'] },
  { state: 'Uttarakhand', cities: ['Dehradun', 'Haridwar', 'Rishikesh', 'Roorkee', 'Haldwani'] },
  { state: 'West Bengal', cities: ['Kolkata', 'Howrah', 'Durgapur', 'Asansol', 'Siliguri', 'Bardhaman'] },
  { state: 'Delhi (NCT)', cities: ['New Delhi', 'Dwarka', 'Rohini', 'Saket', 'Karol Bagh', 'Connaught Place'] },
  { state: 'Jammu & Kashmir', cities: ['Srinagar', 'Jammu', 'Anantnag', 'Baramulla', 'Udhampur'] },
  { state: 'Ladakh', cities: ['Leh', 'Kargil'] },
  { state: 'Puducherry', cities: ['Puducherry', 'Karaikal', 'Mahe'] },
  { state: 'Chandigarh', cities: ['Chandigarh'] },
  { state: 'Andaman & Nicobar Islands', cities: ['Port Blair', 'Garacharma'] },
  { state: 'Dadra & Nagar Haveli and Daman & Diu', cities: ['Silvassa', 'Daman'] },
  { state: 'Lakshadweep', cities: ['Kavaratti'] },
];

export const COUNTRIES: string[] = [
  'India',
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
  'New Zealand',
  'United Arab Emirates',
  'Saudi Arabia',
  'Qatar',
  'Kuwait',
  'Oman',
  'Bahrain',
  'Singapore',
  'Malaysia',
  'Philippines',
  'Indonesia',
  'Pakistan',
  'Bangladesh',
  'Sri Lanka',
  'Nepal',
  'Egypt',
  'Nigeria',
  'Kenya',
  'South Africa',
  'Germany',
  'France',
  'Netherlands',
  'Spain',
  'Italy',
  'Switzerland',
  'Sweden',
  'Turkey',
  'China',
  'Japan',
  'South Korea',
  'Brazil',
  'Mexico',
  'Russia',
];

export type TimeFormat = '12h' | '24h';

// Countries that conventionally use the 12-hour clock
const TWELVE_HOUR_COUNTRIES = new Set([
  'india',
  'united states',
  'usa',
  'canada',
  'australia',
  'new zealand',
  'philippines',
  'pakistan',
  'bangladesh',
  'sri lanka',
  'nepal',
  'saudi arabia',
  'united arab emirates',
  'uae',
  'qatar',
  'kuwait',
  'bahrain',
  'oman',
  'egypt',
  'malaysia',
  'indonesia',
  'nigeria',
  'kenya',
]);

export function detectTimeFormat(country?: string | null): TimeFormat {
  if (!country) return '12h'; // India-first product default
  const normalized = String(country).trim().toLowerCase();
  return TWELVE_HOUR_COUNTRIES.has(normalized) ? '12h' : '24h';
}

export function formatClockLabel(f: TimeFormat): string {
  return f === '12h'
    ? '12-hour clock (e.g. 09:30 PM)'
    : '24-hour clock (e.g. 21:30)';
}
