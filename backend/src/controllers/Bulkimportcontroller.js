const asyncHandler = require("express-async-handler");
const crypto = require("crypto");
const ExcelJS = require("exceljs");

const User = require("../models/User");
const StudentProfile = require("../models/StudentProfile");
const { sendResponse, ApiError } = require("../utils/apiResponse");
const { ROLES } = require("../config/constants");
const { sendMail } = require("../utils/mailer");

// --------------------------------------------------
// Configuration
// --------------------------------------------------

const MAX_ROWS = 400;
const INVITE_VALID_DAYS = 7;

const COURSES = ["BCA", "MCA", "B.Tech", "BBA", "MBA", "BJMC", "MJMC"];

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
    aliases: [
      "course",
      "program",
      "programme",
      "degree",
      "coursename",
      "batchname",
    ],
  },
  {
    key: "branch",
    header: "Branch",
    required: false,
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
    required: false,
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
  {
    key: "semester",
    header: "Semester",
    aliases: ["semester", "sem", "studentsession"],
  },
  {
    key: "className",
    header: "Class",
    aliases: ["class", "classname"],
  },
  {
    key: "section",
    header: "Section",
    aliases: ["section", "sec", "groupname", "group"],
  },
  {
    key: "cgpa",
    header: "CGPA",
    aliases: ["cgpa", "gpa"],
  },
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
  {
    key: "gender",
    header: "Gender",
    aliases: ["gender", "sex"],
  },
  {
    key: "dateOfBirth",
    header: "Date of Birth",
    aliases: ["dateofbirth", "dob", "birthdate"],
  },
  {
    key: "address",
    header: "Address",
    aliases: ["address"],
  },
];

const normalizeHeader = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// --------------------------------------------------
// Excel cell helpers
// --------------------------------------------------

const cellText = (value) => {
  if (value === null || value === undefined) return "";

  if (value instanceof Date) return value.toISOString();

  if (typeof value === "object") {
    if (value.richText) {
      return value.richText
        .map((part) => part.text)
        .join("")
        .trim();
    }

    if (value.text !== undefined) return cellText(value.text);
    if (value.result !== undefined) return cellText(value.result);
    if (value.error) return "";

    return "";
  }

  return String(value).trim();
};

const parseDate = (raw) => {
  if (raw instanceof Date) return raw;

  const value = cellText(raw);
  if (!value) return undefined;

  const match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);

  if (match) {
    const date = new Date(
      Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])),
    );

    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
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

