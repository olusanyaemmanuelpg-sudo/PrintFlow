const riderModel = require('../models/riderModel');

function requireRider(req, res, next) {
  if (!req.authUser.roles?.includes('rider')) {
    return res.status(403).json({ error: { code: 'RIDER_REQUIRED', message: 'Approved rider role required.' } });
  }
  return next();
}

function requireStaff(req, res, next) {
  if (!req.authUser.roles?.includes('staff')) {
    return res.status(403).json({
      error: { code: 'STAFF_REQUIRED', message: 'Staff access required.' },
    });
  }
  return next();
}

async function requireAssignedJob(req, res, next) {
  const isAssigned = await riderModel.isJobAssigned(
    req.params.jobId,
    req.authUser.id,
  );
  if (!isAssigned) {
    return res.status(403).json({ error: { code: 'JOB_FORBIDDEN', message: 'This job is not assigned to you.' } });
  }
  return next();
}

module.exports = {
  requireAssignedJob,
  requireRider,
  requireStaff,
};
