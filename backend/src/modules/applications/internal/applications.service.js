const { pool } = require('../../../database/pool');
const shopsModule = require('../../shops');
const uploadsModule = require('../../uploads');
const usersModule = require('../../users');
const applicationsRepository = require('./applications.repository');

const APPLICATION_POLICY_VERSION = '1.0';

async function submitApplication({
  userId,
  applicationType,
  data,
  documents,
  policyVersion,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const roleName = applicationType === 'shop' ? 'shop_owner' : 'rider';
    if (
      applicationType === 'rider' &&
      (await usersModule.hasRole(userId, roleName, { tx: client }))
    ) {
      await client.query('ROLLBACK');
      return { kind: 'already_approved' };
    }

    if (
      await applicationsRepository.findPendingApplication(
        client,
        userId,
        applicationType,
      )
    ) {
      await client.query('ROLLBACK');
      return { kind: 'already_pending' };
    }

    const uploadIds = documents.map((document) => document.upload_id);
    const uploads = await uploadsModule.findOwnedCleanUploadsForApplication(
      client,
      userId,
      uploadIds,
    );
    if (uploads.length !== uploadIds.length) {
      await client.query('ROLLBACK');
      return { kind: 'documents_unavailable' };
    }

    const shopId =
      applicationType === 'shop'
        ? await shopsModule.createPendingShop(client, {
            ownerUserId: userId,
            name: data.shop_name,
            address: data.address,
            phone: data.phone,
          })
        : null;
    const application = await applicationsRepository.createApplication(client, {
      userId,
      applicationType,
      data,
      policyVersion,
      shopId,
    });
    await applicationsRepository.attachApplicationDocuments(
      client,
      application.id,
      documents,
    );
    await uploadsModule.retainUploadsUntilDecision(client, uploadIds);
    await applicationsRepository.insertAuditEvent(client, {
      actorUserId: userId,
      action: 'application.submitted',
      resourceId: application.id,
      metadata: { application_type: applicationType },
    });
    await client.query('COMMIT');
    return { kind: 'created', application };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' && error.constraint === 'role_applications_one_pending_per_type_idx') {
      return { kind: 'already_pending' };
    }
    throw error;
  } finally {
    client.release();
  }
}

async function decideApplication({
  applicationId,
  reviewerId,
  status,
  reason,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const application = await applicationsRepository.findForStaff(
      client,
      applicationId,
    );
    if (!application) {
      await client.query('ROLLBACK');
      return { kind: 'not_found' };
    }
    if (application.status !== 'pending') {
      await client.query('ROLLBACK');
      return { kind: 'already_decided' };
    }

    const documents = await applicationsRepository.findApplicationDocuments(
      client,
      applicationId,
    );
    const requiredTypes =
      application.application_type === 'rider'
        ? ['selfie', 'student_id']
        : ['shop_front'];
    const validDocuments = requiredTypes.every((type) =>
      documents.some(
        (document) =>
          document.document_type === type &&
          document.scan_status === 'clean',
      ),
    );
    if (!validDocuments) {
      await client.query('ROLLBACK');
      return { kind: 'documents_unavailable' };
    }

    const updated = await applicationsRepository.updateDecision(client, {
      applicationId,
      reviewerId,
      status,
      reason,
    });
    if (!updated) {
      await client.query('ROLLBACK');
      return { kind: 'already_decided' };
    }

    if (status === 'approved') {
      const roleName =
        application.application_type === 'shop' ? 'shop_owner' : 'rider';
      await usersModule.grantRole(client, application.user_id, roleName);
    }
    if (application.application_type === 'shop') {
      await shopsModule.updateShopApproval(
        client,
        application.shop_id,
        status,
      );
    }
    await uploadsModule.extendUploadRetentionAfterDecision(
      client,
      documents.map((doc) => doc.upload_id),
    );
    await applicationsRepository.insertAuditEvent(client, {
      actorUserId: reviewerId,
      action: `application.${status}`,
      resourceId: applicationId,
      metadata: {
        application_type: application.application_type,
      },
    });
    await client.query('COMMIT');
    return { kind: 'decided', application: updated };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function listForUser(userId) {
  return applicationsRepository.listForUser(userId);
}

function listForStaff(filters) {
  return applicationsRepository.listForStaff(filters);
}

module.exports = {
  APPLICATION_POLICY_VERSION,
  decideApplication,
  listForStaff,
  listForUser,
  submitApplication,
};
