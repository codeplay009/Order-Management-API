const authService = require('../services/auth.service');

async function login(req, res, next) {
  try {
    const { email, password, organisationId, organisationName } = req.body || {};
    const result = await authService.login({
      email,
      password,
      organisationId,
      organisationName,
    });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await authService.getCurrentUser(
      req.user.userId,
      req.user.organisationId
    );
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  login,
  getMe,
};
