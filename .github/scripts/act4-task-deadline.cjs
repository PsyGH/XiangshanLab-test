const timing = require('./task-deadline.cjs');
const common = require('./act4-task-common.cjs');

const CLAIM = common.MARKER.claim;

function isValidClaim(claim) {
  if (!claim || claim.version !== 1) return false;
  if (!/^[A-Za-z0-9-]+$/.test(claim.claimant || '')) return false;
  if (!['pending', 'confirmed', 'cancelled'].includes(claim.state)) return false;
  if (!Number.isFinite(Date.parse(claim.requestedAt))) return false;
  if (claim.state === 'cancelled') return true;
  if (claim.state === 'pending') return true;
  if (!['assignee', 'comment'].includes(claim.mode)) return false;
  if (!Number.isFinite(claim.estimatedHours) || claim.estimatedHours <= 0 || claim.estimatedHours > 2920) {
    return false;
  }
  if (!Number.isFinite(Date.parse(claim.claimedAt)) || !Number.isFinite(Date.parse(claim.deadline))) {
    return false;
  }
  return Date.parse(claim.deadline) > Date.parse(claim.claimedAt);
}

function makeClaim({claimant, state, mode = 'comment', hours, start, requestedAt = new Date(), reason}) {
  const requested = new Date(requestedAt);
  const claim = {
    version: 1,
    claimant,
    state,
    mode,
    requestedAt: requested.toISOString()
  };
  if (state === 'confirmed') {
    const claimedAt = new Date(start || requested);
    claim.estimatedHours = hours;
    claim.hoursPerDay = 8;
    claim.claimedAt = claimedAt.toISOString();
    claim.deadline = timing.addWorkingHours(claimedAt, hours).toISOString();
  }
  if (state === 'cancelled') {
    claim.cancelledAt = new Date(start || requested).toISOString();
    if (reason) claim.reason = reason;
  }
  return claim;
}

function claimMarker(claim) {
  return common.marker(CLAIM, claim);
}

function readClaim(comments) {
  const found = common.latestMarker(comments, CLAIM);
  if (!found || !isValidClaim(found.value)) return null;
  return found.value;
}

function confirmedClaim(comments) {
  const claim = readClaim(comments);
  return claim?.state === 'confirmed' ? claim : null;
}

function isLate(claim, at = new Date()) {
  return Date.parse(at) > Date.parse(claim.deadline);
}

function delayHours(claim, at = new Date()) {
  return Math.max(0, (Date.parse(at) - Date.parse(claim.deadline)) / 3600000);
}

function reminderMarker(claim) {
  return common.marker(common.MARKER.reminder, {
    claimant: claim.claimant,
    deadline: claim.deadline
  });
}

function needsReminder(claim, comments, now = new Date()) {
  if (!claim) return false;
  if (common.latestMarker(comments, common.MARKER.complete)) return false;
  if (common.latestMarker(comments, common.MARKER.abandoned)) return false;
  const remaining = Date.parse(claim.deadline) - new Date(now).getTime();
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > common.REMINDER_WINDOW) return false;
  const marker = reminderMarker(claim);
  return !comments.some(comment => common.isBot(comment) && (comment.body || '').includes(marker));
}

module.exports = {
  CLAIM,
  isValidClaim,
  makeClaim,
  claimMarker,
  readClaim,
  confirmedClaim,
  isLate,
  delayHours,
  reminderMarker,
  needsReminder
};
