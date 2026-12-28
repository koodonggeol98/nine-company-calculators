/* ==========================================================================
   NINE COMPANY Free Calculators — calculation core
   Pure functions only (no DOM). Loaded by index.html and by the unit tests.
   Exposed as globalThis.NineCalc (browser) and module.exports (CommonJS).
   ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NineCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */
  function num(v, fallback) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : (fallback || 0);
    if (v === null || v === undefined) return fallback || 0;
    var n = parseFloat(String(v).replace(/[,\s]/g, ''));
    return Number.isFinite(n) ? n : (fallback || 0);
  }
  function nonNeg(v, fallback) {
    return Math.max(0, num(v, fallback));
  }
  function round2(x) {
    return Math.round((x + Number.EPSILON) * 100) / 100;
  }

  /* ------------------------------------------------------------------ */
  /* 1. CAFE MENU COST & MARGIN (KR)                                     */
  /* ------------------------------------------------------------------ */
  /**
   * @param {object} input
   * @param {number} input.price          판매가 (원)
   * @param {boolean} input.vatIncluded   true = 판매가에 부가세 포함(기본), false = 부가세 별도
   * @param {Array<{name?:string,cost:number}>} input.items  재료·포장 원가 항목
   * @param {number} input.cardRate       카드 수수료율 (%)
   * @param {number} input.deliveryRate   배달앱 수수료율 (%) — 옵션, 0이면 미적용
   * @param {number} input.targetMargin   목표 마진율 (%) — 공급가(부가세 제외) 기준
   */
  function calcCafe(input) {
    var o = input || {};
    var price = nonNeg(o.price);
    var vatIncluded = o.vatIncluded !== false; // default: VAT 포함
    var cardRate = nonNeg(o.cardRate);
    var deliveryRate = nonNeg(o.deliveryRate);
    var targetMargin = Math.min(99, nonNeg(o.targetMargin));
    var items = Array.isArray(o.items) ? o.items : [];

    var directCost = 0;
    for (var i = 0; i < items.length; i++) {
      directCost += nonNeg(items[i] && items[i].cost);
    }

    var feeRate = (cardRate + deliveryRate) / 100; // 0.015 = 1.5%
    var supplyPrice = vatIncluded ? price / 1.1 : price; // 부가세 제외 매출(공급가)
    var vat = vatIncluded ? price - supplyPrice : price * 0.1;
    var fees = price * feeRate; // 수수료는 고객 결제 금액(VAT 포함 총액) 기준
    var totalCost = directCost + fees;
    var profit = supplyPrice - totalCost; // 건당 순이익 (부가세 제외 기준)
    var costRate = supplyPrice > 0 ? (totalCost / supplyPrice) * 100 : 0;
    var marginRate = supplyPrice > 0 ? (profit / supplyPrice) * 100 : 0;

    // 목표 마진율 m을 만족하는 최소 판매가 g 구하기:
    //  VAT 포함: (g/1.1 - D - g*r) / (g/1.1) = m  → g = D / ((1-m)/1.1 - r)
    //  VAT 별도: (g   - D - g*r) / g           = m  → g = D / (1 - m - r)
    var m = targetMargin / 100;
    var denom = vatIncluded ? (1 - m) / 1.1 - feeRate : (1 - m) - feeRate;
    var recommendedPrice = null;
    if (denom > 0) {
      if (directCost > 0) {
        recommendedPrice = Math.ceil((directCost / denom) / 100) * 100; // 100원 단위 올림
        if (recommendedPrice < 100) recommendedPrice = 100;
      } else {
        recommendedPrice = 0;
      }
    }
    var targetMet = marginRate + 1e-9 >= targetMargin;
    var marginGap = marginRate - targetMargin; // +면 목표 초과, -면 부족

    return {
      price: price,
      vatIncluded: vatIncluded,
      cardRate: cardRate,
      deliveryRate: deliveryRate,
      targetMargin: targetMargin,
      directCost: round2(directCost),
      feeRate: round2(cardRate + deliveryRate),
      fees: round2(fees),
      totalCost: round2(totalCost),
      supplyPrice: round2(supplyPrice),
      vat: round2(vat),
      profit: round2(profit),
      costRate: round2(costRate),
      marginRate: round2(marginRate),
      recommendedPrice: recommendedPrice,
      recommendedFeasible: recommendedPrice !== null,
      targetMet: targetMet,
      marginGap: round2(marginGap)
    };
  }

  /* ------------------------------------------------------------------ */
  /* 2. KR SOLO BUSINESS TAX RESERVE                                     */
  /* ------------------------------------------------------------------ */
  /**
   * @param {object} input
   * @param {number} input.sales        월 매출 (원)
   * @param {number} input.purchases    월 매입·경비 (원)
   * @param {boolean} input.vatIncluded true = 입력 금액에 부가세 포함(기본), false = 부가세 별도
   * @param {'general'|'simple'} input.bizType  과세유형
   * @param {number} input.simpleRate   간이과세 업종 부가세율 (%) 1.5~4
   * @param {number} input.incomeTaxRate 종합소득세 적립률 (%) — 순수익 기준
   */
  function calcKrTax(input) {
    var o = input || {};
    var sales = nonNeg(o.sales);
    var purchases = nonNeg(o.purchases);
    var vatIncluded = o.vatIncluded !== false;
    var bizType = o.bizType === 'simple' ? 'simple' : 'general';
    var simpleRate = nonNeg(o.simpleRate === undefined ? 3 : o.simpleRate);
    var incomeTaxRate = Math.min(60, nonNeg(o.incomeTaxRate === undefined ? 15 : o.incomeTaxRate));

    var supplySales = vatIncluded ? sales / 1.1 : sales;
    var supplyPurchases = vatIncluded ? purchases / 1.1 : purchases;
    var cashIn = vatIncluded ? sales : sales * 1.1; // 실제 통장에 들어오는 금액
    var cashOut = vatIncluded ? purchases : purchases * 1.1; // 실제 나간 금액
    var netIncome = supplySales - supplyPurchases; // 월 순수익 (공급가 기준)
    var cashMargin = cashIn - cashOut;

    var vat;
    if (bizType === 'general') {
      vat = Math.max(0, (supplySales - supplyPurchases) * 0.10); // 매출세액 - 매입세액
    } else {
      vat = supplySales * (simpleRate / 100); // 간이과세: 업종 부가세율 단순 적용
    }
    var vatRefundPossible = bizType === 'general' && supplyPurchases > supplySales;

    var incomeTax = Math.max(0, netIncome) * (incomeTaxRate / 100);
    var usableCash = cashMargin - vat - incomeTax; // 실제 사용 가능 순현금
    var totalTax = vat + incomeTax;
    var annualTaxReserve = totalTax * 12;
    var totalTaxRate = supplySales > 0 ? (totalTax / supplySales) * 100 : 0;

    return {
      sales: sales,
      purchases: purchases,
      vatIncluded: vatIncluded,
      bizType: bizType,
      simpleRate: simpleRate,
      incomeTaxRate: incomeTaxRate,
      supplySales: round2(supplySales),
      supplyPurchases: round2(supplyPurchases),
      cashIn: round2(cashIn),
      cashOut: round2(cashOut),
      cashMargin: round2(cashMargin),
      netIncome: round2(netIncome),
      vat: round2(vat),
      vatRefundPossible: vatRefundPossible,
      incomeTax: round2(incomeTax),
      usableCash: round2(usableCash),
      totalTax: round2(totalTax),
      totalTaxRate: round2(totalTaxRate),
      annualTaxReserve: round2(annualTaxReserve),
      annualNetIncome: round2(netIncome * 12)
    };
  }

  /* ------------------------------------------------------------------ */
  /* 3. US 1099 FREELANCER TAX & TAKE-HOME (EN) — tax year 2027          */
  /*    Federal brackets / standard deduction: IRS Rev. Proc. 2026-35   */
  /*    Social Security wage base 2027: SSA ($192,300)                   */
  /* ------------------------------------------------------------------ */
  var US = {
    year: 2027,
    source: 'IRS Rev. Proc. 2026-35 (TY 2027); SSA 2027 wage base',
    standardDeduction: { single: 16600, married: 33200 },
    brackets: {
      single: [
        { upTo: 12800, rate: 0.10 },
        { upTo: 52025, rate: 0.12 },
        { upTo: 109125, rate: 0.22 },
        { upTo: 208325, rate: 0.24 },
        { upTo: 264550, rate: 0.32 },
        { upTo: 661375, rate: 0.35 },
        { upTo: Infinity, rate: 0.37 }
      ],
      married: [
        { upTo: 25600, rate: 0.10 },
        { upTo: 104050, rate: 0.12 },
        { upTo: 218250, rate: 0.22 },
        { upTo: 416650, rate: 0.24 },
        { upTo: 529100, rate: 0.32 },
        { upTo: 793650, rate: 0.35 },
        { upTo: Infinity, rate: 0.37 }
      ]
    },
    ssWageBase: 192300,
    ssRate: 0.124, // Social Security part of SE tax
    medicareRate: 0.029, // Medicare part of SE tax
    addlMedicareRate: 0.009, // Additional Medicare Tax
    addlMedicareThreshold: { single: 200000, married: 250000 },
    seNetFactor: 0.9235, // Schedule SE: net earnings = net profit × 92.35%
    seMinNetEarnings: 400 // below $400 net earnings → no SE tax
  };

  function federalIncomeTax(taxableIncome, filingStatus) {
    var brackets = US.brackets[filingStatus] || US.brackets.single;
    var t = Math.max(0, taxableIncome);
    var tax = 0;
    var prev = 0;
    var marginalRate = brackets[0].rate;
    for (var i = 0; i < brackets.length; i++) {
      var b = brackets[i];
      var cap = Math.min(t, b.upTo);
      if (cap > prev) {
        tax += (cap - prev) * b.rate;
        marginalRate = b.rate;
      }
      prev = b.upTo;
      if (t <= b.upTo) break;
    }
    return { tax: tax, marginalRate: t > 0 ? marginalRate : 0 };
  }

  /**
   * @param {object} input
   * @param {number} input.grossIncome   Annual gross 1099 income ($)
   * @param {number} input.expenses      Deductible business expenses ($)
   * @param {'single'|'married'} input.filingStatus
   * @param {number} input.stateRate     State income tax rate (%)
   */
  function calcUs1099(input) {
    var o = input || {};
    var grossIncome = nonNeg(o.grossIncome);
    var expenses = nonNeg(o.expenses);
    var filingStatus = o.filingStatus === 'married' ? 'married' : 'single';
    var stateRate = nonNeg(o.stateRate === undefined ? 5 : o.stateRate);

    var netProfit = Math.max(0, grossIncome - expenses);
    var netEarnings = netProfit * US.seNetFactor;

    var ssTax = 0, medicareTax = 0, addlMedicareTax = 0, seTax = 0;
    if (netEarnings >= US.seMinNetEarnings) {
      ssTax = US.ssRate * Math.min(netEarnings, US.ssWageBase); // capped at wage base
      medicareTax = US.medicareRate * netEarnings; // no cap
      var threshold = US.addlMedicareThreshold[filingStatus];
      addlMedicareTax = US.addlMedicareRate * Math.max(0, netEarnings - threshold);
      seTax = ssTax + medicareTax + addlMedicareTax;
    }
    var ssTaxCapped = netEarnings > US.ssWageBase;
    var seDeduction = seTax * 0.5; // ½ SE tax is deductible above the line
    var agi = Math.max(0, netProfit - seDeduction);
    var standardDeduction = US.standardDeduction[filingStatus];
    var taxableIncome = Math.max(0, agi - standardDeduction);
    var fed = federalIncomeTax(taxableIncome, filingStatus);
    var federalTax = fed.tax;
    var stateTax = netProfit * (stateRate / 100); // simplified: flat rate on net profit
    var totalTax = seTax + federalTax + stateTax;
    var quarterlyPayment = totalTax / 4;
    var monthlyReserve = totalTax / 12;
    var netTakeHome = netProfit - totalTax;
    var monthlyTakeHome = netTakeHome / 12;
    var effectiveTaxRate = netProfit > 0 ? (totalTax / netProfit) * 100 : 0;

    return {
      taxYear: US.year,
      grossIncome: round2(grossIncome),
      expenses: round2(expenses),
      filingStatus: filingStatus,
      stateRate: stateRate,
      netProfit: round2(netProfit),
      netEarnings: round2(netEarnings),
      ssTax: round2(ssTax),
      ssTaxCapped: ssTaxCapped,
      medicareTax: round2(medicareTax),
      addlMedicareTax: round2(addlMedicareTax),
      seTax: round2(seTax),
      seDeduction: round2(seDeduction),
      agi: round2(agi),
      standardDeduction: standardDeduction,
      taxableIncome: round2(taxableIncome),
      federalTax: round2(federalTax),
      marginalFederalRate: round2(fed.marginalRate * 100),
      stateTax: round2(stateTax),
      totalTax: round2(totalTax),
      quarterlyPayment: round2(quarterlyPayment),
      monthlyReserve: round2(monthlyReserve),
      netTakeHome: round2(netTakeHome),
      monthlyTakeHome: round2(monthlyTakeHome),
      effectiveTaxRate: round2(effectiveTaxRate)
    };
  }

  return {
    US: US,
    calcCafe: calcCafe,
    calcKrTax: calcKrTax,
    calcUs1099: calcUs1099,
    federalIncomeTax: federalIncomeTax
  };
});
