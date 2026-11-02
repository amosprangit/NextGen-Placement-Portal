const asyncHandler = require("express-async-handler");
const crypto = require("crypto");
const ExcelJS = require("exceljs");
const User = require("../models/User");
const StudentProfile = require("../models/StudentProfile");
const { sendResponse, ApiError } = require("../utils/apiResponse");
const { ROLES } = require("../config/constants");
const { sendMail } = require("../utils/mailer");

// ------------------------------------------------------------------
// Config
// ------------------------------------------------------------------

// bcrypt hashing is CPU-heavy, so keep one upload to a sane size.
// Need more? Split the sheet into several files.
const MAX_ROWS = 300;

// Must match src/lib/courseOptions.js on the frontend so the admin
// "filter by course" dropdown keeps working for imported students.
const COURSES = [
  "BCA",
  "MCA",
  "B.Tech",
  "M.Tech",
  "B.Sc",
  "M.Sc",
  "BBA",
  "MBA",
  "B.Com",
  "Other",
];

// The set-password link emailed to imported students stays valid this long.
const INVITE_VALID_DAYS = 7;

// Column definitions. `aliases` are matched after lowercasing and stripping
// everything except letters/digits, so "Roll No.", "roll_no" and "ROLLNO"
// are all treated the same. Column ORDER in the sheet does not matter.
const COLUMNS = [
  {
    key: "name",
    header: "Name",
    required: true,
    aliases: ["name", "studentname", "fullname", "candidatename"],
  },
  {
    key: "email",
    header: "Email",
    required: true,
    aliases: ["email", "emailid", "emailaddress", "mail"],
  },
  {
    key: "rollNumber",
    header: "Roll Number",
    required: true,
    aliases: [
      "rollnumber",
      "rollno",
      "roll",
      "rollnum",
      "enrollmentno",
      "enrollmentnumber",
      "regno",
      "registrationno",
      "registrationnumber",
      "universityrollno",
      "admissionno",
      "studentid",
      "erpno",
      "erpnumber",
      "erpid",
    ],
  },
  {
    key: "course",
    header: "Course",
    required: true,
    aliases: ["course", "program", "programme", "degree", "coursename"],
  },
  {
    key: "branch",
    header: "Branch",
    required: true,
    aliases: [
      "branch",
      "specialization",
      "specialisation",
      "stream",
      "department",
      "dept",
      "discipline",
    ],
  },
  {
    key: "batch",
    header: "Batch",
    required: true,
    aliases: [
      "batch",
      "batchyear",
      "passoutyear",
      "passoutbatch",
      "graduationyear",
      "passingyear",
      "yearofpassing",
      "yearofgraduation",
      "passout",
    ],
  },
  { key: "semester", header: "Semester", aliases: ["semester", "sem"] },
  { key: "className", header: "Class", aliases: ["class", "classname"] },
  {
    key: "section",
    header: "Section",
    aliases: ["section", "sec", "groupname", "group"],
  },
  { key: "cgpa", header: "CGPA", aliases: ["cgpa", "gpa"] },
  {
    key: "backlogs",
    header: "Backlogs",
    aliases: ["backlogs", "backlog", "arrears"],
  },
  {
    key: "phone",
    header: "Phone",
    aliases: [
      "phone",
      "phoneno",
      "telephone",
      "telephonenumber",
      "mobile",
      "mobileno",
      "contact",
      "contactnumber",
    ],
  },
  { key: "gender", header: "Gender", aliases: ["gender", "sex"] },
  {
    key: "dateOfBirth",
    header: "Date of Birth",
    aliases: ["dateofbirth", "dob", "birthdate"],
  },
  { key: "address", header: "Address", aliases: ["address"] },
];

const normalizeHeader = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// ------------------------------------------------------------------
// Cell / value helpers
// ------------------------------------------------------------------

// ExcelJS can hand back strings, numbers, Dates, hyperlink objects
// ({ text, hyperlink } — common for email cells), rich text, or formula
// results. Flatten all of them to a trimmed string.
const cellText = (v) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if (v.richText)
      return v.richText
        .map((r) => r.text)
        .join("")
        .trim();
    if (v.text !== undefined) return cellText(v.text);
    if (v.result !== undefined) return cellText(v.result);
    if (v.error) return "";
    return "";
  }
  return String(v).trim();
};

