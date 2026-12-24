process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const backendRoot = path.resolve(__dirname, '..', '..');
const srcRoot = path.join(backendRoot, 'src');
const modulesRoot = path.join(srcRoot, 'modules');
const testsRoot = path.join(backendRoot, 'tests');

function walkJsFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  return files;
}

function extractLocalRequires(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const specifiers = [];
  const pattern = /\brequire\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    specifiers.push(match[1]);
  }
  return specifiers;
}

test('every module follows the index.js + internal/ layout and exposes a strict public barrel', () => {
  const expectedModules = [
    'admin',
    'applications',
    'auth',
    'orders',
    'otp',
    'payments',
    'quotes',
    'riders',
    'shops',
    'uploads',
    'users',
    'withdrawals',
  ];

  const actualModules = fs
    .readdirSync(modulesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(actualModules, expectedModules);

  for (const moduleName of expectedModules) {
    const entries = fs
      .readdirSync(path.join(modulesRoot, moduleName), { withFileTypes: true })
      .map((entry) => entry.name)
      .sort();
    assert.deepEqual(
      entries,
      ['index.js', 'internal'],
      `${moduleName} module must contain only index.js and internal/`,
    );
  }

  const moduleContracts = [
    {
      name: 'otp',
      exports: [
        'createPendingChallenge',
        'deliverOtpChallenge',
        'validateOtpChallenge',
        'invalidOtpResponse',
        'providerErrorResponse',
        'createMessageCentralService',
      ],
      hidden: ['findPendingChallengeForUpdate', 'markChallengeConsumed'],
    },
    {
      name: 'uploads',
      exports: [
        'createRoutes',
        'checkScannerHealth',
        'cleanupExpiredUploads',
        'completeUpload',
        'createUpload',
        'getDownloadUrl',
        'inspectDocumentFile',
        'findCleanUploadForQuote',
        'findCleanUploadForOrder',
        'findOwnedCleanUploadsForApplication',
        'retainUploadsUntilDecision',
        'extendUploadRetentionAfterDecision',
        'scanStream',
        'checkScanner',
      ],
      hidden: ['setScanResult', 'findDownloadableObject', 'markObjectDeleted'],
    },
    {
      name: 'shops',
      exports: [
        'createRoutes',
        'requireShopOwner',
        'requireShopOwnerRole',
        'canManageShop',
        'createPendingShop',
        'creditOrderEarning',
        'findApprovedOnlineShopWithPrices',
        'verifyShopOpenForOrder',
        'updateShopApproval',
        'updatePrices',
        'transitionOrder',
        'isSupportedTransition',
      ],
      hidden: ['findManagedOrderForUpdate', 'lockShopForPriceUpdate'],
    },
    {
      name: 'quotes',
      exports: [
        'createRoutes',
        'DELIVERY_FEES_KOBO',
        'PAPER_SIZE_FACTOR',
        'calculateQuote',
        'createQuote',
        'findQuoteForOrder',
        'validateQuoteInput',
      ],
      hidden: ['insertQuote'],
    },
    {
      name: 'orders',
      exports: [
        'createRoutes',
        'createOrder',
        'createSupportReport',
        'findOrderForPayment',
        'getOrderForUser',
        'getTrackingForOrder',
        'listOrderEvents',
        'listOrdersForUser',
        'listSupportReports',
        'markOrderPaidAndRecordEvent',
        'markOrderPaymentFailedIfNoActive',
        'markOrderPaymentPending',
        'markOrderPaymentReversed',
        'markOrderPaymentReviewRequired',
      ],
      hidden: ['insertOrder', 'findTrackingForOrder'],
    },
    {
      name: 'payments',
      exports: [
        'createRoutes',
        'applyVerifiedTransaction',
        'createCheckout',
        'handleWebhook',
        'verifyLatestPayment',
        'createNovacCheckout',
        'verifyNovacTransaction',
        'koboToMajorUnits',
        'majorUnitsToKobo',
      ],
      hidden: ['insertPayment', 'lockOrderAndActivePayment'],
    },
    {
      name: 'riders',
      exports: [
        'createRoutes',
        'requireRider',
        'requireAssignedJob',
        'createDeliveryJobForOrder',
        'cleanupExpiredLocations',
        'claimDeliveryJob',
        'completeDelivery',
        'recordLocation',
        'recordPayout',
        'setAvailability',
        'updateLocationConsent',
        'validateDeliveryTicket',
        'getEarnings',
        'listOffers',
      ],
      hidden: ['claimAvailableJob', 'findActiveJobForUpdate', 'addPayout'],
    },
    {
      name: 'withdrawals',
      exports: [
        'createRoutes',
        'decideWithdrawal',
        'listWithdrawals',
        'listWithdrawalsForStaff',
        'requestWithdrawal',
      ],
      hidden: ['lockAccountForUpdate', 'insertWithdrawal'],
    },
    {
      name: 'applications',
      exports: [
        'createRoutes',
        'APPLICATION_POLICY_VERSION',
        'decideApplication',
        'listForStaff',
        'listForUser',
        'submitApplication',
      ],
      hidden: ['findPendingApplication', 'updateDecision'],
    },
    {
      name: 'admin',
      exports: [
        'createRoutes',
        'requireStaff',
        'requireStaffPermission',
        'acceptStaffInvitation',
        'createStaffInvitation',
        'findStaffMembership',
        'resetStaffMfa',
        'findOrderHistoryForStaff',
        'getAnalytics',
        'listOrdersForStaff',
        'listSupportReports',
        'updateSupportReport',
      ],
      hidden: ['findInvitationForUpdate', 'insertInvitation'],
    },
  ];

  for (const contract of moduleContracts) {
    const barrel = require(path.join(modulesRoot, contract.name));
    assert.deepEqual(Object.keys(barrel).sort(), [...contract.exports].sort());
    for (const key of contract.exports) {
      assert.notEqual(barrel[key], undefined, `${contract.name}.${key} must be defined`);
    }
    for (const hiddenKey of contract.hidden) {
      assert.equal(
        Object.hasOwn(barrel, hiddenKey),
        false,
        `${contract.name} must not expose internal helper ${hiddenKey}`,
      );
    }
  }
});

test('modules have no deep internal imports, legacy layers are removed, and module dependencies form a DAG', () => {
  for (const legacyDir of ['controllers', 'models', 'routes', 'services']) {
    assert.equal(
      fs.existsSync(path.join(srcRoot, legacyDir)),
      false,
      `Legacy directory src/${legacyDir} must be removed`,
    );
  }

  const middlewareFiles = fs
    .readdirSync(path.join(srcRoot, 'middleware'))
    .sort();
  assert.deepEqual(middlewareFiles, ['authenticate.js', 'requireSameOrigin.js']);

  const allFiles = [...walkJsFiles(srcRoot), ...walkJsFiles(testsRoot)];
  const moduleGraph = new Map();

  for (const filePath of allFiles) {
    const relFromSrc = path.relative(srcRoot, filePath);
    const inModuleMatch = relFromSrc.match(/^modules\/([^/]+)\//);
    const ownerModule = inModuleMatch ? inModuleMatch[1] : null;
    if (ownerModule && !moduleGraph.has(ownerModule)) {
      moduleGraph.set(ownerModule, new Set());
    }

    for (const specifier of extractLocalRequires(filePath)) {
      const resolved = path.resolve(path.dirname(filePath), specifier);
      const targetRelFromSrc = path.relative(srcRoot, resolved);
      if (targetRelFromSrc.startsWith('..')) continue;

      assert.equal(
        /^(models|services|controllers|routes)\//.test(targetRelFromSrc),
        false,
        `${path.relative(backendRoot, filePath)} must not import legacy path ${specifier}`,
      );

      const targetModuleMatch = targetRelFromSrc.match(/^modules\/([^/]+)(?:\/(.*))?$/);
      if (!targetModuleMatch) continue;

      const targetModule = targetModuleMatch[1];
      const targetSubpath = targetModuleMatch[2] || '';

      if (targetModule !== ownerModule) {
        assert.ok(
          targetSubpath === '' || targetSubpath === 'index' || targetSubpath === 'index.js',
          `${path.relative(backendRoot, filePath)} must import modules/${targetModule} via its public barrel, not ${specifier}`,
        );
        if (ownerModule) {
          moduleGraph.get(ownerModule).add(targetModule);
        }
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();

  function assertAcyclic(node) {
    if (visited.has(node)) return;
    assert.equal(visiting.has(node), false, `Circular dependency involving module ${node}`);
    visiting.add(node);
    for (const dep of moduleGraph.get(node) || []) {
      assertAcyclic(dep);
    }
    visiting.delete(node);
    visited.add(node);
  }

  for (const moduleName of moduleGraph.keys()) {
    assertAcyclic(moduleName);
  }
});
