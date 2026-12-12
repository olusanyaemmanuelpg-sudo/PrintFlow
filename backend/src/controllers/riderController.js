const riderModel = require('../models/riderModel');
const riderService = require('../services/riderService');

async function listRiderOffers(req, res, next) {
  try {
    const offers = await riderModel.listOffers();
    return res.json({ offers });
  } catch (error) {
    return next(error);
  }
}

async function claimDeliveryJob(req, res, next) {
  const idempotencyKey = req.get('idempotency-key');
  if (!idempotencyKey || idempotencyKey.length > 200) {
    return res.status(400).json({
      error: {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'An Idempotency-Key header is required.',
      },
    });
  }

  try {
    const result = await riderService.claimDeliveryJob({
      jobId: req.params.jobId,
      riderId: req.authUser.id,
      idempotencyKey,
    });
    if (result.kind === 'conflict') {
      return res.status(409).json({
        error: {
          code: 'JOB_CLAIM_CONFLICT',
          message: 'This job is no longer available.',
        },
      });
    }
    return res.status(200).json({ delivery_job: result.deliveryJob });
  } catch (error) {
    return next(error);
  }
}

async function markJobPickedUp(req, res, next) {
  try {
    const job = await riderModel.markJobPickedUp(req.params.jobId);
    if (!job) {
      return res.status(409).json({
        error: {
          code: 'INVALID_JOB_STATE',
          message: 'The job cannot be marked picked up.',
        },
      });
    }
    return res.json({ delivery_job: job });
  } catch (error) {
    return next(error);
  }
}

async function recordRiderLocation(req, res, next) {
  const { latitude, longitude, accuracy } = req.body || {};
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return res.status(400).json({
      error: { code: 'INVALID_LOCATION', message: 'Invalid coordinates.' },
    });
  }

  try {
    const recorded = await riderService.recordLocation(
      req.params.jobId,
      req.authUser.id,
      {
        latitude,
        longitude,
        accuracy: Number.isFinite(accuracy) ? accuracy : null,
      },
    );
    if (!recorded) {
      return res.status(409).json({
        error: {
          code: 'LOCATION_NOT_ALLOWED',
          message: 'Location updates are not allowed for this job.',
        },
      });
    }
    return res.status(201).json({ message: 'Location recorded.' });
  } catch (error) {
    return next(error);
  }
}

async function completeDelivery(req, res, next) {
  const code = req.body?.code;
  if (!/^\d{6}$/.test(code || '')) {
    return res.status(400).json({
      error: {
        code: 'INVALID_DELIVERY_CODE',
        message: 'A six-digit delivery code is required.',
      },
    });
  }

  try {
    const result = await riderService.completeDelivery(
      req.params.jobId,
      req.authUser.id,
      code,
    );
    if (result.kind === 'inactive') {
      return res.status(409).json({
        error: {
          code: 'JOB_NOT_ACTIVE',
          message: 'This delivery is not active.',
        },
      });
    }
    if (result.kind === 'locked') {
      return res.status(423).json({
        error: {
          code: 'DELIVERY_CODE_LOCKED',
          message: 'Delivery code verification is locked or expired.',
        },
      });
    }
    if (result.kind === 'invalid_code') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DELIVERY_CODE',
          message: 'Delivery code is incorrect.',
        },
      });
    }
    return res.json({
      delivery_job: { id: req.params.jobId, status: 'completed' },
    });
  } catch (error) {
    return next(error);
  }
}

async function getRiderEarnings(req, res, next) {
  try {
    const earnings = await riderModel.getEarnings(req.authUser.id);
    return res.json({ earnings });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  claimDeliveryJob,
  completeDelivery,
  getRiderEarnings,
  listRiderOffers,
  markJobPickedUp,
  recordRiderLocation,
};