const parseDate = (raw) => {
  if (raw instanceof Date) return raw;
  const s = cellText(raw);
  if (!s) return undefined;
  // dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy (the usual Indian format)
  const m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (m) {
    const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

const GENDER_MAP = {
  m: "male",
  male: "male",
  f: "female",
  female: "female",
  o: "other",
  other: "other",
  prefernottosay: "prefer_not_to_say",
};

const COURSE_LOOKUP = new Map(COURSES.map((c) => [normalizeHeader(c), c]));

const generateTempPassword = () => {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set) => set[crypto.randomInt(set.length)];
  // 1 upper + 6 lower + 2 digits — satisfies the portal's password rules
  return (
    pick(upper) +
    Array.from({ length: 6 }, () => pick(lower)).join("") +
    pick(digits) +
    pick(digits)
  );
};

const isSmtpConfigured = () =>
  Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS,
  );

// ------------------------------------------------------------------
// Row validation: raw strings -> clean data or a list of problems
// ------------------------------------------------------------------

// "2027" -> 2027, "2023-2027" -> 2027, "2023-27" -> 2027, anything else -> null
const parseBatchYear = (value) => {
  const s = String(value || "").trim();
  if (/^\d{4}$/.test(s)) return Number(s);
  const m = s.match(/(20\d{2})\s*(?:-|–|\/|to)\s*(\d{4}|\d{2})\b/i);
  if (m) {
    const end =
      m[2].length === 2 ? Number(`${m[1].slice(0, 2)}${m[2]}`) : Number(m[2]);
    if (end >= Number(m[1])) return end;
  }
  return null;
};

// `defaults` = Course / Branch / Batch picked by the admin on the upload
// screen; used for any row whose sheet value is blank (or, for Batch,
// can't be read as a year).
const validateRow = (raw, defaults = {}) => {
  const errors = [];
  const d = {};

  d.name = raw.name;
  if (!d.name) errors.push("Name is missing");
  else if (d.name.length > 100)
    errors.push("Name is longer than 100 characters");

  d.email = raw.email.toLowerCase();
  if (!d.email) errors.push("Email is missing");
  else if (!/^\S+@\S+\.\S+$/.test(d.email))
    errors.push(`Invalid email "${raw.email}"`);

  d.rollNumber = raw.rollNumber.toUpperCase();
  if (!d.rollNumber) errors.push("Roll number is missing");

  const courseValue = raw.course || defaults.course || "";
  if (!courseValue) errors.push("Course is missing");
  else {
    const course = COURSE_LOOKUP.get(normalizeHeader(courseValue));
    if (!course)
      errors.push(
        `Course "${courseValue}" must be one of: ${COURSES.join(", ")}`,
      );
    else d.course = course;
  }

  d.branch = raw.branch || defaults.branch || "";
  if (!d.branch) errors.push("Branch is missing");

  const batch = parseBatchYear(raw.batch) || Number(defaults.batch) || null;
  if (!batch)
    errors.push(
      raw.batch
        ? `Batch "${raw.batch}" is not a year like 2027 or 2023-2027`
        : "Batch is missing",
    );
  else if (!Number.isInteger(batch) || batch < 2000 || batch > 2100)
    errors.push(`Batch "${batch}" must be a year like 2027`);
  else d.batch = batch;

  if (raw.semester) {
    const sem = Number(raw.semester);
    if (!Number.isInteger(sem) || sem < 1 || sem > 12)
      errors.push(`Semester "${raw.semester}" must be 1–12`);
    else d.semester = sem;
  }

  if (raw.cgpa) {
    const cgpa = Number(raw.cgpa);
    if (Number.isNaN(cgpa) || cgpa < 0 || cgpa > 10)
      errors.push(`CGPA "${raw.cgpa}" must be between 0 and 10`);
    else d.cgpa = cgpa;
  }

  if (raw.backlogs) {
    const b = Number(raw.backlogs);
    if (!Number.isInteger(b) || b < 0)
      errors.push(`Backlogs "${raw.backlogs}" must be 0 or more`);
    else d.backlogs = b;
  }

  if (raw.gender) {
    const g = GENDER_MAP[normalizeHeader(raw.gender)];
    if (!g)
      errors.push(
        `Gender "${raw.gender}" must be male, female, other or prefer not to say`,
      );
    else d.gender = g;
  }

  if (raw.dateOfBirthRaw !== undefined && cellText(raw.dateOfBirthRaw)) {
    const dob = parseDate(raw.dateOfBirthRaw);
    if (!dob)
      errors.push(
        `Date of birth "${cellText(raw.dateOfBirthRaw)}" is not a valid date (use dd/mm/yyyy)`,
      );
    else d.dateOfBirth = dob;
  }

  if (raw.className) d.className = raw.className;
  if (raw.section) d.section = raw.section;
  if (raw.phone) d.phone = raw.phone;
  if (raw.address) d.address = raw.address;

  return { errors, data: d };
};

