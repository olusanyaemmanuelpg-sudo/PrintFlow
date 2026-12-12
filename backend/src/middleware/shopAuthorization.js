const shopModel = require('../models/shopModel');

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

module.exports = { requireShopOwner };
