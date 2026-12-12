const applicationModel = require('../models/applicationModel');
const applicationService = require('../services/applicationService');

const RIDER_METHODS = new Set(['on_foot', 'bicycle', 'motorbike']);
const SHOP_METHODS = new Set(['pickup_only', 'own_runner']);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function validateDocuments(documents, applicationType) {
  const expected =
    applicationType === 'rider'
      ? ['student_id', 'selfie']
      : ['shop_front'];
  return (
    Array.isArray(documents) &&
    documents.length === expected.length &&
    expected.every((type) =>
      documents.some(
        (document) =>
          document?.document_type === type &&
          UUID_PATTERN.test(document.upload_id || ''),
      ),
    ) &&
    new Set(documents.map((document) => document.document_type)).size ===
      expected.length
  );
}

function applicationBodyError() {
  return {
    error: {
      code: 'INVALID_APPLICATION',
      message: 'Check the application details, evidence, and policy acceptance.',
    },
  };
}

async function submit(req, res, next, applicationType) {
  const { data, documents, policy_version: policyVersion, accepted_policy: acceptedPolicy } =
    req.body || {};
  const validData =
    applicationType === 'rider'
      ? isText(data?.area, 120) &&
        RIDER_METHODS.has(data?.delivery_method)
      : isText(data?.shop_name, 120) &&
        isText(data?.address, 255) &&
        typeof data?.phone === 'string' &&
        /^\d{11}$/.test(data.phone) &&
        (data.business_number == null ||
          (typeof data.business_number === 'string' &&
            data.business_number.trim().length <= 120)) &&
        SHOP_METHODS.has(data?.delivery_method);

  if (
    !validData ||
    !validateDocuments(documents, applicationType) ||
    acceptedPolicy !== true ||
    policyVersion !== applicationService.APPLICATION_POLICY_VERSION
  ) {
    return res.status(400).json(applicationBodyError());
  }

  const safeData =
    applicationType === 'rider'
      ? {
          area: data.area.trim(),
          delivery_method: data.delivery_method,
        }
      : {
          shop_name: data.shop_name.trim(),
          address: data.address.trim(),
          phone: data.phone,
          business_number: data.business_number?.trim() || null,
          delivery_method: data.delivery_method,
        };

  try {
    const result = await applicationService.submitApplication({
      userId: req.authUser.id,
      applicationType,
      data: safeData,
      documents,
      policyVersion,
    });
    if (result.kind === 'already_approved') {
      return res.status(409).json({
        error: {
          code: 'ROLE_ALREADY_APPROVED',
          message: 'This account already has the requested role.',
        },
      });
    }
    if (result.kind === 'already_pending') {
      return res.status(409).json({
        error: {
          code: 'APPLICATION_ALREADY_PENDING',
          message: 'An application of this type is already under review.',
        },
      });
    }
    if (result.kind === 'documents_unavailable') {
      return res.status(409).json({
        error: {
          code: 'APPLICATION_DOCUMENTS_UNAVAILABLE',
          message: 'All evidence must belong to you and pass the malware scan.',
        },
      });
    }
    return res.status(201).json({ application: result.application });
  } catch (error) {
    return next(error);
  }
}

function submitRiderApplication(req, res, next) {
  return submit(req, res, next, 'rider');
}

function submitShopApplication(req, res, next) {
  return submit(req, res, next, 'shop');
}

async function listMyApplications(req, res, next) {
  try {
    const applications = await applicationModel.listForUser(req.authUser.id);
    return res.json({ applications });
  } catch (error) {
    return next(error);
  }
}

async function listApplications(req, res, next) {
  const { status, type } = req.query;
  if (
    (status && !['pending', 'approved', 'rejected'].includes(status)) ||
    (type && !['shop', 'rider'].includes(type))
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_APPLICATION_FILTER',
        message: 'Use a supported application status or type.',
      },
    });
  }
  const rawLimit = Number(req.query.limit || 100);
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
    return res.status(400).json({
      error: { code: 'INVALID_LIMIT', message: 'Limit must be between 1 and 100.' },
    });
  }

  try {
    const applications = await applicationModel.listForStaff({
      status: status || null,
      applicationType: type || null,
      limit: rawLimit,
    });
    return res.json({ applications });
  } catch (error) {
    return next(error);
  }
}

async function decideApplication(req, res, next) {
  const status = req.body?.status;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (
    !['approved', 'rejected'].includes(status) ||
    (status === 'rejected' && (reason.length < 5 || reason.length > 1000)) ||
    reason.length > 1000
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_APPLICATION_DECISION',
        message: 'Choose approve or reject and provide a reason when rejecting.',
      },
    });
  }

  try {
    const result = await applicationService.decideApplication({
      applicationId: req.params.applicationId,
      reviewerId: req.authUser.id,
      status,
      reason: reason || null,
    });
    if (result.kind === 'not_found') {
      return res.status(404).json({
        error: { code: 'APPLICATION_NOT_FOUND', message: 'Application not found.' },
      });
    }
    if (result.kind === 'already_decided') {
      return res.status(409).json({
        error: {
          code: 'APPLICATION_ALREADY_DECIDED',
          message: 'This application has already been decided.',
        },
      });
    }
    if (result.kind === 'documents_unavailable') {
      return res.status(409).json({
        error: {
          code: 'APPLICATION_DOCUMENTS_UNAVAILABLE',
          message: 'The required evidence is missing, expired, or not scan-clean.',
        },
      });
    }
    return res.json({ application: result.application });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  decideApplication,
  listApplications,
  listMyApplications,
  submitRiderApplication,
  submitShopApplication,
};