// ------------------------------------------------------------------
// Sheet parsing
// ------------------------------------------------------------------

const parseWorkbook = async (buffer, defaults = {}) => {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new ApiError(
      400,
      "Could not read this file. Please upload a valid .xlsx Excel file.",
    );
  }

  const sheet =
    workbook.worksheets.find((ws) => ws.name !== "Instructions") ||
    workbook.worksheets[0];
  if (!sheet) throw new ApiError(400, "The Excel file has no sheets.");

  // Find the header row: the row (among the first 10) that matches the most
  // known columns. Handles sheets that have a title/blank row above the headers.
  const mapHeaders = (rowNumber) => {
    const cells = [];
    sheet.getRow(rowNumber).eachCell((cell, colNumber) => {
      cells.push({
        colNumber,
        text: cellText(cell.value),
        norm: normalizeHeader(cellText(cell.value)),
      });
    });
    const map = {};
    // pass 1: exact alias match
    cells.forEach(({ colNumber, norm }) => {
      const col = COLUMNS.find((c) => c.aliases.includes(norm));
      if (col && !map[col.key]) map[col.key] = colNumber;
    });
    // pass 2: header merely CONTAINS a longer alias ("University Roll Number",
    // "Department / Branch"). Only fills columns that pass 1 didn't find.
    cells.forEach(({ colNumber, norm }) => {
      if (!norm || Object.values(map).includes(colNumber)) return;
      const col = COLUMNS.find(
        (c) =>
          !map[c.key] &&
          c.aliases.some((a) => a.length >= 5 && norm.includes(a)),
      );
      if (col) map[col.key] = colNumber;
    });
    return { map, cells };
  };

  let headerRowNumber = 1;
  let best = mapHeaders(1);
  for (let r = 2; r <= Math.min(10, sheet.rowCount); r += 1) {
    const candidate = mapHeaders(r);
    if (Object.keys(candidate.map).length > Object.keys(best.map).length) {
      best = candidate;
      headerRowNumber = r;
    }
  }
  const colIndexByKey = best.map;

  const missing = COLUMNS.filter(
    (c) => c.required && !colIndexByKey[c.key] && !defaults[c.key],
  ).map((c) => c.header);
  if (missing.length) {
    const found =
      best.cells
        .map((c) => c.text)
        .filter(Boolean)
        .join(", ") || "(none — is the sheet empty?)";
    throw new ApiError(
      400,
      `Missing required column(s): ${missing.join(", ")}. Headers found in row ${headerRowNumber}: ${found}. Rename them to match the template, or choose a default for Course / Branch / Batch on the upload screen.`,
    );
  }

  const rows = [];
  for (let r = headerRowNumber + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const raw = {};
    let hasAny = false;

    COLUMNS.forEach((c) => {
      const idx = colIndexByKey[c.key];
      const value = idx ? row.getCell(idx).value : undefined;
      if (c.key === "dateOfBirth") {
        raw.dateOfBirthRaw = value;
        if (cellText(value)) hasAny = true;
      } else {
        raw[c.key] = cellText(value);
        if (raw[c.key]) hasAny = true;
      }
    });

    if (hasAny) rows.push({ rowNumber: r, raw }); // skip fully blank rows
  }

  return rows;
};

