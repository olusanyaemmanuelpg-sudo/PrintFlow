const usersModule = require('../modules/users');
const adminModel = require('../models/adminModel');
const staffModel = require('../models/staffModel');
const staffService = require('../services/staffService');
const withdrawalService = require('../services/withdrawalService');
const { normalizeEmail } = require('../shared/validation');
const { getClientOrigin } = require('../config');

const USER_ROLES = new Set(['student', 'rider', 'shop_owner', 'staff']);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ORDER_STATUSES = new Set([
  'placed',
  'paid',
  'accepted',
  'printing',
  'ready',
  'handed_to_rider',
  'delivered',
  'collected',
  'cancelled',
]);
const PAYMENT_STATUSES = new Set([
  'unpaid',
  'pending',
  'paid',
  'failed',
  'refunded',
  'review_required',
]);
const REPORT_STATUSES = new Set(['open', 'in_progress', 'resolved']);
const WITHDRAWAL_STATUSES = new Set([
  'pending',
  'processing',
  'completed',
  'failed',
]);
const WITHDRAWAL_ACCOUNT_TYPES = new Set(['rider', 'shop']);

function parsePage(req, res) {
  if (
    (req.query.limit !== undefined && typeof req.query.limit !== 'string') ||
    (req.query.offset !== undefined && typeof req.query.offset !== 'string')
  ) {
    res.status(400).json({
      error: { code: 'INVALID_PAGINATION', message: 'Pagination values must be single numbers.' },
    });
    return null;
  }
  const limit = Number(req.query.limit || 25);
  const offset = Number(req.query.offset || 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    res.status(400).json({
      error: { code: 'INVALID_LIMIT', message: 'Limit must be between 1 and 100.' },
    });
    return null;
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) {
    res.status(400).json({
      error: { code: 'INVALID_OFFSET', message: 'Offset must be between 0 and 1000000.' },
    });
    return null;
  }
  return { limit, offset };
}

function parseSearch(req, res) {
  if (
    req.query.search !== undefined &&
    typeof req.query.search !== 'string'
  ) {
    res.status(400).json({
      error: { code: 'INVALID_SEARCH', message: 'Search must be a single string.' },
    });
    return null;
  }
  const search = typeof req.query.search === 'string'
    ? req.query.search.trim()
    : '';
  if (search.length > 100) {
    res.status(400).json({
      error: { code: 'INVALID_SEARCH', message: 'Search must be 100 characters or fewer.' },
    });
    return null;
  }
  return search;
}

async function listUsers(req, res, next) {
  const pagination = parsePage(req, res);
  if (!pagination) return;
  const search = parseSearch(req, res);
  if (search === null) return;
  const role = req.query.role || null;

  if (role && !USER_ROLES.has(role)) {
    return res.status(400).json({
      error: { code: 'INVALID_USER_ROLE', message: 'Choose a supported user role.' },
    });
  }
  try {
    const result = await usersModule.listUsersForStaff({
      search,
      role,
      ...pagination,
    });
    return res.json({
      users: result.users,
      pagination: { total: result.total, ...pagination },
    });
  } catch (error) {
    return next(error);
  }
}

