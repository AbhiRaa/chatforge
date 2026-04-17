export type CsvValue = string | number;
export type CsvRow = CsvValue[];

export interface CsvSection {
  title: string;
  description?: string;
  columns: string[];
  rows: CsvRow[];
  totals?: CsvRow;
}

export interface CsvReport {
  title: string;
  meta?: Array<[string, CsvValue]>;
  sections: CsvSection[];
}

function escapeCell(value: CsvValue): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildReportRows(report: CsvReport): CsvRow[] {
  const rows: CsvRow[] = [];
  rows.push([`# ${report.title}`]);
  if (report.meta && report.meta.length > 0) {
    for (const [k, v] of report.meta) {
      rows.push([k, v]);
    }
  }

  for (const section of report.sections) {
    rows.push([]);
    rows.push([`## ${section.title}`]);
    if (section.description) {
      rows.push([section.description]);
    }
    rows.push(section.columns);
    if (section.rows.length === 0) {
      rows.push(['(no data)']);
    } else {
      for (const r of section.rows) rows.push(r);
    }
    if (section.totals) {
      rows.push(section.totals);
    }
  }

  return rows;
}

export function downloadCsv(filename: string, rows: CsvRow[]): void {
  const body = rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
  const blob = new Blob([body], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadReport(filename: string, report: CsvReport): void {
  downloadCsv(filename, buildReportRows(report));
}
