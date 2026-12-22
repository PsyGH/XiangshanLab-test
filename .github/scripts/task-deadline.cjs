// Working calendar from OpenXiangShan/XiangShanLab @ b8b14391.
const calendar = require('../task-calendar.json');
const DAY = 24 * 60 * 60 * 1000;
const OFFSET = 8 * 60 * 60 * 1000;
const HOURS_LABEL = '预估工时';
const HOUR = 60 * 60 * 1000;

function section(body, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (body || '').match(new RegExp(
    `(?:^|\\n)### ${escaped}\\r?\\n([\\s\\S]*?)(?=\\r?\\n### |$)`
  ))?.[1].trim() || '';
}

function estimatedHours(body) {
  const value = section(body, HOURS_LABEL);
  const hours = Number(value);
  if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(hours) ||
      hours <= 0 || hours > 2920 || hours * HOUR < 1) {
    throw new Error(`“${HOURS_LABEL}”必须为大于 0、不超过 2920 的小时数，可使用小数。`);
  }
  return hours;
}

function isWorkday(localMidnight, dates = calendar) {
  const key = new Date(localMidnight).toISOString().slice(0, 10);
  if (dates.restDates.includes(key)) return false;
  if (dates.workDates.includes(key)) return true;
  return ![0, 6].includes(new Date(localMidnight).getUTCDay());
}

function addWorkingHours(start, hours, dates = calendar) {
  if (!Number.isFinite(new Date(start).getTime()) || !Number.isFinite(hours) ||
      hours <= 0 || hours > 2920 || hours * HOUR < 1) {
    throw new Error('Invalid claim time or estimated hours');
  }
  const {startHour, endHour} = dates;
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour) ||
      startHour < 0 || endHour > 24 || endHour - startHour !== 8) {
    throw new Error('Task calendar must define an eight-hour working window');
  }
  let cursor = new Date(start).getTime() + OFFSET;
  let remaining = Math.ceil(hours * HOUR);
  // Use shifted UTC values for Beijing wall time, counting only the work window.
  while (remaining > 0) {
    const midnight = Math.floor(cursor / DAY) * DAY;
    const next = midnight + DAY;
    const opens = midnight + startHour * HOUR;
    const closes = midnight + endHour * HOUR;
    if (!isWorkday(midnight, dates) || cursor >= closes) {
      cursor = next;
      continue;
    }
    cursor = Math.max(cursor, opens);
    const consumed = Math.min(remaining, closes - cursor);
    cursor += consumed;
    remaining -= consumed;
  }
  return new Date(cursor - OFFSET);
}

function format(date) {
  return new Date(new Date(date).getTime() + OFFSET).toISOString().slice(0, 16).replace('T', ' ');
}

function makeRecord(claimant, hours, now = new Date()) {
  return {
    version: 2,
    claimant,
    estimatedHours: hours,
    hoursPerDay: 8,
    claimedAt: now.toISOString(),
    deadline: addWorkingHours(now, hours).toISOString()
  };
}

function recordMarker(record) {
  return `<!-- task-deadline:${JSON.stringify(record)} -->`;
}

module.exports = {estimatedHours, addWorkingHours, makeRecord, format, recordMarker};