async function getStaffProfile(req, res, next) {
  try {
    const membership = await staffModel.findMembership(req.authUser.id);
    if (!membership) {
      return res.status(403).json({
        error: {
          code: 'STAFF_PERMISSION_REQUIRED',
          message: 'Your staff account has no assigned permissions.',
        },
      });
    }
    return res.json({
      staff: {
        role: membership.staff_role,
        permissions: {
          applications: ['administrator', 'reviewer'].includes(
            membership.staff_role,
          ),
          users: membership.staff_role === 'administrator',
          orders: ['administrator', 'support'].includes(
            membership.staff_role,
          ),
          analytics: membership.staff_role === 'administrator',
          support: ['administrator', 'support'].includes(
            membership.staff_role,
          ),
          staff: membership.staff_role === 'administrator',
        },
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function createStaffInvitation(req, res, next) {
  const email = normalizeEmail(req.body?.email);
  const staffRole = req.body?.staff_role;
  if (
    !email ||
    !['administrator', 'reviewer', 'support'].includes(staffRole)
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_STAFF_INVITATION',
        message: 'Provide a valid email address and staff role.',
      },
    });
  }

  try {
    const invitation = await staffService.createInvitation({
      email,
      staffRole,
      inviterId: req.authUser.id,
    });
    if (invitation.kind === 'user_not_found') {
      return res.status(404).json({
        error: {
          code: 'STAFF_INVITEE_NOT_FOUND',
          message: 'Invite an existing PrintFlow account by email address.',
        },
      });
    }
    if (invitation.kind === 'already_staff') {
      return res.status(409).json({
        error: {
          code: 'ALREADY_STAFF',
          message: 'This account already has staff access.',
        },
      });
    }
    res.set('Cache-Control', 'no-store');
    const invitationUrl = new URL(getClientOrigin());
    invitationUrl.hash = `staff?invite=${encodeURIComponent(invitation.token)}`;
    return res.status(201).json({
      invitation: {
        email: invitation.email,
        staff_role: invitation.staff_role,
        expires_at: invitation.expires_at,
        url: invitationUrl.toString(),
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function acceptStaffInvitation(req, res, next) {
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_STAFF_INVITATION',
        message: 'The staff invitation is invalid or expired.',
      },
    });
  }
  if (!req.authUser.email) {
    return res.status(403).json({
      error: {
        code: 'VERIFIED_EMAIL_REQUIRED',
        message: 'Sign in with the email address that received the invitation.',
      },
    });
  }

  try {
    const result = await staffService.acceptInvitation({
      token,
      userId: req.authUser.id,
      email: req.authUser.email,
    });
    if (result.kind === 'invalid_invitation') {
      return res.status(404).json({
        error: {
          code: 'INVALID_STAFF_INVITATION',
          message: 'The staff invitation is invalid or expired.',
        },
      });
    }
    if (result.kind === 'already_staff') {
      return res.status(409).json({
        error: {
          code: 'ALREADY_STAFF',
          message: 'This account already has staff access.',
        },
      });
    }
    res.set('Cache-Control', 'no-store');
    return res.status(201).json({
      staff_role: result.staffRole,
      mfa_enrollment_uri: result.provisioningUri,
      message:
        'Scan this enrollment URI with an authenticator app, then sign in again using your staff credentials and TOTP code.',
    });
  } catch (error) {
    return next(error);
  }
}

async function resetStaffMfa(req, res, next) {
  const email = normalizeEmail(req.body?.email);
  if (!email) {
    return res.status(400).json({
      error: {
        code: 'INVALID_STAFF_EMAIL',
        message: 'Provide the staff member’s valid email address.',
      },
    });
  }

  try {
    const result = await staffService.resetStaffMfa({
      email,
      actorUserId: req.authUser.id,
    });
    if (result.kind === 'staff_not_found') {
      return res.status(404).json({
        error: {
          code: 'STAFF_MEMBER_NOT_FOUND',
          message: 'No staff account was found for that email address.',
        },
      });
    }
    res.set('Cache-Control', 'no-store');
    return res.json({
      email: result.email,
      mfa_enrollment_uri: result.provisioningUri,
      message:
        'All sessions for this staff account were revoked. Deliver the new enrollment URI securely.',
    });
  } catch (error) {
    return next(error);
  }
}

async function listOrders(req, res, next) {
  const pagination = parsePage(req, res);
  if (!pagination) return;
  const search = parseSearch(req, res);
  if (search === null) return;
  const status = req.query.status || null;
  const paymentStatus = req.query.payment_status || null;
  if (
    (status && !ORDER_STATUSES.has(status)) ||
    (paymentStatus && !PAYMENT_STATUSES.has(paymentStatus))
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ORDER_FILTER',
        message: 'Choose a supported order or payment status.',
      },
    });
  }

  try {
    const result = await adminModel.listOrdersForStaff({
      search,
      status,
      paymentStatus,
      ...pagination,
    });
    return res.json({
      orders: result.orders,
      pagination: { ...pagination, total: result.total },
    });
  } catch (error) {
    return next(error);
  }
}

async function getOrderHistory(req, res, next) {
  if (!UUID_PATTERN.test(req.params.orderId)) {
    return res.status(400).json({
      error: { code: 'INVALID_ORDER_ID', message: 'The order ID is invalid.' },
    });
  }
  try {
    const order = await adminModel.findOrderHistoryForStaff(
      req.params.orderId,
      req.authUser.id,
    );
    if (!order) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      });
    }
    return res.json({ order });
  } catch (error) {
    return next(error);
  }
}

async function getAnalytics(req, res, next) {
  try {
    return res.json({ analytics: await adminModel.getAnalytics() });
  } catch (error) {
    return next(error);
  }
}

async function listSupportReports(req, res, next) {
  const pagination = parsePage(req, res);
  if (!pagination) return;
  const search = parseSearch(req, res);
  if (search === null) return;
  const status = req.query.status || null;
  if (status && !REPORT_STATUSES.has(status)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_REPORT_STATUS',
        message: 'Choose a supported support-report status.',
      },
    });
  }

  try {
    const result = await adminModel.listSupportReports({
      search,
      status,
      ...pagination,
    });
    return res.json({
      reports: result.reports,
      pagination: { ...pagination, total: result.total },
    });
  } catch (error) {
    return next(error);
  }
}

