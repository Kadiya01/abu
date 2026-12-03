import { db, initSchema, newId } from './db.ts';
import { encryptSensitive } from './crypto.ts';

export function seedDatabase(): void {
  initSchema();

  const providerCount = db.prepare('SELECT COUNT(*) as c FROM vtu_providers').get() as { c: number };
  if (providerCount.c === 0) {
    const p1 = 'prov-vtpass';
    const p2 = 'prov-clubkonnect';
    const p3 = 'prov-simhost';

    const insertProv = db.prepare(`
      INSERT INTO vtu_providers (id, name, adapter_code, base_url, api_key_encrypted, secret_key_encrypted, wallet_balance, is_active, priority_order, simulated_mode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertProv.run(
      p1,
      'VTPass Enterprise Gateway',
      'VTPASS_SANDBOX',
      'https://sandbox.vtpass.com/api',
      encryptSensitive('sandbox-vtpass-key'),
      encryptSensitive('sandbox-vtpass-secret'),
      485200.0,
      1,
      1,
      'NORMAL'
    );
    insertProv.run(
      p2,
      'BilalSada / ClubKonnect Aggregator',
      'BILAL_SANDBOX',
      'https://www.nellobytesystems.com/APIV1',
      encryptSensitive('sandbox-bilal-key'),
      encryptSensitive('sandbox-bilal-secret'),
      312500.0,
      1,
      2,
      'NORMAL'
    );
    insertProv.run(
      p3,
      'SimHost Direct MNO Server',
      'SIMHOST_SANDBOX',
      'https://simhostng.com/api',
      encryptSensitive('sandbox-simhost-key'),
      encryptSensitive('sandbox-simhost-secret'),
      148000.0,
      1,
      3,
      'NORMAL'
    );
  }

  const productCount = db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number };
  if (productCount.c === 0) {
    const insertProd = db.prepare(`
      INSERT INTO products (
        id, category, network_or_biller, plan_type, name, validity,
        cost_price, smart_earner_price, reseller_price, api_vendor_price,
        primary_provider_id, primary_plan_code, secondary_provider_id, secondary_plan_code, is_available
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const p1 = 'prov-vtpass';
    const p2 = 'prov-clubkonnect';
    const p3 = 'prov-simhost';

    const catalog: Array<[string, string, string, string, string, number, number, number, number, string, string, string, string]> = [
      // MTN Data
      ['DATA', 'MTN', 'SME', 'MTN 500MB SME', '30 Days', 130, 145, 138, 134, p1, 'MTN_SME_500', p2, 'CK_MTN_500'],
      ['DATA', 'MTN', 'SME', 'MTN 1GB SME', '30 Days', 255, 280, 265, 260, p1, 'MTN_SME_1GB', p2, 'CK_MTN_1GB'],
      ['DATA', 'MTN', 'SME', 'MTN 2GB SME', '30 Days', 510, 560, 530, 520, p1, 'MTN_SME_2GB', p2, 'CK_MTN_2GB'],
      ['DATA', 'MTN', 'SME', 'MTN 3GB SME', '30 Days', 765, 835, 795, 780, p1, 'MTN_SME_3GB', p2, 'CK_MTN_3GB'],
      ['DATA', 'MTN', 'SME', 'MTN 5GB SME', '30 Days', 1275, 1380, 1320, 1295, p1, 'MTN_SME_5GB', p2, 'CK_MTN_5GB'],
      ['DATA', 'MTN', 'SME', 'MTN 10GB SME', '30 Days', 2550, 2750, 2630, 2590, p1, 'MTN_SME_10GB', p2, 'CK_MTN_10GB'],
      ['DATA', 'MTN', 'CG', 'MTN 1GB Corporate Gifting', '30 Days', 265, 290, 278, 272, p2, 'MTN_CG_1GB', p1, 'VT_MTN_CG_1GB'],
      ['DATA', 'MTN', 'CG', 'MTN 2GB Corporate Gifting', '30 Days', 530, 575, 552, 540, p2, 'MTN_CG_2GB', p1, 'VT_MTN_CG_2GB'],
      ['DATA', 'MTN', 'CG', 'MTN 5GB Corporate Gifting', '30 Days', 1325, 1430, 1370, 1345, p2, 'MTN_CG_5GB', p1, 'VT_MTN_CG_5GB'],
      ['DATA', 'MTN', 'DIRECT_GIFTING', 'MTN 1.5GB Direct Monthly', '30 Days', 950, 990, 975, 965, p1, 'MTN_DG_1500', p2, 'CK_MTN_DG_1500'],
      ['DATA', 'MTN', 'AWOOF', 'MTN 1GB Awoof Flash', '1 Day', 220, 250, 235, 228, p3, 'MTN_AWF_1GB', p1, 'VT_MTN_AWF_1GB'],
      ['DATA', 'MTN', 'AWOOF', 'MTN 3.5GB Awoof Weekend', '2 Days', 540, 595, 565, 555, p3, 'MTN_AWF_3500', p1, 'VT_MTN_AWF_3500'],

      // Airtel Data
      ['DATA', 'AIRTEL', 'CG', 'Airtel 500MB Corporate', '30 Days', 142, 160, 150, 146, p1, 'AIR_CG_500', p2, 'CK_AIR_500'],
      ['DATA', 'AIRTEL', 'CG', 'Airtel 1GB Corporate', '30 Days', 278, 305, 290, 284, p1, 'AIR_CG_1GB', p2, 'CK_AIR_1GB'],
      ['DATA', 'AIRTEL', 'CG', 'Airtel 2GB Corporate', '30 Days', 556, 610, 580, 568, p1, 'AIR_CG_2GB', p2, 'CK_AIR_2GB'],
      ['DATA', 'AIRTEL', 'CG', 'Airtel 5GB Corporate', '30 Days', 1390, 1510, 1440, 1415, p1, 'AIR_CG_5GB', p2, 'CK_AIR_5GB'],
      ['DATA', 'AIRTEL', 'DIRECT_GIFTING', 'Airtel 3GB Direct Gifting', '30 Days', 1450, 1520, 1485, 1470, p1, 'AIR_DG_3GB', p2, 'CK_AIR_DG_3GB'],
      ['DATA', 'AIRTEL', 'AWOOF', 'Airtel 2GB Awoof Social', '2 Days', 360, 410, 385, 375, p3, 'AIR_AWF_2GB', p1, 'VT_AIR_AWF_2GB'],

      // Glo Data
      ['DATA', 'GLO', 'CG', 'Glo 500MB Corporate', '30 Days', 135, 155, 145, 140, p2, 'GLO_CG_500', p1, 'VT_GLO_500'],
      ['DATA', 'GLO', 'CG', 'Glo 1GB Corporate', '30 Days', 258, 285, 270, 264, p2, 'GLO_CG_1GB', p1, 'VT_GLO_1GB'],
      ['DATA', 'GLO', 'CG', 'Glo 2GB Corporate', '30 Days', 516, 565, 540, 528, p2, 'GLO_CG_2GB', p1, 'VT_GLO_2GB'],
      ['DATA', 'GLO', 'CG', 'Glo 5GB Corporate', '30 Days', 1290, 1410, 1345, 1315, p2, 'GLO_CG_5GB', p1, 'VT_GLO_5GB'],
      ['DATA', 'GLO', 'DIRECT_GIFTING', 'Glo 3.9GB Mega Direct', '30 Days', 940, 995, 970, 955, p1, 'GLO_DG_3900', p2, 'CK_GLO_DG_3900'],

      // 9mobile Data
      ['DATA', '9MOBILE', 'CG', '9mobile 500MB Corporate', '30 Days', 110, 130, 120, 115, p2, '9MOB_CG_500', p1, 'VT_9MOB_500'],
      ['DATA', '9MOBILE', 'CG', '9mobile 1GB Corporate', '30 Days', 195, 225, 210, 202, p2, '9MOB_CG_1GB', p1, 'VT_9MOB_1GB'],
      ['DATA', '9MOBILE', 'CG', '9mobile 2GB Corporate', '30 Days', 390, 445, 415, 402, p2, '9MOB_CG_2GB', p1, 'VT_9MOB_2GB'],
      ['DATA', '9MOBILE', 'DIRECT_GIFTING', '9mobile 4.5GB Direct', '30 Days', 1800, 1920, 1860, 1830, p1, '9MOB_DG_4500', p2, 'CK_9MOB_DG_4500'],

      // Airtime (unit = ₦100 face value rate multiplier; backend computes custom amount ₦50–₦50,000)
      ['AIRTIME', 'MTN', 'VTU', 'MTN VTU Airtime (2%–3.5% Discount)', 'Instant', 96.2, 98.0, 97.0, 96.5, p1, 'MTN_VTU', p2, 'CK_MTN_VTU'],
      ['AIRTIME', 'AIRTEL', 'VTU', 'Airtel VTU Airtime (2%–3.5% Discount)', 'Instant', 96.2, 98.0, 97.0, 96.5, p1, 'AIR_VTU', p2, 'CK_AIR_VTU'],
      ['AIRTIME', 'GLO', 'VTU', 'Glo VTU Airtime (3%–4.5% Discount)', 'Instant', 95.0, 97.5, 96.2, 95.5, p2, 'GLO_VTU', p1, 'VT_GLO_VTU'],
      ['AIRTIME', '9MOBILE', 'VTU', '9mobile VTU Airtime (3%–4.5% Discount)', 'Instant', 95.0, 97.5, 96.2, 95.5, p2, '9MOB_VTU', p1, 'VT_9MOB_VTU'],
      ['AIRTIME', 'MTN', 'SHARE_AND_SELL', 'MTN Share & Sell (4%–5% Discount)', 'Instant', 94.5, 96.5, 95.5, 95.0, p3, 'MTN_SNS', p1, 'VT_MTN_SNS'],

      // Electricity DisCos (fee stored in price fields; face amount added dynamically)
      ['ELECTRICITY', 'IKEDC', 'PREPAID', 'Ikeja Electric (IKEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'ikeja-electric', p2, 'CK_IKEDC'],
      ['ELECTRICITY', 'EKEDC', 'PREPAID', 'Eko Electric (EKEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'eko-electric', p2, 'CK_EKEDC'],
      ['ELECTRICITY', 'AEDC', 'PREPAID', 'Abuja Electric (AEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'abuja-electric', p2, 'CK_AEDC'],
      ['ELECTRICITY', 'KEDCO', 'PREPAID', 'Kano Electric (KEDCO) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'kano-electric', p2, 'CK_KEDCO'],
      ['ELECTRICITY', 'KAEDCO', 'PREPAID', 'Kaduna Electric (KAEDCO) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'kaduna-electric', p2, 'CK_KAEDCO'],
      ['ELECTRICITY', 'IBEDC', 'PREPAID', 'Ibadan Electric (IBEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'ibadan-electric', p2, 'CK_IBEDC'],
      ['ELECTRICITY', 'EEDC', 'PREPAID', 'Enugu Electric (EEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'enugu-electric', p2, 'CK_EEDC'],
      ['ELECTRICITY', 'PHED', 'PREPAID', 'Port Harcourt Electric (PHED) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'portharcourt-electric', p2, 'CK_PHED'],
      ['ELECTRICITY', 'JEDC', 'PREPAID', 'Jos Electric (JEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'jos-electric', p2, 'CK_JEDC'],
      ['ELECTRICITY', 'BEDC', 'PREPAID', 'Benin Electric (BEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'benin-electric', p2, 'CK_BEDC'],
      ['ELECTRICITY', 'YEDC', 'PREPAID', 'Yola Electric (YEDC) Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'yola-electric', p2, 'CK_YEDC'],
      ['ELECTRICITY', 'ABA', 'PREPAID', 'Aba Power Electric Prepaid', 'Instant Token', 0, 100, 50, 25, p1, 'aba-electric', p2, 'CK_ABA'],
      ['ELECTRICITY', 'IKEDC', 'POSTPAID', 'Ikeja Electric (IKEDC) Postpaid', 'Instant Receipt', 0, 100, 50, 25, p1, 'ikeja-electric-postpaid', p2, 'CK_IKEDC_POST'],

      // Cable TV
      ['CABLE', 'DSTV', 'BOUQUET', 'DStv Padi Bouquet', '30 Days', 3450, 3600, 3530, 3500, p1, 'dstv-padi', p2, 'CK_DSTV_PADI'],
      ['CABLE', 'DSTV', 'BOUQUET', 'DStv Yanga Bouquet', '30 Days', 4920, 5100, 5020, 4980, p1, 'dstv-yanga', p2, 'CK_DSTV_YANGA'],
      ['CABLE', 'DSTV', 'BOUQUET', 'DStv Confam Bouquet', '30 Days', 9050, 9300, 9180, 9120, p1, 'dstv-confam', p2, 'CK_DSTV_CONFAM'],
      ['CABLE', 'DSTV', 'BOUQUET', 'DStv Compact Bouquet', '30 Days', 15300, 15700, 15500, 15420, p1, 'dstv-compact', p2, 'CK_DSTV_COMPACT'],
      ['CABLE', 'GOTV', 'BOUQUET', 'GOtv Smallie Monthly', '30 Days', 1520, 1575, 1550, 1535, p1, 'gotv-smallie', p2, 'CK_GOTV_SMALLIE'],
      ['CABLE', 'GOTV', 'BOUQUET', 'GOtv Jinja Bouquet', '30 Days', 3200, 3300, 3250, 3230, p1, 'gotv-jinja', p2, 'CK_GOTV_JINJA'],
      ['CABLE', 'GOTV', 'BOUQUET', 'GOtv Jolli Bouquet', '30 Days', 4720, 4850, 4790, 4760, p1, 'gotv-jolli', p2, 'CK_GOTV_JOLLI'],
      ['CABLE', 'GOTV', 'BOUQUET', 'GOtv Max Bouquet', '30 Days', 7020, 7200, 7120, 7080, p1, 'gotv-max', p2, 'CK_GOTV_MAX'],
      ['CABLE', 'STARTIMES', 'BOUQUET', 'StarTimes Basic Monthly', '30 Days', 2900, 3000, 2950, 2930, p1, 'startimes-basic', p2, 'CK_ST_BASIC'],
      ['CABLE', 'STARTIMES', 'BOUQUET', 'StarTimes Classic Monthly', '30 Days', 4350, 4500, 4430, 4400, p1, 'startimes-classic', p2, 'CK_ST_CLASSIC'],
      ['CABLE', 'SHOWMAX', 'BOUQUET', 'Showmax Mobile Monthly', '30 Days', 1540, 1600, 1570, 1555, p1, 'showmax-mobile', p2, 'CK_SHOWMAX'],

      // Exam ePINs
      ['EXAM', 'WAEC', 'PIN', 'WAEC Result Checker ePIN', 'Single Use', 3250, 3500, 3380, 3320, p1, 'waec-direct', p2, 'CK_WAEC'],
      ['EXAM', 'NECO', 'PIN', 'NECO Result Token ePIN', '5 Checks', 1120, 1250, 1180, 1150, p1, 'neco-token', p2, 'CK_NECO'],
      ['EXAM', 'NABTEB', 'PIN', 'NABTEB Result Checker ePIN', 'Single Use', 920, 1050, 980, 950, p1, 'nabteb-pin', p2, 'CK_NABTEB'],
      ['EXAM', 'JAMB', 'PIN', 'JAMB UTME / DE ePIN', 'Profile Linked', 6050, 6200, 6120, 6090, p1, 'jamb-utme', p2, 'CK_JAMB'],

      // Betting Wallet Funding (service fee + face amount)
      ['BETTING', 'BET9JA', 'WALLET', 'Bet9ja Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, 'bet9ja', p2, 'CK_BET9JA'],
      ['BETTING', 'SPORTYBET', 'WALLET', 'SportyBet Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, 'sportybet', p2, 'CK_SPORTYBET'],
      ['BETTING', '1XBET', 'WALLET', '1xBet Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, '1xbet', p2, 'CK_1XBET'],
      ['BETTING', 'BETKING', 'WALLET', 'BetKing Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, 'betking', p2, 'CK_BETKING'],
      ['BETTING', 'MSPORT', 'WALLET', 'MSport Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, 'msport', p2, 'CK_MSPORT'],
      ['BETTING', 'BANGBET', 'WALLET', 'BangBet Instant Wallet Top-Up', 'Instant', 0, 50, 25, 15, p1, 'bangbet', p2, 'CK_BANGBET'],

      // Recharge Card ePIN Printing
      ['EPIN', 'MTN', 'CARD_PRINT', 'MTN ₦100 Recharge ePIN', 'Non-Expiry', 96, 99, 97.5, 97, p3, 'MTN_PIN_100', p1, 'VT_MTN_PIN_100'],
      ['EPIN', 'MTN', 'CARD_PRINT', 'MTN ₦200 Recharge ePIN', 'Non-Expiry', 192, 198, 195, 194, p3, 'MTN_PIN_200', p1, 'VT_MTN_PIN_200'],
      ['EPIN', 'MTN', 'CARD_PRINT', 'MTN ₦500 Recharge ePIN', 'Non-Expiry', 480, 495, 487.5, 485, p3, 'MTN_PIN_500', p1, 'VT_MTN_PIN_500'],
      ['EPIN', 'AIRTEL', 'CARD_PRINT', 'Airtel ₦100 Recharge ePIN', 'Non-Expiry', 96, 99, 97.5, 97, p3, 'AIR_PIN_100', p1, 'VT_AIR_PIN_100'],
      ['EPIN', 'AIRTEL', 'CARD_PRINT', 'Airtel ₦500 Recharge ePIN', 'Non-Expiry', 480, 495, 487.5, 485, p3, 'AIR_PIN_500', p1, 'VT_AIR_PIN_500'],
      ['EPIN', 'GLO', 'CARD_PRINT', 'Glo ₦100 Recharge ePIN', 'Non-Expiry', 95, 98.5, 96.5, 96, p3, 'GLO_PIN_100', p1, 'VT_GLO_PIN_100'],
      ['EPIN', '9MOBILE', 'CARD_PRINT', '9mobile ₦100 Recharge ePIN', 'Non-Expiry', 95, 98.5, 96.5, 96, p3, '9MOB_PIN_100', p1, 'VT_9MOB_PIN_100'],
    ];

    for (const row of catalog) {
      insertProd.run(newId(), ...row);
    }
  }

  const upsertCfg = db.prepare(`
    INSERT INTO app_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO NOTHING
  `);

  upsertCfg.run(
    'notice_banner',
    JSON.stringify({
      enabled: true,
      message: 'Instant NUBAN funding active across Wema & Moniepoint MFB. MTN SME & CG delivering under 3s.',
      severity: 'info',
    })
  );
  upsertCfg.run(
    'network_status',
    JSON.stringify({
      MTN: { maintenance: false, note: 'Operational' },
      AIRTEL: { maintenance: false, note: 'Operational' },
      GLO: { maintenance: false, note: 'Operational' },
      '9MOBILE': { maintenance: false, note: 'Operational' },
    })
  );
  upsertCfg.run(
    'upgrade_fees',
    JSON.stringify({
      TOP_RESELLER: 2000,
      API_VENDOR: 10000,
    })
  );
}
