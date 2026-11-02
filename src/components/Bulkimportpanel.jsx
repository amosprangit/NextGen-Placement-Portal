import { useRef, useState } from "react";
import { studentsApi } from "../lib/resourceApi";
import { Card, Badge, Button, ErrorBanner, Spinner } from "./ui/primitives";

// Builds a CSV (opens fine in Excel) of the generated temporary passwords so
// the admin can hand them out if emails aren't being sent.
const downloadCredentialsCsv = (created) => {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Name", "Email", "Roll Number", "Temporary Password"].map(esc).join(","),
    ...created.map((s) =>
      [s.name, s.email, s.rollNumber, s.tempPassword].map(esc).join(","),
    ),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "student-credentials.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

function ResultTable({ title, tone, rows, columns }) {
  if (!rows.length) return null;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <Badge tone={tone}>{rows.length}</Badge>
        <p className="font-body text-sm font-semibold text-ink">{title}</p>
      </div>
      <div className="max-h-64 overflow-auto rounded-lg border border-border">
        <table className="w-full text-left font-body text-xs">
          <thead className="sticky top-0 bg-white text-slate">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className="px-3 py-2 font-semibold">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => (
              <tr key={`${r.row}-${i}`}>
                {columns.map((c) => (
                  <td key={c.key} className="px-3 py-2 text-ink">
                    {r[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function BulkImportPanel({ onClose, onImported }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [sendEmails, setSendEmails] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const handleTemplate = async () => {
    setError("");
    try {
      await studentsApi.downloadImportTemplate();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    setError("");
    setResult(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("sendEmails", String(sendEmails));
      const res = await studentsApi.bulkImport(formData);
      setResult(res.data);
      onImported?.(); // refresh the roster behind the panel
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setError("");
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <Card className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-magenta">
            Bulk add
          </p>
          <h2 className="mt-1 font-display text-xl font-semibold text-ink">
            Import students from Excel
          </h2>
          <p className="mt-1 font-body text-sm text-slate">
            Each row becomes a student account with a profile. Existing emails /
            roll numbers are skipped, never overwritten.
          </p>
        </div>
        <Button
          variant="ghost"
          onClick={onClose}
          className="!px-3 !py-1.5 text-xs"
        >
          Close
        </Button>
      </div>

      <ErrorBanner message={error} />

      {!result && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              onClick={handleTemplate}
              className="px-4 py-2 text-xs"
            >
              1. Download template
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="font-body text-xs text-slate file:mr-3 file:rounded-full file:border file:border-border file:bg-white file:px-4 file:py-2 file:text-xs file:font-semibold file:text-ink"
            />
          </div>

          <label className="flex items-start gap-2 font-body text-sm text-ink">
            <input
              type="checkbox"
              checked={sendEmails}
              onChange={(e) => setSendEmails(e.target.checked)}
              className="mt-1"
            />
            <span>
              Email each student a link to set their password
              <span className="block text-xs text-slate">
                Needs SMTP configured on the server. Either way you can download
                a credentials sheet afterwards.
              </span>
            </span>
          </label>

          <Button onClick={handleUpload} disabled={!file || uploading}>
            {uploading ? (
              <>
                <Spinner /> Importing…
              </>
            ) : (
              "2. Upload & create accounts"
            )}
          </Button>
        </>
      )}

      {result && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="success">{result.summary.created} created</Badge>
            <Badge tone="pending">{result.summary.skipped} skipped</Badge>
            <Badge tone={result.summary.failed ? "danger" : "neutral"}>
              {result.summary.failed} failed
            </Badge>
            <span className="font-body text-xs text-slate">
              of {result.summary.totalRows} rows
            </span>
          </div>

          {result.summary.created > 0 && (
            <div className="rounded-lg border border-border bg-white p-4 font-body text-sm text-ink">
              {result.emailsQueued
                ? "Set-password emails are being sent to the new students."
                : sendEmails && !result.smtpConfigured
                  ? "Emails were NOT sent — SMTP is not configured on the server."
                  : "Emails were not requested."}{" "}
              Download the credentials sheet to share temporary passwords
              yourself.
              <div className="mt-3">
                <Button
                  variant="outline"
                  className="px-4 py-2 text-xs"
                  onClick={() => downloadCredentialsCsv(result.created)}
                >
                  Download credentials (CSV)
                </Button>
              </div>
              <p className="mt-2 text-xs text-slate">
                This sheet is only available now — passwords are stored hashed
                and can&apos;t be shown again.
              </p>
            </div>
          )}

          <ResultTable
            title="Failed — fix these rows in your sheet and re-upload"
            tone="danger"
            rows={result.failed}
            columns={[
              { key: "row", label: "Excel row" },
              { key: "email", label: "Email" },
              { key: "rollNumber", label: "Roll no." },
              { key: "reason", label: "Problem" },
            ]}
          />
          <ResultTable
            title="Skipped"
            tone="pending"
            rows={result.skipped}
            columns={[
              { key: "row", label: "Excel row" },
              { key: "email", label: "Email" },
              { key: "rollNumber", label: "Roll no." },
              { key: "reason", label: "Reason" },
            ]}
          />

          <Button
            variant="outline"
            onClick={reset}
            className="px-4 py-2 text-xs"
          >
            Import another file
          </Button>
        </div>
      )}
    </Card>
  );
}