async function updateSupportReport(req, res, next) {
  if (!UUID_PATTERN.test(req.params.reportId)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_SUPPORT_REPORT_ID',
        message: 'The support report ID is invalid.',
      },
    });
  }
  const status = req.body?.status;
  const resolutionNote =
    typeof req.body?.resolution_note === 'string'
      ? req.body.resolution_note.trim()
      : '';
  if (
    !REPORT_STATUSES.has(status) ||
    (status === 'resolved' &&
      (resolutionNote.length < 5 || resolutionNote.length > 1000)) ||
    resolutionNote.length > 1000
  ) {
    return res.status(400).json({
      error: {
        code: 'INVALID_REPORT_UPDATE',
        message:
          'Choose a supported status and include a 5–1000 character resolution note when resolving.',
      },
    });
  }

  try {
    const report = await adminModel.updateSupportReport({
      reportId: req.params.reportId,
      actorUserId: req.authUser.id,
      status,
      resolutionNote: resolutionNote || null,
    });
    if (!report) {
      return res.status(404).json({
        error: { code: 'SUPPORT_REPORT_NOT_FOUND', message: 'Report not found.' },
      });
    }
    return res.json({ report });
  } catch (error) {
    return next(error);
  }
}

async function listWithdrawals(req, res, next) {
  const pagination = parsePage(req, res);
  if (!pagination) return;
  const search = parseSearch(req, res);
  if (search === null) return;

  const status = req.query.status || null;
  const accountType = req.query.account_type || null;

  if (status && !WITHDRAWAL_STATUSES.has(status)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_WITHDRAWAL_STATUS',
        message: 'Choose a supported withdrawal status.',
      },
    });
  }
  if (accountType && !WITHDRAWAL_ACCOUNT_TYPES.has(accountType)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_ACCOUNT_TYPE',
        message: 'Choose rider or shop.',
      },
    });
  }

  try {
    const result = await withdrawalService.listWithdrawalsForStaff({
      search,
      status,
      accountType,
      ...pagination,
    });
    return res.json({
      withdrawals: result.withdrawals,
      summary: result.summary,
      pagination: { ...pagination, total: result.total },
    });
  } catch (error) {
    return next(error);
  }
}

async function decideWithdrawal(req, res, next) {
  if (!UUID_PATTERN.test(req.params.withdrawalId)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_WITHDRAWAL_ID',
        message: 'The withdrawal ID is invalid.',
      },
    });
  }
  const decision = req.body?.decision;
  const settlementReference =
    typeof req.body?.settlement_reference === 'string'
      ? req.body.settlement_reference.trim()
      : '';
  const failureReason =
    typeof req.body?.failure_reason === 'string'
      ? req.body.failure_reason.trim()
      : '';

  if (!['pay', 'reject'].includes(decision)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_WITHDRAWAL_DECISION',
        message: 'Decision must be pay or reject.',
      },
    });
  }
  if (settlementReference.length > 120) {
    return res.status(400).json({
      error: {
        code: 'INVALID_SETTLEMENT_REFERENCE',
        message: 'Settlement reference must be 120 characters or fewer.',
      },
    });
  }
  if (decision === 'reject' && (failureReason.length < 3 || failureReason.length > 255)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_REJECTION_REASON',
        message: 'Provide a rejection reason (3–255 characters) before refunding.',
      },
    });
  }

  try {
    const result = await withdrawalService.decideWithdrawal({
      withdrawalId: req.params.withdrawalId,
      staffUserId: req.authUser.id,
      decision,
      settlementReference: settlementReference || null,
      failureReason: failureReason || null,
    });
    if (result.kind === 'not_found') {
      return res.status(404).json({
        error: {
          code: 'WITHDRAWAL_NOT_FOUND',
          message: 'Withdrawal request not found.',
        },
      });
    }
    if (result.kind === 'already_processed') {
      return res.status(409).json({
        error: {
          code: 'WITHDRAWAL_ALREADY_PROCESSED',
          message: 'This withdrawal request has already been processed.',
        },
      });
    }
    return res.json({ withdrawal: result.withdrawal });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  acceptStaffInvitation,
  createStaffInvitation,
  decideWithdrawal,
  getStaffProfile,
  getAnalytics,
  getOrderHistory,
  listOrders,
  listSupportReports,
  listUsers,
  listWithdrawals,
  resetStaffMfa,
  updateSupportReport,
};
