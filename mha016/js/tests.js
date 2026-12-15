/* ==========================================================================
   PBRental — automated test suite (runs in tests.html on file://)
   Pure pricing rules + store round-trip. No network, no modules.
   ========================================================================== */

(function (global) {
  'use strict';

  var MINUTE = 60000;
  var HOUR = 3600000;
  var results = [];
  var DEFAULT = Pricing.DEFAULT_SETTINGS;

  function at(year, month, day, hour, minute) {
    return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
  }

  function show(value) {
    if (value === null) { return 'null'; }
    if (value === undefined) { return 'undefined'; }
    if (typeof value === 'number') { return String(Math.round(value * 100) / 100); }
    if (typeof value === 'boolean') { return value ? 'true' : 'false'; }
    if (typeof value === 'object') { return JSON.stringify(value); }
    return String(value);
  }

  function money(value) {
    if (typeof value !== 'number' || !isFinite(value)) { return show(value); }
    return '¥' + value.toFixed(2);
  }

  function equal(expected, actual) {
    if (typeof expected === 'number' && typeof actual === 'number') {
      return expected === actual;
    }
    if (typeof expected === 'object' || typeof actual === 'object') {
      return JSON.stringify(expected) === JSON.stringify(actual);
    }
    return expected === actual;
  }

  function assert(area, id, name, expected, actual, displayExpected, displayActual) {
    results.push({
      area: area,
      id: id,
      name: name,
      expected: displayExpected !== undefined ? displayExpected : show(expected),
      actual: displayActual !== undefined ? displayActual : show(actual),
      pass: equal(expected, actual)
    });
  }

  function assertMoney(area, id, name, expected, actual) {
    assert(area, id, name, expected, actual, money(expected), money(actual));
  }

  function runPricingTests() {
    var area = 'Pricing & rules';

    /* --- grace period boundary ---------------------------------------- */
    assertMoney(area, 'T01', '5 minutes is inside the free grace period',
      0, Pricing.calculateFee(at(2026, 3, 2, 10, 0), at(2026, 3, 2, 10, 5), DEFAULT).total);
    assertMoney(area, 'T02', '6 minutes charges the first started block',
      1.5, Pricing.calculateFee(at(2026, 3, 2, 10, 0), at(2026, 3, 2, 10, 6), DEFAULT).total);

    /* --- block rounding ----------------------------------------------- */
    var starts = [
      ['T03', '30 minutes = 1 block', 30, 1.5],
      ['T04', '31 minutes = 1 block', 31, 1.5],
      ['T05', '35 minutes = 1 block', 35, 1.5],
      ['T06', '36 minutes = 2 blocks', 36, 3.0],
      ['T07', '60 minutes = 2 blocks', 60, 3.0],
      ['T08', '61 minutes = 2 blocks', 61, 3.0]
    ];
    starts.forEach(function (test) {
      var start = at(2026, 3, 2, 10, 0);
      assertMoney(area, test[0], test[1], test[3],
        Pricing.calculateFee(start, start + test[2] * MINUTE, DEFAULT).total);
    });

    var zero = at(2026, 3, 2, 10, 0);
    assertMoney(area, 'T09', '0 minutes costs nothing', 0,
      Pricing.calculateFee(zero, zero, DEFAULT).total);

    /* --- daily cap ----------------------------------------------------- */
    var capStart = at(2026, 3, 2, 0, 0);
    var capEnd = at(2026, 3, 2, 23, 59);
    var capCalc = Pricing.calculateFee(capStart, capEnd, DEFAULT);
    assertMoney(area, 'T10', 'A single calendar day is capped at ¥30.00', 30, capCalc.total);
    assert(area, 'T11', 'The cap is recorded as applied on that day', true, capCalc.days[0].capped);

    /* --- midnight split ------------------------------------------------ */
    var splitStart = at(2026, 3, 2, 22, 0);
    var splitEnd = at(2026, 3, 3, 2, 0);
    var split = Pricing.calculateFee(splitStart, splitEnd, DEFAULT);
    assert(area, 'T12', 'A rental crossing midnight is split into two local days',
      2, split.days.length, '2 days', split.days.length + ' days');
    assert(area, 'T13', 'The two day slices are 120 and 120 minutes',
      [120, 120], [split.days[0].minutes, split.days[1].minutes],
      '[120, 120]', '[' + split.days[0].minutes + ', ' + split.days[1].minutes + ']');
    assertMoney(area, 'T14', '2200–0200 costs ¥6.00 + ¥6.00', 12, split.total);
    var daySum = Math.round(split.days.reduce(function (sum, day) { return sum + day.fee; }, 0) * 100) / 100;
    assertMoney(area, 'T15', 'Total fee equals the sum of the per-day fees', split.total, daySum);

    /* --- 30 hours across two days -------------------------------------- */
    var longStart = at(2026, 3, 2, 0, 0);
    var longEnd = at(2026, 3, 3, 6, 0);
    var longCalc = Pricing.calculateFee(longStart, longEnd, DEFAULT);
    assertMoney(area, 'T16', 'A 30-hour rental caps day 1 and charges day 2 (¥30 + ¥18)', 48, longCalc.total);

    /* --- deposit settlement -------------------------------------------- */
    var onTime = Pricing.calculateSettlement(at(2026, 3, 2, 10, 0), at(2026, 3, 2, 10, 35), DEFAULT, false);
    assertMoney(area, 'T17', 'Deposit is refunded in full on an on-time return', 99, onTime.depositRefund);
    assertMoney(area, 'T18', 'On-time return only charges the ¥1.50 rental fee', 1.5, onTime.amountDue);
    assertMoney(area, 'T19', 'No lost fee on a normal return', 0, onTime.lostFee);

    var lost = Pricing.calculateSettlement(at(2026, 3, 2, 10, 0), at(2026, 3, 5, 18, 0), DEFAULT, true);
    assertMoney(area, 'T20', 'A lost power bank forfeits the ¥99.00 deposit', 99, lost.lostFee);
    assertMoney(area, 'T21', 'Lost case refunds nothing', 0, lost.depositRefund);
    assertMoney(area, 'T22', 'Lost case charges nothing beyond the forfeited deposit', 0, lost.amountDue);

    /* --- overdue boundaries -------------------------------------------- */
    var base = at(2026, 3, 2, 10, 0);
    assert(area, 'T23', 'Exactly 48 hours is still active', 'active',
      Pricing.rentalState(base, base + 48 * HOUR, DEFAULT));
    assert(area, 'T24', '48 hours + 1 minute is overdue', 'overdue',
      Pricing.rentalState(base, base + 48 * HOUR + MINUTE, DEFAULT));
    assert(area, 'T25', 'Exactly 72 hours is overdue, not lost', 'overdue',
      Pricing.rentalState(base, base + 72 * HOUR, DEFAULT));
    assert(area, 'T26', '72 hours + 1 minute is lost', 'lost',
      Pricing.rentalState(base, base + 72 * HOUR + MINUTE, DEFAULT));
    assert(area, 'T27', 'Blocks for a 61-minute rental are two blocks', 2,
      Pricing.calculateSettlement(base, base + 61 * MINUTE, DEFAULT, false).blocks);
  }

  function runRuleTests() {
    var area = 'Availability & wallet';

    assert(area, 'T28', 'An available bank at exactly 20% can be rented', true,
      Pricing.bankAvailability({ status: 'available', battery: 20 }).ok);
    var low = Pricing.bankAvailability({ status: 'available', battery: 19 });
    assert(area, 'T29', 'An available bank at 19% is rejected', false, low.ok);
    assert(area, 'T30', 'The low-battery reason names the threshold', true,
      low.reason.indexOf('Battery below 20%') === 0);
    assert(area, 'T31', 'A maintenance bank is not rentable', false,
      Pricing.bankAvailability({ status: 'maintenance', battery: 100 }).ok);
    assert(area, 'T32', 'A rented bank is not rentable', false,
      Pricing.bankAvailability({ status: 'rented', battery: 100 }).ok);

    var fullStation = { status: 'open', slots: [{ id: 'S1', bankId: 'PB-1' }, { id: 'S2', bankId: 'PB-2' }] };
    var fullCheck = Pricing.canReturnToStation(fullStation);
    assert(area, 'T33', 'A full station rejects returns', false, fullCheck.ok);
    assert(area, 'T34', 'The full-station message explains why', true,
      fullCheck.reason.toLowerCase().indexOf('full') >= 0);

    var openStation = { status: 'open', slots: [{ id: 'S1', bankId: 'PB-1' }, { id: 'S2', bankId: null }] };
    assert(area, 'T35', 'A station with a free slot accepts returns', true,
      Pricing.canReturnToStation(openStation).ok);
    assert(area, 'T36', 'The free slot count is reported', 1, Pricing.freeSlots(openStation));

    var closed = Pricing.canReturnToStation({ status: 'closed', slots: [{ id: 'S1', bankId: null }] });
    assert(area, 'T37', 'A closed station rejects returns', false, closed.ok);

    var active = Pricing.canStartRental({ id: 'R-1001' });
    assert(area, 'T38', 'A second rental is blocked while one is open', false, active.ok);
    assert(area, 'T39', 'A renter with no open rental can start one', true, Pricing.canStartRental(null).ok);

    assert(area, 'T40', 'A sufficient wallet approves the payment', true,
      Pricing.canPayWithWallet(200, 1.5).ok);
    assert(area, 'T41', 'The wallet boundary approves an exact balance', true,
      Pricing.canPayWithWallet(99, 99).ok);
    var poor = Pricing.canPayWithWallet(1, 1.5);
    assert(area, 'T42', 'An insufficient wallet declines the payment', false, poor.ok);
    assertMoney(area, 'T43', 'The shortfall is reported to the UI', 0.5, poor.shortfall);

    var hold = Pricing.canHoldDeposit(98, 99);
    assert(area, 'T44', 'A deposit hold is refused below the deposit amount', false, hold.ok);
    assertMoney(area, 'T45', 'Available balance subtracts held deposits', 101,
      Pricing.availableBalance(200, 99));
  }

  function runStoreTests() {
    var area = 'Store & seed';
    var backup = null;
    try {
      backup = global.localStorage.getItem(Store.KEY);
    } catch (error) {
      backup = null;
    }

    try {
      Store.reset();
      var data = Store.get();

      assert(area, 'T46', 'Seed creates exactly 6 stations', 6, data.stations.length);
      assert(area, 'T47', 'First seeded station is Green Lake Park North Gate',
        'Green Lake Park North Gate', data.stations[0].name);
      assert(area, 'T48', 'Seed settings use 5 grace / ¥1.50 / ¥30 cap / ¥99 deposit',
        [5, 1.5, 30, 99],
        [data.settings.graceMinutes, data.settings.blockPrice, data.settings.dailyCap, data.settings.deposit],
        '5 min / ¥1.50 / ¥30 / ¥99',
        data.settings.graceMinutes + ' min / ¥' + data.settings.blockPrice.toFixed(2) + ' / ¥' +
        data.settings.dailyCap.toFixed(2) + ' / ¥' + data.settings.deposit.toFixed(2));

      var completed = data.rentals.filter(function (rental) { return rental.status === 'completed'; });
      assert(area, 'T49', 'Seed contains 12–16 historical completed rentals', true,
        completed.length >= 12 && completed.length <= 16,
        '12–16 rentals', completed.length + ' rentals');

      var activeRentals = data.rentals.filter(function (rental) { return rental.status === 'active'; });
      var overdueRentals = data.rentals.filter(function (rental) { return rental.status === 'overdue'; });
      assert(area, 'T50', 'Seed contains 2 active and 1 overdue rental', true,
        activeRentals.length === 2 && overdueRentals.length === 1,
        '2 active + 1 overdue', activeRentals.length + ' active + ' + overdueRentals.length + ' overdue');

      var lostRental = data.rentals.filter(function (rental) { return rental.status === 'lost'; })[0];
      var lostBank = lostRental ? data.powerBanks.filter(function (bank) { return bank.status === 'lost'; })[0] : null;
      assert(area, 'T51', 'Seed includes a lost case with a forfeited deposit', true,
        Boolean(lostRental && lostBank && lostRental.lostFee === 99));
      assert(area, 'T52', 'Lost rental is linked to the lost power bank', true,
        Boolean(lostRental && lostBank && lostRental.bankId === lostBank.id));

      var demoUser = data.users.filter(function (user) { return user.phone === '13800138016'; })[0];
      assert(area, 'T53', 'Demo renter exists with the documented credentials', true,
        Boolean(demoUser && demoUser.password === '123456' && demoUser.name === 'MHNIA HATIM'));
      assertMoney(area, 'T54', 'Demo renter wallet starts at ¥200.00', 200, demoUser ? demoUser.wallet : -1);

      var serialFormat = /^PB-2401-\d{4}$/;
      var serialsValid = data.powerBanks.every(function (bank) { return serialFormat.test(bank.serial); });
      assert(area, 'T55', 'Every power bank serial matches PB-2401-NNNN', true, serialsValid);

      var rentalIds = data.rentals.map(function (rental) { return rental.id; });
      var uniqueRentals = rentalIds.filter(function (id, index) { return rentalIds.indexOf(id) === index; });
      assert(area, 'T56', 'Seeded rental ids are unique and deterministic', rentalIds.length, uniqueRentals.length);

      var slotIds = [];
      var slotBankLinksValid = true;
      data.stations.forEach(function (station) {
        station.slots.forEach(function (slot) {
          slotIds.push(slot.id);
          if (slot.bankId) {
            var bank = data.powerBanks.filter(function (item) { return item.id === slot.bankId; })[0];
            if (!bank || bank.stationId !== station.id || bank.slotId !== slot.id || bank.status !== 'available') {
              slotBankLinksValid = false;
            }
          }
        });
      });
      assert(area, 'T57', 'Slot ids are unique across the network', slotIds.length,
        slotIds.filter(function (id, index) { return slotIds.indexOf(id) === index; }).length);
      assert(area, 'T58', 'Every occupied slot points at its available power bank', true, slotBankLinksValid);

      var emptySlots = data.stations.reduce(function (sum, station) {
        return sum + station.slots.filter(function (slot) { return !slot.bankId; }).length;
      }, 0);
      assert(area, 'T59', 'Seed leaves free slots so returns are possible', true, emptySlots > 0,
        '> 0 free slots', emptySlots + ' free slots');

      /* --- persistence round-trip -------------------------------------- */
      data.settings.graceMinutes = 7;
      data.stations[0].name = 'Round-trip test station';
      Store.save(data);
      var reloaded = Store.reload();
      assert(area, 'T60', 'A saved change survives a store reload', 7,
        reloaded.settings.graceMinutes);
      assert(area, 'T61', 'A saved station name survives a store reload',
        'Round-trip test station', reloaded.stations[0].name);

      Store.reset();
      var restored = Store.get();
      assert(area, 'T62', 'Reset restores the original grace period', 5,
        restored.settings.graceMinutes);
      assert(area, 'T63', 'Reset restores the original station name',
        'Green Lake Park North Gate', restored.stations[0].name);
      assert(area, 'T64', 'Reset restores the original rental count',
        data.rentals.length, restored.rentals.length);
    } catch (error) {
      assert(area, 'T65', 'Store tests ran without an exception', 'no exception',
        error && error.message ? error.message : String(error));
    } finally {
      try {
        if (backup === null) {
          global.localStorage.removeItem(Store.KEY);
        } else {
          global.localStorage.setItem(Store.KEY, backup);
        }
      } catch (error) {
        /* ignore storage cleanup issues */
      }
      Store.reload();
    }
  }

  function render() {
    var passed = results.filter(function (result) { return result.pass; }).length;
    var failed = results.length - passed;
    var total = results.length;

    var tbody = document.getElementById('test-rows');
    if (tbody) {
      tbody.innerHTML = results.map(function (result) {
        return '<tr class="' + (result.pass ? 'row-pass' : 'row-fail') + '">' +
          '<td class="test-area">' + result.area + '</td>' +
          '<td class="test-id">' + result.id + '</td>' +
          '<td class="test-name">' + result.name + '</td>' +
          '<td>' + result.expected + '</td>' +
          '<td>' + result.actual + '</td>' +
          '<td class="result ' + (result.pass ? 'pass' : 'fail') + '">' +
          (result.pass ? 'PASS' : 'FAIL') + '</td>' +
          '</tr>';
      }).join('');
    }

    var score = document.getElementById('summary-score');
    if (score) {
      score.innerHTML = '<strong>' + passed + ' / ' + total + '</strong><span>assertions passed</span>';
    }
    var bar = document.getElementById('summary-bar');
    if (bar) {
      bar.style.width = (total ? Math.round((passed / total) * 100) : 0) + '%';
    }
    var badge = document.getElementById('summary-badge');
    if (badge) {
      badge.className = 'tests-badge ' + (failed === 0 ? 'pass' : 'fail');
      badge.textContent = failed === 0 ? 'ALL PASS' : failed + ' FAILED';
    }
    var detail = document.getElementById('summary-detail');
    if (detail) {
      detail.textContent = passed + ' passed / ' + failed + ' failed';
    }
    var meta = document.getElementById('suite-meta');
    if (meta) {
      var areas = results.map(function (result) { return result.area; })
        .filter(function (area, index, list) { return list.indexOf(area) === index; }).length;
      meta.innerHTML =
        '<span>Run at <code>' + new Date().toLocaleString() + '</code></span>' +
        '<span>Suite: <code>js/tests.js</code></span>' +
        '<span>Storage: <code>localStorage["' + Store.KEY + '"]</code></span>' +
        '<span>' + total + ' assertions in ' + areas + ' areas</span>';
    }
    document.title = (failed === 0 ? 'All ' + total + ' tests passed' : failed + ' tests failed') + ' · PBRental tests';

    var rerun = document.getElementById('rerun');
    if (rerun) {
      rerun.addEventListener('click', function () { global.location.reload(); });
    }
  }

  function run() {
    try {
      runPricingTests();
      runRuleTests();
      runStoreTests();
    } catch (error) {
      results.push({
        area: 'Suite',
        id: 'T99',
        name: 'The test suite ran to completion without an unexpected error',
        expected: 'no unexpected error',
        actual: error && error.message ? error.message : String(error),
        pass: false
      });
    }
    render();
    global.PBRentalTests = { results: results };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})(typeof window !== 'undefined' ? window : globalThis);
