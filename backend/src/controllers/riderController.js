const riderModel = require('../models/riderModel');
const riderService = require('../services/riderService');

async function listRiderOffers(req, res, next) {
  try {
    const offers = await riderModel.listOffers(req.authUser.id);
    return res.json({ offers });
  } catch (error) {
    return next(error);
  }
}

async function getRiderAvailability(req, res, next) {
  try {
    const availability = await riderModel.getAvailability(req.authUser.id);
    return res.json({ availability });
  } catch (error) {
    return next(error);
  }
}

async function getActiveRiderJob(req, res, next) {
  try {
    const deliveryJob = await riderModel.getActiveJob(
      req.params.jobId,
      req.authUser.id,
    );
    if (!deliveryJob) {
      return res.status(404).json({
        error: {
          code: 'ACTIVE_JOB_NOT_FOUND',
          message: 'No active delivery was found for this rider.',
        },
      });
    }
    return res.json({ delivery_job: deliveryJob });
  } catch (error) {
    return next(error);
  }
}

async function getMyActiveRiderJob(req, res, next) {
  try {
    const deliveryJob = await riderModel.getActiveJobForRider(req.authUser.id);
    return res.json({ delivery_job: deliveryJob });
  } catch (error) {
    return next(error);
  }
}

async function setRiderAvailability(req, res, next) {
  if (typeof req.body?.online !== 'boolean') {
    return res.status(400).json({
      error: {
        code: 'INVALID_AVAILABILITY',
        message: 'The online field must be a boolean.',
      },
    });
  }

  try {
    const result = await riderService.setAvailability(
      req.authUser.id,
      req.body.online,
    );
    if (result.kind === 'active_delivery') {
      return res.status(409).json({
        error: {
          code: 'ACTIVE_DELIVERY',
          message: 'Finish your active delivery before going offline.',
        },
      });
    }
    return res.json({ availability: result.availability });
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
  if (req.body?.share_location !== true) {
    return res.status(400).json({
      error: {
        code: 'LOCATION_CONSENT_REQUIRED',
        message: 'Consent to share live location is required to accept a job.',
      },
    });
  }

  try {
    const result = await riderService.claimDeliveryJob({
      jobId: req.params.jobId,
      riderId: req.authUser.id,
      idempotencyKey,
      shareLocation: true,
    });
    if (result.kind === 'conflict') {
      return res.status(409).json({
        error: {
          code: 'JOB_CLAIM_CONFLICT',
          message: 'This job is no longer available.',
        },
      });
    }
    if (result.kind === 'offline') {
      return res.status(409).json({
        error: {
          code: 'RIDER_OFFLINE',
          message: 'Go online before accepting a delivery.',
        },
      });
    }
    if (result.kind === 'active_delivery') {
      return res.status(409).json({
        error: {
          code: 'ACTIVE_DELIVERY',
          message: 'Finish your active delivery before accepting another.',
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
    longitude > 180 ||
    (accuracy !== undefined &&
      (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10000))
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
        accuracy: accuracy ?? null,
      },
    );
    if (recorded.kind === 'rate_limited') {
      res.set('Retry-After', '5');
      return res.status(429).json({
        error: {
          code: 'LOCATION_RATE_LIMITED',
          message: 'Wait before sending another location update.',
        },
      });
    }
    if (recorded.kind !== 'recorded') {
      return res.status(409).json({
        error: {
          code:
            recorded.kind === 'not_consented'
              ? 'LOCATION_CONSENT_REQUIRED'
              : 'LOCATION_NOT_ALLOWED',
          message:
            recorded.kind === 'not_consented'
              ? 'Location sharing consent is required.'
              : 'Location updates are not allowed for this job.',
        },
      });
    }
    return res.status(201).json({ message: 'Location recorded.' });
  } catch (error) {
    return next(error);
  }
}

async function updateLocationConsent(req, res, next) {
  if (typeof req.body?.share_location !== 'boolean') {
    return res.status(400).json({
      error: {
        code: 'INVALID_LOCATION_CONSENT',
        message: 'The share_location field must be a boolean.',
      },
    });
  }

  try {
    const result = await riderService.updateLocationConsent(
      req.params.jobId,
      req.authUser.id,
      req.body.share_location,
    );
    if (result.kind === 'inactive') {
      return res.status(409).json({
        error: {
          code: 'JOB_NOT_ACTIVE',
          message: 'Location sharing can only be changed during an active delivery.',
        },
      });
    }
    return res.json({ sharing: result.sharing });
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
    if (result.kind === 'payment_required') {
      return res.status(409).json({
        error: {
          code: 'PAYMENT_REQUIRED',
          message: 'A paid order is required before delivery can be completed.',
        },
      });
    }
    if (result.kind === 'ticket_required') {
      return res.status(409).json({
        error: {
          code: 'DELIVERY_TICKET_REQUIRED',
          message: 'Scan the customer’s delivery ticket before confirming delivery.',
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

async function validateDeliveryTicket(req, res, next) {
  const token = req.body?.ticket_token;
  if (typeof token !== 'string' || token.length > 2048) {
    return res.status(400).json({
      error: {
        code: 'INVALID_DELIVERY_TICKET',
        message: 'Scan a valid customer delivery ticket.',
      },
    });
  }

  try {
    const result = await riderService.validateDeliveryTicket(
      req.params.jobId,
      req.authUser.id,
      token,
    );
    if (result.kind === 'invalid_ticket') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DELIVERY_TICKET',
          message: 'This delivery ticket is invalid or expired.',
        },
      });
    }
    if (result.kind === 'payment_required') {
      return res.status(409).json({
        error: {
          code: 'PAYMENT_REQUIRED',
          message: 'This order is not eligible for delivery handoff.',
        },
      });
    }
    if (result.kind === 'inactive') {
      return res.status(409).json({
        error: {
          code: 'JOB_NOT_ACTIVE',
          message: 'This delivery is not active.',
        },
      });
    }
    return res.json({ validated: true });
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

async function getRiderCompletedDeliveries(req, res, next) {
  try {
    const deliveries = await riderModel.listCompletedDeliveries(req.authUser.id);
    return res.json({ deliveries });
  } catch (error) {
    return next(error);
  }
}

async function recordRiderPayout(req, res, next) {
  const rawAmount = req.body?.amount_kobo;
  const amountKobo =
    Number.isSafeInteger(rawAmount) && rawAmount > 0
      ? String(rawAmount)
      : typeof rawAmount === 'string' && /^[1-9]\d{0,14}$/.test(rawAmount)
        ? rawAmount
        : null;
  const reference = req.body?.reference;
  if (
    !amountKobo ||
    typeof reference !== 'string' ||
    !reference.trim() ||
    reference.trim().length > 120
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_PAYOUT',
        message: 'A positive amount_kobo and payout reference are required.',
      },
    });
  }

  try {
    const result = await riderService.recordPayout({
      riderId: req.params.riderId,
      staffId: req.authUser.id,
      amountKobo,
      reference: reference.trim(),
    });
    if (result.kind === 'rider_not_found') {
      return res.status(404).json({
        error: { code: 'RIDER_NOT_FOUND', message: 'Rider not found.' },
      });
    }
    if (result.kind === 'insufficient_balance') {
      return res.status(409).json({
        error: {
          code: 'INSUFFICIENT_RIDER_BALANCE',
          message: 'Payout exceeds the rider’s available balance.',
        },
      });
    }
    if (result.kind === 'duplicate_reference') {
      return res.status(409).json({
        error: {
          code: 'PAYOUT_REFERENCE_USED',
          message: 'This payout reference has already been recorded.',
        },
      });
    }
    return res.status(201).json({
      payout: result.payout,
      balance_kobo: result.balanceKobo,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  claimDeliveryJob,
  completeDelivery,
  getActiveRiderJob,
  getMyActiveRiderJob,
  getRiderCompletedDeliveries,
  getRiderEarnings,
  getRiderAvailability,
  listRiderOffers,
  markJobPickedUp,
  recordRiderPayout,
  recordRiderLocation,
  setRiderAvailability,
  updateLocationConsent,
  validateDeliveryTicket,
};
