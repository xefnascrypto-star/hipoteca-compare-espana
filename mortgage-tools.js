'use strict';

function mortgagePayment(principal, annualRate, months) {
  const rate = annualRate / 1200;
  return rate === 0 ? principal / months : principal * rate / -Math.expm1(-months * Math.log1p(rate));
}

function amortize(principal, months, periods) {
  let balance = principal;
  let remaining = months;
  return periods.map(({ length, rate }) => {
    const payment = mortgagePayment(balance, rate, remaining);
    let interest = 0;
    for (let month = 0; month < length; month++) {
      const currentInterest = balance * rate / 1200;
      interest += currentInterest;
      balance = Math.max(0, balance + currentInterest - payment);
    }
    remaining -= length;
    return { length, rate, payment, interest, balance: remaining ? balance : 0 };
  });
}

function buyingCapacity({ income, debts, savings, reserve, ratio, financing, expenses, rate, years }) {
  const budget = Math.max(0, income * ratio / 100 - debts);
  const ceiling = budget / mortgagePayment(1, rate, years * 12);
  const cash = Math.max(0, savings - reserve);
  const costs = expenses / 100;
  const cashShare = 1 - financing / 100 + costs;
  // Cash must cover both the lender's minimum equity and any gap above the income-based loan.
  const price = Math.min(cashShare > 0 ? cash / cashShare : Infinity, (cash + ceiling) / (1 + costs));
  const loan = Math.max(0, price * (1 + costs) - cash);
  return { budget, ceiling, cash, price, loan, payment: mortgagePayment(loan, rate, years * 12) };
}

const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 });
const money = value => euro.format(value);

function table(caption, headings, rows) {
  return `<div class="hc-scroll" tabindex="0" role="region" aria-label="${caption}">
    <table><caption>${caption}</caption><thead><tr>${headings.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([label, ...cells]) => `<tr><th scope="row">${label}</th>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function capacityResult(values) {
  const { budget, ceiling, cash, price, loan, payment } = buyingCapacity(values);
  return table('Capacidad de compra orientativa', ['Concepto', 'Importe'], [
    ['Margen mensual para hipoteca', money(budget)],
    ['Capital máximo por cuota', money(ceiling)],
    ['Ahorro disponible tras la reserva', money(cash)],
    ['Precio máximo al combinar ahorro, cuota y financiación', money(price)],
    ['Préstamo necesario a ese precio', money(loan)],
    ['Cuota estimada a ese precio', money(payment)]
  ]);
}

function sensitivityResult({ principal, years, base, spread, jump }) {
  const months = Math.round(years * 12);
  const baseline = mortgagePayment(principal, Math.max(0, base + spread), months);
  const nextReview = table('Cuota en la próxima revisión', ['Escenario', 'Euríbor', 'TIN', 'Cuota', 'Cambio mensual'],
    [-2, -1, 0, 1, 2].map(multiplier => {
      const index = base + multiplier * jump;
      const rate = Math.max(0, index + spread);
      const payment = mortgagePayment(principal, rate, months);
      return [multiplier ? `${decimal.format(multiplier * jump)} puntos` : 'Base',
        `${decimal.format(index)} %`, `${decimal.format(rate)} %`, money(payment), money(payment - baseline)];
    }));
  const horizon = Math.min(months, 36);
  const rows = [
    ['Descenso anual', -jump], ['Sin cambios', 0], ['Subida anual', jump]
  ].flatMap(([name, change]) => {
    const indexes = Array.from({ length: Math.ceil(horizon / 12) }, (_, year) => base + year * change);
    const periods = indexes.map((index, year) => ({
      length: Math.min(12, horizon - year * 12), rate: Math.max(0, index + spread)
    }));
    return amortize(principal, months, periods).map((period, year) => [
      name + ' · año ' + (year + 1), period.length, decimal.format(indexes[year]) + ' %',
      money(period.payment), money(period.interest), money(period.balance)
    ]);
  });
  return nextReview + table('Trayectorias con revisión cada 12 meses',
    ['Escenario', 'Meses', 'Euríbor', 'Cuota mensual', 'Intereses del tramo', 'Saldo final'], rows);
}

function comparisonResult(values) {
  const { principal, years, fixed, intro, introYears, variableSpread, mixedSpread, index, shift } = values;
  if (introYears >= years) throw new RangeError('El tramo fijo de la mixta debe ser más corto que el plazo total.');
  const months = years * 12;
  const introductoryMonths = introYears * 12;
  const plans = [
    ['Fija', [{ length: months, rate: fixed }], values.fixedUpfront, values.fixedAnnual],
    ['Variable', [{ length: 12, rate: Math.max(0, index + variableSpread) },
      { length: months - 12, rate: Math.max(0, index + shift + variableSpread) }], values.variableUpfront, values.variableAnnual],
    ['Mixta', [{ length: introductoryMonths, rate: intro },
      { length: months - introductoryMonths, rate: Math.max(0, index + shift + mixedSpread) }], values.mixedUpfront, values.mixedAnnual]
  ];
  const details = [];
  const totals = plans.map(([name, periods, upfront, annual]) => {
    const schedule = amortize(principal, months, periods);
    let balance = principal;
    let interest = 0;
    let start = 1;
    for (const period of schedule) {
      const end = start + period.length - 1;
      details.push([`${name}, meses ${start}–${end}`, `${decimal.format(period.rate)} %`,
        money(period.payment), money(balance - period.balance), money(period.interest), money(period.balance)]);
      balance = period.balance;
      interest += period.interest;
      start = end + 1;
    }
    const costs = upfront + annual * years;
    return [name, money(interest), money(costs), money(interest + costs), money(principal + interest + costs)];
  });
  return table('Coste durante todo el plazo', ['Modalidad', 'Intereses', 'Otros costes', 'Coste del préstamo', 'Total con capital'], totals)
    + table('Amortización por tramos', ['Tramo', 'TIN', 'Cuota', 'Capital amortizado', 'Intereses', 'Saldo final'], details);
}

if (typeof module !== 'undefined') module.exports = { mortgagePayment, amortize, buyingCapacity };

if (typeof document !== 'undefined') {
  const calculators = { capacity: capacityResult, sensitivity: sensitivityResult, comparison: comparisonResult };
  document.querySelectorAll('[data-calculator]').forEach(form => {
    const result = document.getElementById(form.getAttribute('aria-controls'));
    const summary = result.querySelector('[role="status"]');
    const details = result.querySelector('.hc-details');
    const heading = result.querySelector('.hc-result-title');
    form.addEventListener('input', () => {
      if (!heading.hidden) summary.textContent = 'Has cambiado los datos. Pulsa Calcular para actualizar estos resultados.';
    });
    const calculate = calculators[form.dataset.calculator] || taxResult;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [
        key, form.elements[key].type === 'number' ? (value === '' ? null : Number(value)) : value
      ]));
      try {
        details.innerHTML = calculate(values);
        summary.textContent = '';
        heading.hidden = false;
        heading.focus();
      } catch (error) {
        heading.hidden = true;
        details.replaceChildren();
        if (!(error instanceof RangeError)) throw error;
        summary.textContent = error.message;
      }
    });
  });
}

