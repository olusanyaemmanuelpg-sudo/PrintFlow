const shopModel = require('../models/shopModel');

function requireShopOwnerRole(req, res, next) {
  if (!req.authUser.roles?.includes('shop_owner')) {
    return res.status(403).json({
      error: { code: 'SHOP_OWNER_REQUIRED', message: 'Approved shop owner role required.' },
    });
  }
  return next();
}

async function requireShopOwner(req, res, next) {
  const canManageShop = await shopModel.canManageShop(
    req.params.shopId,
    req.authUser.id,
  );
  if (!canManageShop) {
    return res.status(403).json({ error: { code: 'SHOP_FORBIDDEN', message: 'You cannot manage this shop.' } });
  }
  return next();
}

module.exports = { requireShopOwner, requireShopOwnerRole };
