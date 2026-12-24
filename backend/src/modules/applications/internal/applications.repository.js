const { pool } = require('../../../database/pool');

async function findPendingApplication(client, userId, applicationType) {
  const result = await client.query(
    `SELECT id
     FROM role_applications
     WHERE user_id = $1 AND application_type = $2 AND status = 'pending'
     FOR UPDATE`,
    [userId, applicationType],
  );
  return result.rows[0] || null;
}

async function createApplication(
  client,
  { userId, applicationType, data, policyVersion, shopId },
) {
  const result = await client.query(
    `INSERT INTO role_applications (
       user_id, application_type, submitted_data, policy_version,
       policy_accepted_at, shop_id
     )
     VALUES ($1, $2, $3, $4, now(), $5)
     RETURNING id, user_id, application_type, status, submitted_data,
               policy_version, policy_accepted_at, submitted_at`,
    [userId, applicationType, data, policyVersion, shopId],
  );
  return result.rows[0];
}

async function attachApplicationDocuments(client, applicationId, documents) {
  for (const document of documents) {
    await client.query(
      `INSERT INTO application_documents (application_id, upload_id, document_type)
       VALUES ($1, $2, $3)`,
      [applicationId, document.upload_id, document.document_type],
    );
  }
}

async function listForUser(userId) {
  const result = await pool.query(
    `SELECT a.id, a.application_type, a.status, a.submitted_data,
            a.policy_version, a.policy_accepted_at, a.decision_reason,
            a.submitted_at, a.decided_at,
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', ad.id,
                'upload_id', ad.upload_id,
                'document_type', ad.document_type,
                'scan_status', u.scan_status
              ) ORDER BY ad.document_type)
              FROM application_documents ad
              JOIN uploads u ON u.id = ad.upload_id
              WHERE ad.application_id = a.id
            ), '[]'::jsonb) AS documents
     FROM role_applications a
     WHERE a.user_id = $1
     ORDER BY a.submitted_at DESC`,
    [userId],
  );
  return result.rows;
}

async function listForStaff({ status, applicationType, limit }) {
  const result = await pool.query(
    `SELECT a.id, a.application_type, a.status, a.submitted_data,
            a.policy_version, a.policy_accepted_at, a.decision_reason,
            a.submitted_at, a.decided_at, u.full_name, u.email,
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', ad.id,
                'upload_id', ad.upload_id,
                'document_type', ad.document_type,
                'scan_status', up.scan_status,
                'expires_at', up.expires_at
              ) ORDER BY ad.document_type)
              FROM application_documents ad
              JOIN uploads up ON up.id = ad.upload_id
              WHERE ad.application_id = a.id
            ), '[]'::jsonb) AS documents
     FROM role_applications a
     JOIN users u ON u.id = a.user_id
     WHERE ($1::text IS NULL OR a.status = $1)
       AND ($2::text IS NULL OR a.application_type = $2)
     ORDER BY a.submitted_at DESC
     LIMIT $3`,
    [status, applicationType, limit],
  );
  return result.rows;
}

async function findForStaff(client, applicationId) {
  const result = await client.query(
    `SELECT a.id, a.user_id, a.application_type, a.status,
            a.submitted_data, a.policy_version, a.policy_accepted_at,
            a.reviewer_user_id, a.decision_reason, a.submitted_at,
            a.decided_at, a.shop_id
     FROM role_applications a
     WHERE a.id = $1
     FOR UPDATE`,
    [applicationId],
  );
  return result.rows[0] || null;
}

async function findApplicationDocuments(client, applicationId) {
  const result = await client.query(
    `SELECT ad.upload_id, ad.document_type, u.scan_status, u.expires_at
     FROM application_documents ad
     JOIN uploads u ON u.id = ad.upload_id
     WHERE ad.application_id = $1
     ORDER BY ad.document_type
     FOR UPDATE OF u`,
    [applicationId],
  );
  return result.rows;
}

async function updateDecision(
  client,
  { applicationId, reviewerId, status, reason },
) {
  const result = await client.query(
    `UPDATE role_applications
     SET status = $2, reviewer_user_id = $3, decision_reason = $4,
         decided_at = now()
     WHERE id = $1 AND status = 'pending'
     RETURNING id, user_id, application_type, status, submitted_data,
               policy_version, policy_accepted_at, decision_reason,
               submitted_at, decided_at`,
    [applicationId, status, reviewerId, reason],
  );
  return result.rows[0] || null;
}

async function insertAuditEvent(
  client,
  { actorUserId, action, resourceId, metadata },
) {
  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id, metadata
     )
     VALUES ($1, $2, 'role_application', $3, $4)`,
    [actorUserId, action, resourceId, metadata],
  );
}

module.exports = {
  attachApplicationDocuments,
  createApplication,
  findApplicationDocuments,
  findForStaff,
  findPendingApplication,
  insertAuditEvent,
  listForStaff,
  listForUser,
  updateDecision,
};
