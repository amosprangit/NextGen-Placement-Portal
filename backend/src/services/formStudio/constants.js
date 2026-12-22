// Shared constants for the Form Studio (Google Forms automation for placement drives).

const SCOPES = [
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
];

// Added as editor on EVERY new form (same behaviour as the original Form Studio).
// Override with FORM_STUDIO_ALWAYS_EDITORS="a@x.com,b@y.com" (empty string = nobody).
const DEFAULT_ALWAYS_EDITORS = ['yashu.s@ctpl.io', '25csa3bc093@vgu.ac.in'];
const getAlwaysEditors = () => {
  const raw = process.env.FORM_STUDIO_ALWAYS_EDITORS;
  if (raw === undefined) return DEFAULT_ALWAYS_EDITORS;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
};

const DEFAULT_SETTINGS = Object.freeze({
  organisation: '',
  senderName: 'Training & Placement Cell, NextGen',
  contactLine: 'For queries, reply to this email or contact the Placement Cell.',
  colleges: ['VGU - Jaipur', 'APG - Shimla', 'SGC - Mohali', 'RBU - Punjab'],
  defaultBranches: ['CSE', 'CSA', 'Management Studies', 'Journalism & Mass-Communication'],
  courses: ['BBA', 'BCA', 'B.TECH', 'BJMC', 'B.COM', 'MJMC', 'MBA', 'MCA'],
  collaborators: [],
  responderAccess: 'ANYONE', // ANYONE | NONE
  sendEmails: true,
  pollSeconds: 60,
  claudeModel: 'claude-sonnet-5-5',
});

const KNOWN_SKILLS = [
  'Python', 'Java', 'JavaScript', 'TypeScript', 'React', 'Angular', 'Node.js',
  'Flutter', 'Kotlin', 'Swift', 'C++', 'C#', '.NET', 'Go', 'Rust', 'PHP',
  'SQL', 'MySQL', 'MongoDB', 'PostgreSQL', 'AWS', 'Azure', 'GCP', 'Docker',
  'Kubernetes', 'Git', 'Django', 'Flask', 'Spring Boot', 'Machine Learning',
  'Data Science', 'Data Structures', 'Algorithms', 'Power BI', 'Tableau',
  'Excel', 'HTML', 'CSS', 'DevOps', 'Cyber Security', 'Selenium', 'Testing',
];

// These are also ordinary English words ("go-getter", "excel in", "swift action").
// The old Python parser matched them case-insensitively, which wrongly added "Go" to
// business-development JDs. They now only match when written with a capital letter.
const CASE_SENSITIVE_SKILLS = new Set(['Go', 'Rust', 'Swift', 'Flask', 'Excel', 'Testing']);

const MAX_STRIKES = 3; // permanent per-student failures before we stop retrying that student
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const EMAIL_FIND_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

module.exports = {
  SCOPES,
  getAlwaysEditors,
  DEFAULT_SETTINGS,
  KNOWN_SKILLS,
  CASE_SENSITIVE_SKILLS,
  MAX_STRIKES,
  EMAIL_RE,
  EMAIL_FIND_RE,
};