// ------------------------------------------------------------------
// @route  POST /api/students/import
// @access Private (admin)
// multipart/form-data: file=<.xlsx>, sendEmails=true|false
// ------------------------------------------------------------------
const importStudents = asyncHandler(async (req, res) => {
  if (!req.file)
    throw new ApiError(
      400,
      'Please attach an Excel (.xlsx) file in the "file" field.',
    );

  const sendEmails = String(req.body.sendEmails) === "true";
  const defaults = {
    course: String(req.body.defaultCourse || "").trim(),
    branch: String(req.body.defaultBranch || "").trim(),
    batch: String(req.body.defaultBatch || "").trim(),
  };
  const parsedRows = await parseWorkbook(req.file.buffer, defaults);

  if (parsedRows.length === 0)
    throw new ApiError(400, "No student rows found below the header row.");
  if (parsedRows.length > MAX_ROWS) {
    throw new ApiError(
      400,
      `Too many rows (${parsedRows.length}). Please upload at most ${MAX_ROWS} students at a time.`,
    );
  }

  const failed = []; // bad data — admin must fix the sheet
  const skipped = []; // valid, but already exists / duplicated in the file
  const candidates = [];

  // 1. Validate every row
  parsedRows.forEach(({ rowNumber, raw }) => {
    const { errors, data } = validateRow(raw, defaults);
    if (errors.length) {
      failed.push({
        row: rowNumber,
        email: raw.email,
        rollNumber: raw.rollNumber,
        reason: errors.join("; "),
      });
    } else {
      candidates.push({ rowNumber, data });
    }
  });

  // 2. Duplicates inside the file itself (first occurrence wins)
  const seenEmails = new Set();
  const seenRolls = new Set();
  const unique = [];
  candidates.forEach((c) => {
    if (seenEmails.has(c.data.email)) {
      skipped.push({
        row: c.rowNumber,
        email: c.data.email,
        rollNumber: c.data.rollNumber,
        reason: "Duplicate email earlier in this file",
      });
    } else if (seenRolls.has(c.data.rollNumber)) {
      skipped.push({
        row: c.rowNumber,
        email: c.data.email,
        rollNumber: c.data.rollNumber,
        reason: "Duplicate roll number earlier in this file",
      });
    } else {
      seenEmails.add(c.data.email);
      seenRolls.add(c.data.rollNumber);
      unique.push(c);
    }
  });

  // 3. Already in the database? (two queries total, not one per row)
  const [existingUsers, existingProfiles] = await Promise.all([
    User.find({ email: { $in: unique.map((c) => c.data.email) } }).select(
      "email",
    ),
    StudentProfile.find({
      rollNumber: { $in: unique.map((c) => c.data.rollNumber) },
    }).select("rollNumber"),
  ]);
  const existingEmailSet = new Set(existingUsers.map((u) => u.email));
  const existingRollSet = new Set(existingProfiles.map((p) => p.rollNumber));

  const toCreate = [];
  unique.forEach((c) => {
    if (existingEmailSet.has(c.data.email)) {
      skipped.push({
        row: c.rowNumber,
        email: c.data.email,
        rollNumber: c.data.rollNumber,
        reason: "An account with this email already exists",
      });
    } else if (existingRollSet.has(c.data.rollNumber)) {
      skipped.push({
        row: c.rowNumber,
        email: c.data.email,
        rollNumber: c.data.rollNumber,
        reason: "This roll number is already registered",
      });
    } else {
      toCreate.push(c);
    }
  });

  // 4. Create User + StudentProfile for each remaining row (10 at a time)
  const created = [];
  const inviteLinks = new Map(); // email -> set-password URL (only used for emails)
  const clientBase = (process.env.CLIENT_URL || "")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");

  const createOne = async ({ rowNumber, data }) => {
    let user = null;
    try {
      const tempPassword = generateTempPassword();
      const rawToken = crypto.randomBytes(32).toString("hex");

      // The invite link reuses the portal's existing reset-password flow,
      // just with a longer expiry than the 30-minute "forgot password" one.
      user = await User.create({
        name: data.name,
        email: data.email,
        password: tempPassword, // hashed by the User pre-save hook
        role: ROLES.STUDENT,
        resetPasswordTokenHash: crypto
          .createHash("sha256")
          .update(rawToken)
          .digest("hex"),
        resetPasswordExpires: new Date(
          Date.now() + INVITE_VALID_DAYS * 24 * 60 * 60 * 1000,
        ),
      });

      await StudentProfile.create({
        user: user._id,
        rollNumber: data.rollNumber,
        course: data.course,
        branch: data.branch,
        batch: data.batch,
        semester: data.semester,
        className: data.className,
        section: data.section,
        cgpa: data.cgpa,
        backlogs: data.backlogs,
        phone: data.phone,
        gender: data.gender,
        dateOfBirth: data.dateOfBirth,
        address: data.address,
      });

      inviteLinks.set(data.email, `${clientBase}/reset-password/${rawToken}`);
      created.push({
        row: rowNumber,
        name: data.name,
        email: data.email,
        rollNumber: data.rollNumber,
        tempPassword,
      });
    } catch (err) {
      // No transactions on a standalone MongoDB — undo the half-created user by hand.
      if (user) await User.findByIdAndDelete(user._id).catch(() => {});
      failed.push({
        row: rowNumber,
        email: data.email,
        rollNumber: data.rollNumber,
        reason:
          err.code === 11000 ? "Duplicate email or roll number" : err.message,
      });
    }
  };

  for (let i = 0; i < toCreate.length; i += 10) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(toCreate.slice(i, i + 10).map(createOne));
  }

  created.sort((a, b) => a.row - b.row);
  failed.sort((a, b) => a.row - b.row);
  skipped.sort((a, b) => a.row - b.row);

  const emailsQueued = sendEmails && isSmtpConfigured() && created.length > 0;

  sendResponse(res, 200, {
    message: `Import finished: ${created.length} created, ${skipped.length} skipped, ${failed.length} failed.`,
    data: {
      summary: {
        totalRows: parsedRows.length,
        created: created.length,
        skipped: skipped.length,
        failed: failed.length,
      },
      created,
      skipped,
      failed,
      emailsQueued,
      smtpConfigured: isSmtpConfigured(),
    },
  });

  // 5. Welcome emails go out AFTER the response so the admin isn't left waiting.
  if (emailsQueued) {
    setImmediate(async () => {
      for (const s of created) {
        try {
          const link = inviteLinks.get(s.email);
          // eslint-disable-next-line no-await-in-loop
          await sendMail({
            to: s.email,
            subject: "Your NextGen CareerConnect account is ready",
            html: `<p>Hi ${s.name.split(" ")[0]},</p>
<p>The placement cell has created your NextGen CareerConnect account (roll number <b>${s.rollNumber}</b>).</p>
<p>Click the link below to set your password and log in. The link is valid for ${INVITE_VALID_DAYS} days.</p>
<p><a href="${link}">${link}</a></p>
<p>After logging in, please complete your profile and upload your resume.</p>
<p>— University Placement Cell</p>`,
          });
        } catch (err) {
          console.error(
            `[bulk-import] email failed for ${s.email}:`,
            err.message,
          );
        }
      }
    });
  }
});

