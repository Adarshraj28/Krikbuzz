/** Squad data for the demo teams. Unknown teams get deterministic generated squads. */

export const TEAM_SQUADS: Record<string, string[]> = {
  'Mumbai Titans': [
    'Arjun Mehta',
    'Rohan Kapoor',
    'Vikram Singh',
    'Aditya Rao',
    'Kabir Sharma',
    'Dev Patel',
    'Ishaan Verma',
    'Rahul Nair',
    'Sameer Khan',
    'Nikhil Joshi',
    'Yash Deshmukh',
  ],
  'Chennai Chargers': [
    'Karthik Iyer',
    'Suresh Menon',
    'Aravind Pillai',
    'Manoj Kumar',
    'Pranav Reddy',
    'Vignesh Rao',
    'Deepak Shetty',
    'Sanjay Balaji',
    'Harsha Vardhan',
    'Ravi Chandran',
    'Ajay Srinivas',
  ],
};

export function squadFor(team: string): string[] {
  if (TEAM_SQUADS[team]) return TEAM_SQUADS[team];
  return Array.from({ length: 11 }, (_, i) => `${team} Player ${i + 1}`);
}

/** Player indices used as bowlers, in rotation order. */
export const BOWLER_ORDER = [7, 8, 9, 10, 5];

export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0][0]} ${parts[parts.length - 1]}`;
}
