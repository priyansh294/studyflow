import express from 'express';
import PDFDocument from 'pdfkit';
import {
  MONTH_NAMES,
  getMonthBounds,
  isValidDateString,
  round2,
} from '../utils/dates.js';

function escapeCsvCell(value) {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function queryFilteredLogs(db, userId, query) {
  const clauses = ['user_id = ?'];
  const params = [userId];
  let scopeLabel = 'All time';

  if (typeof query.subject === 'string' && query.subject.trim() && query.subject !== 'all') {
    clauses.push('LOWER(subject) = LOWER(?)');
    params.push(query.subject.trim());
  }

  if (query.month && query.year) {
    const m = Number(query.month);
    const y = Number(query.year);
    if (Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(y) && y >= 2000 && y <= 2100) {
      const bounds = getMonthBounds(y, m);
      clauses.push('date BETWEEN ? AND ?');
      params.push(bounds.start, bounds.end);
      scopeLabel = `${MONTH_NAMES[m - 1]} ${y}`;
    }
  } else if (
    query.year &&
    Number.isInteger(Number(query.year)) &&
    Number(query.year) >= 2000 &&
    Number(query.year) <= 2100
  ) {
    const y = Number(query.year);
    clauses.push('date BETWEEN ? AND ?');
    params.push(`${y}-01-01`, `${y}-12-31`);
    scopeLabel = `Year ${y}`;
  } else if (
    query.from &&
    query.to &&
    isValidDateString(query.from) &&
    isValidDateString(query.to)
  ) {
    clauses.push('date BETWEEN ? AND ?');
    params.push(query.from, query.to);
    scopeLabel = `${query.from} to ${query.to}`;
  }

  const logs = db
    .prepare(
      `SELECT date, subject, hours_studied, tasks_completed, notes FROM progress_logs WHERE ${clauses.join(
        ' AND '
      )} ORDER BY date DESC, id DESC`
    )
    .all(...params);

  return { logs, scopeLabel };
}

export function createExportRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // FR-25: Export progress data as CSV
  router.get('/csv', (req, res) => {
    const { logs } = queryFilteredLogs(db, req.user.id, req.query);
    const header = ['Date', 'Subject', 'Hours Studied', 'Tasks Completed', 'Notes']
      .map(escapeCsvCell)
      .join(',');

    const lines = logs.map((row) =>
      [row.date, row.subject, row.hours_studied, row.tasks_completed, row.notes]
        .map(escapeCsvCell)
        .join(',')
    );

    const csv = [header, ...lines].join('\r\n');
    const filename = `study-progress-${new Date().toISOString().slice(0, 10)}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(`\uFEFF${csv}`);
  });

  // FR-25: Export progress data as PDF
  router.get('/pdf', (req, res) => {
    const { logs, scopeLabel } = queryFilteredLogs(db, req.user.id, req.query);
    const totalHours = round2(logs.reduce((s, r) => s + Number(r.hours_studied || 0), 0));
    const totalTasks = logs.reduce((s, r) => s + Number(r.tasks_completed || 0), 0);

    const subjectTotals = new Map();
    for (const row of logs) {
      const prev = subjectTotals.get(row.subject) || { hours: 0, tasks: 0 };
      subjectTotals.set(row.subject, {
        hours: round2(prev.hours + Number(row.hours_studied || 0)),
        tasks: prev.tasks + Number(row.tasks_completed || 0),
      });
    }

    const filename = `study-progress-${new Date().toISOString().slice(0, 10)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    doc.pipe(res);

    // Header
    doc.fillColor('#0F766E').fontSize(20).font('Helvetica-Bold').text('Study Growth Report');
    doc
      .fillColor('#475569')
      .fontSize(10)
      .font('Helvetica')
      .text(`${req.user.name} (${req.user.email})`)
      .text(`Period: ${scopeLabel}   |   Generated: ${new Date().toLocaleDateString()}`);

    doc.moveDown(1);
    doc
      .strokeColor('#CBD5E1')
      .lineWidth(1)
      .moveTo(48, doc.y)
      .lineTo(547, doc.y)
      .stroke();
    doc.moveDown(0.8);

    // KPI Summary
    doc.fillColor('#111827').fontSize(12).font('Helvetica-Bold').text('Summary');
    doc.moveDown(0.3);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#334155')
      .text(
        `Total Study Hours: ${totalHours} h     |     Total Tasks Completed: ${totalTasks}     |     Log Entries: ${logs.length}`
      );
    doc.moveDown(1);

    // Subject breakdown
    if (subjectTotals.size > 0) {
      doc.fillColor('#111827').fontSize(12).font('Helvetica-Bold').text('Hours by Subject');
      doc.moveDown(0.3);
      const sorted = Array.from(subjectTotals.entries()).sort((a, b) => b[1].hours - a[1].hours);
      for (const [subj, stat] of sorted) {
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor('#334155')
          .text(`${subj}: ${stat.hours} h (${stat.tasks} tasks)`);
      }
      doc.moveDown(1);
    }

    // Table header
    doc.fillColor('#111827').fontSize(12).font('Helvetica-Bold').text('Progress Log Entries');
    doc.moveDown(0.4);

    const drawTableHeader = () => {
      const y = doc.y;
      doc.rect(48, y, 499, 20).fill('#F1F5F9');
      doc.fillColor('#0F172A').fontSize(9).font('Helvetica-Bold');
      doc.text('Date', 54, y + 6, { width: 70 });
      doc.text('Subject', 128, y + 6, { width: 105 });
      doc.text('Hours', 238, y + 6, { width: 45, align: 'right' });
      doc.text('Tasks', 288, y + 6, { width: 45, align: 'right' });
      doc.text('Notes', 344, y + 6, { width: 198 });
      doc.y = y + 24;
    };

    if (logs.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor('#64748B').text('No progress logs recorded for this period.');
    } else {
      drawTableHeader();
      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      for (const row of logs) {
        const noteText = row.notes || '—';
        const noteHeight = doc.heightOfString(noteText, { width: 198 });
        const rowHeight = Math.max(18, noteHeight + 6);

        if (doc.y + rowHeight > doc.page.height - 56) {
          doc.addPage();
          drawTableHeader();
          doc.font('Helvetica').fontSize(9).fillColor('#334155');
        }

        const y = doc.y;
        doc.text(row.date, 54, y, { width: 70 });
        doc.text(row.subject, 128, y, { width: 105 });
        doc.text(String(row.hours_studied), 238, y, { width: 45, align: 'right' });
        doc.text(String(row.tasks_completed), 288, y, { width: 45, align: 'right' });
        doc.text(noteText, 344, y, { width: 198 });

        doc.y = y + rowHeight;
        doc
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .moveTo(48, doc.y - 2)
          .lineTo(547, doc.y - 2)
          .stroke();
      }
    }

    doc.end();
  });

  return router;
}
