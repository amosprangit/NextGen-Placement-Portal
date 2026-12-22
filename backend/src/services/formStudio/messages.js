const eligibilityText = (jd) => {
  const parts = [];
  if (jd.minCgpa) parts.push(`Minimum CGPA: ${jd.minCgpa}`);
  if (jd.batches?.length) parts.push(`Batch: ${jd.batches.join(', ')}`);
  if (jd.branches?.length) parts.push(`Branches: ${jd.branches.join(', ')}`);
  if (jd.maxBacklogs !== null && jd.maxBacklogs !== undefined) parts.push(`Max active backlogs: ${jd.maxBacklogs}`);
  return parts.join(' | ');
};

const buildFormTitle = (jd) => `Placement Registration - ${jd.company} (${jd.role})`;

const buildFormDescription = (jd) => {
  const lines = [`Registration for the campus drive by ${jd.company} for the role of ${jd.role}.`];
  if (jd.summary) lines.push(jd.summary);
  for (const [label, key] of [['Location', 'location'], ['Package', 'package'], ['Last date', 'deadline']]) {
    if (jd[key]) lines.push(`${label}: ${jd[key]}`);
  }
  if (eligibilityText(jd)) lines.push(`Eligibility: ${eligibilityText(jd)}`);
  lines.push('\nPlease fill in all required information accurately. ' +
    'A confirmation email will be sent to your college email after you submit.');
  return lines.join('\n');
};

const buildWhatsappMessage = (jd, formUrl, settings) => {
  const L = [
    `*📢 PLACEMENT DRIVE | ${jd.company.toUpperCase()}*`, '', 'Dear Students,', '',
    `Greetings from the *${settings.senderName}*! We are pleased to announce a campus placement opportunity with *${jd.company}*.`,
  ];
  if (jd.summary) L.push('', jd.summary);
  L.push('', `💼 *Role:* ${jd.role}`);
  if (jd.jobType) L.push(`🧾 *Type:* ${jd.jobType}`);
  if (jd.location) L.push(`📍 *Location:* ${jd.location}`);
  if (jd.package) L.push(`💰 *Package:* ${jd.package}`);

  const elig = [];
  if (jd.minCgpa) elig.push(`• Minimum CGPA: ${jd.minCgpa}`);
  if (jd.batches?.length) elig.push(`• Batch: ${jd.batches.join(', ')}`);
  if (jd.branches?.length) elig.push(`• Branches: ${jd.branches.join(', ')}`);
  if (jd.maxBacklogs !== null && jd.maxBacklogs !== undefined) elig.push(`• Active backlogs: max ${jd.maxBacklogs}`);
  if (elig.length) L.push('', '🎓 *Eligibility Criteria:*', ...elig);
  if (jd.skills?.length) L.push('', `🛠 *Key Skills:* ${jd.skills.join(', ')}`);
  if (jd.selectionProcess?.length) L.push('', `🧭 *Selection Process:* ${jd.selectionProcess.join(' ➜ ')}`);
  if (jd.deadline) L.push('', `⏳ *Last Date to Register:* ${jd.deadline}`);

  L.push('', '📝 *Register here:*', formUrl, '', '*Important Instructions:*',
    '• Fill the form carefully; only eligible students should apply.',
    '• Use your *college email ID* - a confirmation email will be sent to it.',
    'Wishing you all the very best! 🌟', '', 'Regards,', `*${settings.senderName}*`);
  if (settings.organisation) L.push(settings.organisation);
  return L.join('\n');
};

const whatsappShareUrl = (message) => `https://wa.me/?text=${encodeURIComponent(message)}`;

module.exports = { eligibilityText, buildFormTitle, buildFormDescription, buildWhatsappMessage, whatsappShareUrl };
