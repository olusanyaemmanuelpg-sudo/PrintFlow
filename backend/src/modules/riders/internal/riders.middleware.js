const ridersService = require('./riders.service');

function requireRider(req, res, next) {
  if (!req.authUser.roles?.includes('rider')) {
    return res.status(403).json({
      error: { code: 'RIDER_REQUIRED', message: 'Approved rider role required.' },
    });
  }
  return next();
}

async function requireAssignedJob(req, res, next) {
  const isAssigned = await ridersService.isJobAssigned(
    req.params.jobId,
    req.authUser.id,
  );
  if (!isAssigned) {
    return res.status(403).json({
      error: { code: 'JOB_FORBIDDEN', message: 'This job is not assigned to you.' },
    });
  }
  return next();
}

module.exports = {
  requireAssignedJob,
  requireRider,
};