const generateTempPassword = () => {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";

  const pick = (set) => set[crypto.randomInt(set.length)];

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

// --------------------------------------------------
// Course, branch and batch extraction
// --------------------------------------------------

const getCourseAndBranch = (
  rawCourse,
  defaultCourse = "",
  defaultBranch = "",
) => {
  const courseValue = String(rawCourse || defaultCourse || "").trim();

  if (!courseValue) {
    return {
      course: "",
      branch: String(defaultBranch || "").trim(),
    };
  }

  const normalizedValue = normalizeHeader(courseValue);

  const matchedCourse = [...COURSES]
    .sort((a, b) => normalizeHeader(b).length - normalizeHeader(a).length)
    .find((course) => normalizedValue.startsWith(normalizeHeader(course)));

  if (!matchedCourse) {
    return {
      course: "",
      branch: String(defaultBranch || "").trim(),
      invalidCourse: courseValue,
    };
  }

  let extractedBranch = courseValue
    .replace(
      new RegExp(
        `^${matchedCourse.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
        "i",
      ),
      "",
    )
    .replace(/\b20\d{2}\s*(?:-|–|\/|to)\s*(?:\d{2}|\d{4})\b/i, "")
    .replace(/^[\s\-–—:/,&]+|[\s\-–—:/,&]+$/g, "")
    .trim();

  return {
    course: matchedCourse,
    branch: String(defaultBranch || extractedBranch || "").trim(),
  };
};

// Supports 2027, 2023-2027, 2023-27 and 2025-26.
const parseBatchYear = (value) => {
  const text = String(value || "").trim();

  if (/^\d{4}$/.test(text)) return Number(text);

  const match = text.match(/(20\d{2})\s*(?:-|–|\/|to)\s*(\d{4}|\d{2})\b/i);

  if (match) {
    const endYear =
      match[2].length === 2
        ? Number(`${match[1].slice(0, 2)}${match[2]}`)
        : Number(match[2]);

    if (endYear >= Number(match[1])) return endYear;
  }

  const singleYear = text.match(/\b(20\d{2})\b/);

  return singleYear ? Number(singleYear[1]) : null;
};

const parseSemester = (value) => {
  const text = String(value || "").trim();

  if (!text) return null;

  const match = text.match(/\b(\d{1,2})\b/);

  if (!match) return null;

  const semester = Number(match[1]);

  return Number.isInteger(semester) && semester >= 1 && semester <= 12
    ? semester
    : null;
};

// --------------------------------------------------
// Row validation
// --------------------------------------------------

const validateRow = (raw, defaults = {}) => {
  const errors = [];
  const data = {};

  data.name = String(raw.name || "").trim();

  if (!data.name) {
    errors.push("Name is missing");
  } else if (data.name.length > 100) {
    errors.push("Name is longer than 100 characters");
  }

  data.email = String(raw.email || "")
    .trim()
    .toLowerCase();

  if (!data.email) {
    errors.push("Email is missing");
  } else if (!/^\S+@\S+\.\S+$/.test(data.email)) {
    errors.push(`Invalid email "${raw.email}"`);
  }

  data.rollNumber = String(raw.rollNumber || "")
    .trim()
    .toUpperCase();

  if (!data.rollNumber) {
    errors.push("Roll number is missing");
  }

  // Extract canonical course and specialization.
  const courseInfo = getCourseAndBranch(
    raw.course,
    defaults.course,
    defaults.branch,
  );

  if (!raw.course && !defaults.course) {
    errors.push("Course is missing");
  } else if (!courseInfo.course) {
    errors.push(
      `Course "${courseInfo.invalidCourse || raw.course || defaults.course}" is not recognized. Supported courses: ${COURSES.join(", ")}`,
    );
  } else {
    data.course = courseInfo.course;
  }

  data.branch = raw.branch || courseInfo.branch || "";

  if (!data.branch) {
    errors.push(
      "Branch is missing. Provide a Branch column or a default Branch.",
    );
  }

  // Extract batch from the Batch column or course description.
  const batch =
    parseBatchYear(raw.batch) ||
    parseBatchYear(raw.course) ||
    parseBatchYear(defaults.batch) ||
    null;

  if (!batch) {
    errors.push(
      raw.batch
        ? `Batch "${raw.batch}" is not a recognizable year or academic session`
        : "Batch is missing. Provide a Batch column or a year in the course/session description.",
    );
  } else if (!Number.isInteger(batch) || batch < 2000 || batch > 2100) {
    errors.push(`Batch "${batch}" must be a year between 2000 and 2100`);
  } else {
    data.batch = batch;
  }

  // Supports SEMESTER 1, Sem 1, Semester-1 and plain 1.
  if (raw.semester) {
    const semester = parseSemester(raw.semester);

    if (!semester) {
      errors.push(
        `Semester "${raw.semester}" must contain a number from 1 to 12`,
      );
    } else {
      data.semester = semester;
    }
  }

  if (raw.cgpa) {
    const cgpa = Number(raw.cgpa);

    if (Number.isNaN(cgpa) || cgpa < 0 || cgpa > 10) {
      errors.push(`CGPA "${raw.cgpa}" must be between 0 and 10`);
    } else {
      data.cgpa = cgpa;
    }
  }

  if (raw.backlogs) {
    const backlogs = Number(raw.backlogs);

    if (!Number.isInteger(backlogs) || backlogs < 0) {
      errors.push(`Backlogs "${raw.backlogs}" must be 0 or more`);
    } else {
      data.backlogs = backlogs;
    }
  }

  if (raw.gender) {
    const gender = GENDER_MAP[normalizeHeader(raw.gender)];

    if (!gender) {
      errors.push(
        `Gender "${raw.gender}" must be male, female, other or prefer not to say`,
      );
    } else {
      data.gender = gender;
    }
  }

  if (raw.dateOfBirthRaw !== undefined && cellText(raw.dateOfBirthRaw)) {
    const dateOfBirth = parseDate(raw.dateOfBirthRaw);

    if (!dateOfBirth) {
      errors.push(
        `Date of birth "${cellText(raw.dateOfBirthRaw)}" is not a valid date (use dd/mm/yyyy)`,
      );
    } else {
      data.dateOfBirth = dateOfBirth;
    }
  }

  if (raw.className) data.className = raw.className;
  if (raw.section) data.section = raw.section;
  if (raw.phone) data.phone = raw.phone;
  if (raw.address) data.address = raw.address;

  return { errors, data };
};

// --------------------------------------------------
// Header detection
// --------------------------------------------------

const mapHeaders = (sheet, rowNumber) => {
  const cells = [];

  sheet.getRow(rowNumber).eachCell((cell, colNumber) => {
    const text = cellText(cell.value);

    cells.push({
      colNumber,
      text,
      norm: normalizeHeader(text),
    });
  });

  const map = {};

  // Pass 1: exact alias match.
  cells.forEach(({ colNumber, norm }) => {
    if (!norm) return;

    const column = COLUMNS.find((item) => item.aliases.includes(norm));

    if (column && !map[column.key]) {
      map[column.key] = colNumber;
    }
  });

  // Pass 2: partial alias match.
  cells.forEach(({ colNumber, norm }) => {
    if (!norm || Object.values(map).includes(colNumber)) return;

    const column = COLUMNS.find(
      (item) =>
        !map[item.key] &&
        item.aliases.some((alias) => alias.length >= 5 && norm.includes(alias)),
    );

    if (column) {
      map[column.key] = colNumber;
    }
  });

  return { map, cells };
};

// --------------------------------------------------
// Parse individual worksheet
// --------------------------------------------------

const parseWorksheet = (sheet, defaults = {}) => {
  let headerRowNumber = 1;
  let best = mapHeaders(sheet, 1);

  // Search the first 10 rows for the actual headers.
  for (
    let rowNumber = 2;
    rowNumber <= Math.min(10, sheet.rowCount);
    rowNumber += 1
  ) {
    const candidate = mapHeaders(sheet, rowNumber);

    if (Object.keys(candidate.map).length > Object.keys(best.map).length) {
      best = candidate;
      headerRowNumber = rowNumber;
    }
  }

  const columnIndexByKey = best.map;

  const missing = COLUMNS.filter(
    (column) =>
      column.required && !columnIndexByKey[column.key] && !defaults[column.key],
  ).map((column) => column.header);

  if (missing.length) {
    const found =
      best.cells
        .map((cell) => cell.text)
        .filter(Boolean)
        .join(", ") || "(none — is the sheet empty?)";

    throw new ApiError(
      400,
      `Worksheet "${sheet.name}": missing required column(s): ${missing.join(", ")}. Headers found in row ${headerRowNumber}: ${found}.`,
    );
  }

  const rows = [];

  for (
    let rowNumber = headerRowNumber + 1;
    rowNumber <= sheet.rowCount;
    rowNumber += 1
  ) {
    const row = sheet.getRow(rowNumber);
    const raw = {};
    let hasAny = false;

    COLUMNS.forEach((column) => {
      const columnIndex = columnIndexByKey[column.key];

      const value = columnIndex ? row.getCell(columnIndex).value : undefined;

      if (column.key === "dateOfBirth") {
        raw.dateOfBirthRaw = value;

        if (cellText(value)) {
          hasAny = true;
        }
      } else {
        raw[column.key] = cellText(value);

        if (raw[column.key]) {
          hasAny = true;
        }
      }
    });

    if (hasAny) {
      rows.push({
        rowNumber,
        sheetName: sheet.name,
        raw,
      });
    }
  }

  return rows;
};

// --------------------------------------------------
// Parse all worksheets in the uploaded workbook
// --------------------------------------------------

const parseWorkbook = async (buffer, defaults = {}) => {
  const workbook = new ExcelJS.Workbook();

  try {
    await workbook.xlsx.load(buffer);
  } catch (error) {
    throw new ApiError(
      400,
      "Could not read this file. Please upload a valid .xlsx Excel file.",
    );
  }

  const studentSheets = workbook.worksheets.filter(
    (sheet) => normalizeHeader(sheet.name) !== "instructions",
  );

  if (!studentSheets.length) {
    throw new ApiError(400, "The Excel file has no student worksheets.");
  }

  const allRows = [];

  // Every worksheet gets its own header detection.
  for (const sheet of studentSheets) {
    const sheetRows = parseWorksheet(sheet, defaults);
    allRows.push(...sheetRows);
  }

  return allRows;
};

// --------------------------------------------------
// POST /api/students/import
// Private: admin
// multipart/form-data: file=<.xlsx>, sendEmails=true|false
// --------------------------------------------------

const importStudents = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(
      400,
      'Please attach an Excel (.xlsx) file in the "file" field.',
    );
  }

  const sendEmails = String(req.body.sendEmails) === "true";

  const defaults = {
    course: String(req.body.defaultCourse || "").trim(),
    branch: String(req.body.defaultBranch || "").trim(),
    batch: String(req.body.defaultBatch || "").trim(),
  };

  const parsedRows = await parseWorkbook(req.file.buffer, defaults);

  if (parsedRows.length === 0) {
    throw new ApiError(400, "No student rows found below the header row.");
  }

  if (parsedRows.length > MAX_ROWS) {
    throw new ApiError(
      400,
      `Too many rows (${parsedRows.length}). Please upload at most ${MAX_ROWS} students at a time.`,
    );
  }

  const failed = [];
  const skipped = [];
  const candidates = [];

  // 1. Validate every student row.
  parsedRows.forEach(({ rowNumber, sheetName, raw }) => {
    const { errors, data } = validateRow(raw, defaults);

    if (errors.length) {
      failed.push({
        sheet: sheetName,
        row: rowNumber,
        email: raw.email,
        rollNumber: raw.rollNumber,
        reason: errors.join("; "),
      });
    } else {
      candidates.push({
        rowNumber,
        sheetName,
        data,
      });
    }
  });

  // 2. Find duplicate records inside the uploaded workbook.
  const seenEmails = new Set();
  const seenRolls = new Set();
  const unique = [];

  candidates.forEach((candidate) => {
    const emailKey = candidate.data.email.toLowerCase();
    const rollKey = candidate.data.rollNumber.toUpperCase();

    if (seenEmails.has(emailKey)) {
      skipped.push({
        sheet: candidate.sheetName,
        row: candidate.rowNumber,
        email: candidate.data.email,
        rollNumber: candidate.data.rollNumber,
        reason: "Duplicate email earlier in this file",
      });
    } else if (seenRolls.has(rollKey)) {
      skipped.push({
        sheet: candidate.sheetName,
        row: candidate.rowNumber,
        email: candidate.data.email,
        rollNumber: candidate.data.rollNumber,
        reason: "Duplicate roll number earlier in this file",
      });
    } else {
      seenEmails.add(emailKey);
      seenRolls.add(rollKey);
      unique.push(candidate);
    }
  });

  // 3. Check existing users and student profiles in MongoDB.
  const [existingUsers, existingProfiles] = await Promise.all([
    User.find({
      email: {
        $in: unique.map((candidate) => candidate.data.email),
      },
    }).select("email"),

    StudentProfile.find({
      rollNumber: {
        $in: unique.map((candidate) => candidate.data.rollNumber),
      },
    }).select("rollNumber"),
  ]);

  const existingEmailSet = new Set(
    existingUsers.map((user) => user.email.toLowerCase()),
  );

  const existingRollSet = new Set(
    existingProfiles.map((profile) => String(profile.rollNumber).toUpperCase()),
  );

  const toCreate = [];

  unique.forEach((candidate) => {
    const email = candidate.data.email.toLowerCase();
    const rollNumber = candidate.data.rollNumber.toUpperCase();

    if (existingEmailSet.has(email)) {
      skipped.push({
        sheet: candidate.sheetName,
        row: candidate.rowNumber,
        email,
        rollNumber,
        reason: "An account with this email already exists",
      });
    } else if (existingRollSet.has(rollNumber)) {
      skipped.push({
        sheet: candidate.sheetName,
        row: candidate.rowNumber,
        email,
        rollNumber,
        reason: "This roll number is already registered",
      });
    } else {
      toCreate.push(candidate);
    }
  });

  // 4. Create User and StudentProfile records.
  const created = [];
  const inviteLinks = new Map();

  const clientBase = (process.env.CLIENT_URL || "")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");

  const createOne = async ({ rowNumber, sheetName, data }) => {
    let user = null;

    try {
      const tempPassword = generateTempPassword();
      const rawToken = crypto.randomBytes(32).toString("hex");

      user = await User.create({
        name: data.name,
        email: data.email,
        password: tempPassword,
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
        sheet: sheetName,
        row: rowNumber,
        name: data.name,
        email: data.email,
        rollNumber: data.rollNumber,
        tempPassword,
      });
    } catch (error) {
      // Remove the partially created user if profile creation fails.
      if (user) {
        await User.findByIdAndDelete(user._id).catch(() => {});
      }

      failed.push({
        sheet: sheetName,
        row: rowNumber,
        email: data.email,
        rollNumber: data.rollNumber,
        reason:
          error.code === 11000
            ? "Duplicate email or roll number"
            : error.message,
      });
    }
  };

  // Process 10 students at a time.
  for (let index = 0; index < toCreate.length; index += 10) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(toCreate.slice(index, index + 10).map(createOne));
  }

  // Sort results by worksheet and original row number.
  const sortBySheetAndRow = (a, b) =>
    String(a.sheet).localeCompare(String(b.sheet)) || a.row - b.row;

  created.sort(sortBySheetAndRow);
  failed.sort(sortBySheetAndRow);
  skipped.sort(sortBySheetAndRow);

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

  // 5. Send welcome emails after the HTTP response.
  if (emailsQueued) {
    setImmediate(async () => {
      for (const student of created) {
        try {
          const link = inviteLinks.get(student.email);

          // eslint-disable-next-line no-await-in-loop
          await sendMail({
            to: student.email,
            subject: "Your NextGen CareerConnect account is ready",

            html: `
              <p>Hi ${student.name.split(" ")[0]},</p>

              <p>
                The placement cell has created your NextGen CareerConnect
                account (roll number <b>${student.rollNumber}</b>).
              </p>

              <p>
                Click the link below to set your password.
                The link is valid for ${INVITE_VALID_DAYS} days.
              </p>

              <p>
                <a href="${link}">${link}</a>
              </p>

              <p>
                After logging in, please complete your profile
                and upload your resume.
              </p>

              <p>— University Placement Cell</p>
            `,
          });
        } catch (error) {
          console.error(
            `[bulk-import] email failed for ${student.email}:`,
            error.message,
          );
        }
      }
    });
  }
});

// --------------------------------------------------
// GET /api/students/import/template
// Private: admin
// --------------------------------------------------

const downloadTemplate = asyncHandler(async (req, res) => {
  const workbook = new ExcelJS.Workbook();

  workbook.creator = "NextGen CareerConnect";

  const sheet = workbook.addWorksheet("Students", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = COLUMNS.map((column) => ({
    header: column.header,
    key: column.key,
    width: Math.max(14, column.header.length + 4),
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

  // Keep identifiers and phone numbers as text.
  ["rollNumber", "phone"].forEach((key) => {
    sheet.getColumn(key).numFmt = "@";
  });

  const instructions = workbook.addWorksheet("Instructions");

  instructions.getColumn(1).width = 110;

  [
    "HOW TO USE THIS TEMPLATE",

    '1. Fill one student per row on the "Students" sheet. Delete the example row.',

    `2. Required columns: ${COLUMNS.filter((column) => column.required)
      .map((column) => column.header)
      .join(", ")}.`,

    `3. Course must be one of: ${COURSES.join(", ")}. Full course descriptions beginning with a supported course are also accepted.`,

    "4. Batch is the graduating year (e.g. 2027) or an academic session (e.g. 2025-26).",

    "5. Semester 1–12. CGPA 0–10.",

    "6. Gender: male / female / other / prefer not to say. Date of Birth: dd/mm/yyyy.",

    `7. Maximum ${MAX_ROWS} students per file. Save as .xlsx (not .xls or .csv).`,

    "8. Column order does not matter. The importer can process multiple student worksheets.",
  ].forEach((line, index) => {
    const row = instructions.addRow([line]);

    if (index === 0) {
      row.font = { bold: true };
    }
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

// --------------------------------------------------
// Exports
// --------------------------------------------------

module.exports = {
  importStudents,
  downloadTemplate,
};
