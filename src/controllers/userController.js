function getMe(req, res) {
  const {
    id,
    full_name: fullName,
    email,
    email_verified_at: emailVerifiedAt,
    roles,
  } = req.authUser;

  res.status(200).json({
    user: { id, fullName, email, emailVerifiedAt, roles },
  });
}

module.exports = { getMe };
