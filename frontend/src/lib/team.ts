export interface TeamMember {
  name: string;
  department: string;
  initials: string;
  role?: string;
}

export const PROJECT_CREDIT = 'Credit: Developed and Deployed by Tharun SR';

export const TEAM_MEMBERS: TeamMember[] = [
  {
    name: 'Tharun SR',
    department: '1st Year CSE (AIML)',
    initials: 'TS',
    role: 'Developer & Deployment',
  },
  {
    name: 'Noorsbha Patil',
    department: '1st Year Aero',
    initials: 'NP',
  },
  {
    name: 'Kavya',
    department: '1st Year CSE',
    initials: 'KA',
  },
  {
    name: 'Meghana',
    department: '1st Year CSE',
    initials: 'ME',
  },
  {
    name: 'Tejas',
    department: '1st Year CSE (AIML)',
    initials: 'TE',
  },
  {
    name: 'Khalandhar',
    department: '1st Year CSE',
    initials: 'KH',
  },
  {
    name: 'Thanusha',
    department: '1st Year CSE (AIML)',
    initials: 'TH',
  },
];