const regionalTax = {
  andalucia: [7, 1.2], aragon: [[[400000, 8], [450000, 8.5], [500000, 9], [750000, 9.5], [Infinity, 10]], 1.5],
  asturias: [base => base <= 300000 ? 8 : base <= 500000 ? 9 : 10, 1.2],
  baleares: [[[400000, 8], [600000, 9], [1000000, 10], [2000000, 12], [Infinity, 13]], null],
  canarias: [6.5, 0.75], cantabria: [9, 1.5], castillalamancha: [9, 1.5],
  castillaleon: [[[250000, 8], [Infinity, 10]], 1.5],
  cataluna: [[[600000, 10], [900000, 11], [1500000, 12], [Infinity, 13]], 1.5],
  extremadura: [[[360000, 8], [600000, 10], [Infinity, 11]], 1.5],
  galicia: [8, 1.5], madrid: [6, 0.75], murcia: [7.75, 1.5], rioja: [7, 1],
  valencia: [base => base <= 1000000 ? 9 : 11, 1.4]
};

function transferTax(base, tariff, region) {
  if (!Array.isArray(tariff)) return base * (typeof tariff === 'function' ? tariff(base) : tariff) / 100;
  let previous = 0;
  let total = 0;
  for (const [limit, percent] of tariff) {
    total += Math.max(0, Math.min(base, limit) - previous) * percent / 100;
    previous = limit;
  }
  if (region === 'baleares') {
    // ATIB rounds the average rate to two decimals, ties down.
    const average = Math.ceil(total / base * 10000 - 0.5 - 1e-9) / 10000;
    return base * average;
  }
  return total;
}

function taxResult({ price, reference, region, property, special, manual, fees, valuationFee, loan }) {
  if (loan > price) throw new RangeError('El préstamo para pagar la vivienda debe ser igual o inferior a su precio.');
  const local = regionalTax[region];
  const base = Math.max(price, reference ?? price);
  const isNew = property === 'new';
  const canary = region === 'canarias';
  const young = special === 'young';
  const protectedHome = special === 'protected';
  if (young && region !== 'cataluna') throw new RangeError('Este supuesto se calcula únicamente en Cataluña.');
  if (protectedHome && (!isNew || canary)) throw new RangeError('El IVA del 4 % solo se contempla para primera entrega en territorio IVA.');
  if (protectedHome && manual == null) throw new RangeError('Introduce el tipo de AJD confirmado para la vivienda protegida. Si corresponde una exención o bonificación total, escribe 0.');
  const tariff = young ? (isNew ? 0 : 5) : manual ?? local?.[Number(isNew)];
  if (tariff == null) throw new RangeError('Introduce el tipo efectivo confirmado en la fuente fiscal de este territorio.');
  const localTax = isNew ? base * tariff / 100 : transferTax(base, tariff, region);
  const indirect = isNew ? price * (canary ? 0.07 : protectedHome ? 0.04 : 0.10) : 0;
  const entry = price - loan;
  const closingCosts = localTax + indirect + fees + valuationFee;
  return table('Desglose de la compraventa', ['Concepto', 'Importe estimado'], [
    [isNew ? 'Base estimada del AJD' : 'Base estimada del ITP', money(base)],
    [isNew ? (canary ? 'IGIC general sobre el precio' : 'IVA sobre el precio') : 'ITP (modalidad TPO)', money(isNew ? indirect : localTax)],
    ...(isNew ? [['AJD de la escritura de compraventa', money(localTax)]] : []),
    ['Tasación presupuestada', money(valuationFee)],
    ['Otros gastos introducidos', money(fees)],
    ['Impuestos y gastos', money(closingCosts)],
    ['Entrada sobre el precio', money(entry)],
    ['Efectivo total para la compra', money(entry + closingCosts)],
    ['Precio más impuestos y gastos', money(price + closingCosts)]
  ]);
}

if (typeof module !== 'undefined') Object.assign(module.exports, { transferTax, regionalTax, taxResult, sensitivityResult, comparisonResult });