// ------------------------------------------------------------------
// @route  GET /api/students/import/template
// @access Private (admin) — downloadable .xlsx with the expected headers
// ------------------------------------------------------------------
const downloadTemplate = asyncHandler(async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NextGen CareerConnect";

  const sheet = workbook.addWorksheet("Students", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.max(14, c.header.length + 4),
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    name: "Riya Sharma",
    email: "riya.sharma@example.com",
    rollNumber: "21CS1001",
    course: "B.Tech",
    branch: "Computer Science",
    batch: 2027,
    semester: 6,
    className: "TY-A",
    section: "A",
    cgpa: 8.4,
    backlogs: 0,
    phone: "9876543210",
    gender: "female",
    dateOfBirth: "15/08/2004",
    address: "Jaipur, Rajasthan",
  });
  // Keep Roll Number / Phone as text so Excel doesn't strip leading zeros.
  ["rollNumber", "phone"].forEach((key) => {
    sheet.getColumn(key).numFmt = "@";
  });

  const info = workbook.addWorksheet("Instructions");
  info.getColumn(1).width = 110;
  [
    "HOW TO USE THIS TEMPLATE",
    '1. Fill one student per row on the "Students" sheet. Delete the example row.',
    `2. Required columns: ${COLUMNS.filter((c) => c.required)
      .map((c) => c.header)
      .join(", ")}.`,
    `3. Course must be one of: ${COURSES.join(", ")}.`,
    "4. Batch is the graduating year (e.g. 2027). Semester 1–12. CGPA 0–10.",
    "5. Gender: male / female / other / prefer not to say. Date of Birth: dd/mm/yyyy.",
    `6. Maximum ${MAX_ROWS} students per file. Save as .xlsx (not .xls or .csv).`,
    "7. Column order does not matter, but keep the header names in row 1.",
  ].forEach((line, i) => {
    const row = info.addRow([line]);
    if (i === 0) row.font = { bold: true };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="student-import-template.xlsx"',
  );
  res.send(Buffer.from(buffer));
});

module.exports = { importStudents, downloadTemplate };
