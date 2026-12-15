/* ==========================================================================
   PBRental — pricing & business-rule engine (pure functions, no DOM)
   --------------------------------------------------------------------------
   Every business rule of the prototype lives here so that both the UI and
   tests.html can call exactly the same code.  Nothing in this file reads
   localStorage, the clock or the DOM: functions take values in and return
   values out, which keeps the rules unit-testable.

   Rules implemented
   -----------------
   1. The first 5 minutes of a rental are free (grace period).
   2. After the grace period the renter pays ¥1.50 per STARTED 30-minute
      block: blocks = ceil((minutes - 5) / 30).
   3. Each calendar day is capped at ¥30.00.  A rental that crosses midnight
      is split at local midnight and the total is the sum of the capped
      day amounts.  The grace period is consumed by the first day only.
   4. The deposit is ¥99.00, authorised at checkout and refunded on return.
   5. A power bank rented for more than 48 h is overdue; more than 72 h it is
      lost.  A lost bank forfeits the deposit as a "lost power bank fee".
   6. A bank can be rented only when status === 'available' and battery >= 20.
   7. One active rental per renter at a time.
   8. A station can accept a return only when it has at least one empty slot.
   9. Wallet payments are approved only when the balance covers the amount.
   ========================================================================== */

(function (global) {
  'use strict';

  var MINUTE_MS = 60000;
  var HOUR_MS = 3600000;
  var MIN_BATTERY = 20;
  var TOP_UP_AMOUNT = 100;

  var DEFAULT_SETTINGS = {
    graceMinutes: 5,
    blockMinutes: 30,
    blockPrice: 1.5,
    dailyCap: 30,
    deposit: 99,
    currency: '¥',
    overdueHours: 48,
    lostHours: 72
  };

  function number(value, fallback, min) {
    var parsed = Number(value);
    if (!isFinite(parsed)) { return fallback; }
    if (typeof min === 'number' && parsed < min) { return min; }
    return parsed;
  }

  /** Settings coming from storage are normalised before every calculation. */
  function normalizeSettings(settings) {
    var source = settings || {};
    return {
      graceMinutes: number(source.graceMinutes, DEFAULT_SETTINGS.graceMinutes, 0),
      blockMinutes: number(source.blockMinutes, DEFAULT_SETTINGS.blockMinutes, 1),
      blockPrice: number(source.blockPrice, DEFAULT_SETTINGS.blockPrice, 0),
      dailyCap: number(source.dailyCap, DEFAULT_SETTINGS.dailyCap, 0),
      deposit: number(source.deposit, DEFAULT_SETTINGS.deposit, 0),
      currency: source.currency || DEFAULT_SETTINGS.currency,
      overdueHours: number(source.overdueHours, DEFAULT_SETTINGS.overdueHours, 1),
      lostHours: number(source.lostHours, DEFAULT_SETTINGS.lostHours, 1)
    };
  }

  /** Money is stored with two decimals; rounding helper avoids float dust. */
  function round2(value) {
    var parsed = Number(value);
    if (!isFinite(parsed)) { return 0; }
    return Math.round((parsed + Number.EPSILON) * 100) / 100;
  }

  /**
   * Started 30-minute blocks for a continuous rental.
   * The grace period is deducted first: 5 min -> 0, 6 -> 1, 35 -> 1, 36 -> 2.
   */
  function blocksForMinutes(minutes, settings) {
    var s = normalizeSettings(settings);
    var total = Number(minutes);
    if (!isFinite(total) || total <= s.graceMinutes) { return 0; }
    return Math.ceil((total - s.graceMinutes) / s.blockMinutes);
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  /** Local calendar date key, e.g. "2026-03-01". */
  function localDateKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /** Local midnight following the given instant. */
  function nextLocalMidnight(ms) {
    var d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
  }

  /**
   * Splits [startMs, endMs) at local midnight.
   * Returns [{ date, minutes }] in chronological order.
   */
  function splitByDay(startMs, endMs) {
    var start = Number(startMs);
    var end = Number(endMs);
    if (!isFinite(start)) { start = 0; }
    if (!isFinite(end) || end < start) { end = start; }
    if (end === start) {
      return [{ date: localDateKey(start), minutes: 0 }];
    }
    var days = [];
    var cursor = start;
    while (cursor < end) {
      var boundary = Math.min(nextLocalMidnight(cursor), end);
      days.push({
        date: localDateKey(cursor),
        minutes: (boundary - cursor) / MINUTE_MS
      });
      cursor = boundary;
    }
    return days;
  }

  /**
   * Full fee for a rental from startMs to endMs.
   *
   * For every calendar day we charge ceil(billableMinutes / blockMinutes)
   * blocks and then cap that day at settings.dailyCap.  The grace period is
   * applied to the first day only; days after midnight are billed from the
   * first minute.  The rental total is the sum of the per-day amounts, which
   * is exactly the rule required by the specification.
   *
   * Returns:
   *   { total, blocks, totalMinutes, days:[{date, minutes, blocks, rawFee, fee, capped}] }
   */
  function calculateFee(startMs, endMs, settings) {
    var s = normalizeSettings(settings);
    var slices = splitByDay(startMs, endMs);
    var total = 0;
    var totalBlocks = 0;
    var totalMinutes = 0;

    var days = slices.map(function (slice, index) {
      var grace = index === 0 ? s.graceMinutes : 0;
      var billable = Math.max(0, slice.minutes - grace);
      var blocks = billable > 0 ? Math.ceil(billable / s.blockMinutes) : 0;
      var rawFee = round2(blocks * s.blockPrice);
      var cappedFee = round2(Math.min(rawFee, s.dailyCap));
      total = round2(total + cappedFee);
      totalBlocks += blocks;
      totalMinutes += slice.minutes;
      return {
        date: slice.date,
        minutes: Math.round(slice.minutes * 100) / 100,
        blocks: blocks,
        rawFee: rawFee,
        fee: cappedFee,
        capped: rawFee > s.dailyCap
      };
    });

    return {
      total: round2(total),
      blocks: totalBlocks,
      totalMinutes: Math.round(totalMinutes * 100) / 100,
      days: days
    };
  }

  /**
   * Rental life-cycle state at a given instant.
   * "longer than 48 h" is overdue, "longer than 72 h" is lost, so exactly
   * 48 h is still active and exactly 72 h is still overdue.
   */
  function rentalState(startMs, endMs, settings) {
    var s = normalizeSettings(settings);
    var elapsedHours = (Number(endMs) - Number(startMs)) / HOUR_MS;
    if (!isFinite(elapsedHours) || elapsedHours < 0) { return 'active'; }
    if (elapsedHours > s.lostHours) { return 'lost'; }
    if (elapsedHours > s.overdueHours) { return 'overdue'; }
    return 'active';
  }

  /**
   * Money owed when a rental is closed.
   *
   * Normal return: rental fee is due and the deposit is released in full.
   * Lost bank:   the deposit is forfeited as the lost-power-bank fee; the
   *              rental fee is waived and nothing else is debited.
   */
  function calculateSettlement(startMs, endMs, settings, isLost) {
    var s = normalizeSettings(settings);
    var deposit = round2(s.deposit);
    var durationMinutes = Math.max(0, (Number(endMs) - Number(startMs)) / MINUTE_MS);

    if (isLost) {
      return {
        status: 'lost',
        durationMinutes: Math.round(durationMinutes * 100) / 100,
        fee: 0,
        blocks: 0,
        days: [],
        deposit: deposit,
        depositRefund: 0,
        lostFee: deposit,
        amountDue: 0,
        totalCharged: deposit
      };
    }

    var calc = calculateFee(startMs, endMs, s);
    return {
      status: 'returned',
      durationMinutes: Math.round(durationMinutes * 100) / 100,
      fee: calc.total,
      blocks: calc.blocks,
      days: calc.days,
      deposit: deposit,
      depositRefund: deposit,
      lostFee: 0,
      amountDue: calc.total,
      totalCharged: calc.total
    };
  }

  /** A power bank is dispensable only when available and charged enough. */
  function bankAvailability(bank) {
    if (!bank) {
      return { ok: false, reason: 'Power bank not found' };
    }
    if (bank.status !== 'available') {
      var labels = {
        rented: 'Currently rented by another renter',
        maintenance: 'Under maintenance',
        lost: 'Reported lost'
      };
      return { ok: false, reason: labels[bank.status] || 'Not available for rent' };
    }
    if (Number(bank.battery) < MIN_BATTERY) {
      return { ok: false, reason: 'Battery below ' + MIN_BATTERY + '% (' + bank.battery + '%)' };
    }
    return { ok: true, reason: 'Ready to dispense' };
  }

  function freeSlots(station) {
    if (!station || !station.slots) { return 0; }
    return station.slots.filter(function (slot) { return !slot.bankId; }).length;
  }

  /** Returns fill empty slots; a full or closed station cannot accept one. */
  function canReturnToStation(station) {
    if (!station) {
      return { ok: false, reason: 'Station not found', freeSlots: 0 };
    }
    if (station.status !== 'open') {
      return { ok: false, reason: 'Station is closed', freeSlots: freeSlots(station) };
    }
    var free = freeSlots(station);
    if (free < 1) {
      return { ok: false, reason: 'Station is full — no free slot', freeSlots: 0 };
    }
    return { ok: true, reason: free + ' free slot' + (free === 1 ? '' : 's'), freeSlots: free };
  }

  /** One active rental per renter at a time. */
  function canStartRental(activeRental) {
    if (activeRental) {
      return {
        ok: false,
        reason: 'You already have an active rental (' + activeRental.id +
          '). Return the power bank before starting a new one.'
      };
    }
    return { ok: true, reason: 'No active rental' };
  }

  /** Wallet approval: the whole amount must be covered by the balance. */
  function canPayWithWallet(balance, amount) {
    var available = Number(balance) || 0;
    var due = round2(amount || 0);
    if (due <= 0) {
      return { ok: true, reason: 'Nothing to pay', shortfall: 0 };
    }
    if (available >= due) {
      return { ok: true, reason: 'Wallet balance is sufficient', shortfall: 0 };
    }
    return {
      ok: false,
      reason: 'Insufficient wallet balance — you need ¥' + (due - available).toFixed(2) + ' more',
      shortfall: round2(due - available)
    };
  }

  /** A deposit hold needs enough unencumbered wallet balance. */
  function canHoldDeposit(balance, deposit) {
    var available = Number(balance) || 0;
    var hold = round2(deposit || 0);
    if (available >= hold) {
      return { ok: true, reason: 'Deposit can be authorised', shortfall: 0 };
    }
    return {
      ok: false,
      reason: 'Not enough available balance to authorise the ¥' + hold.toFixed(2) + ' deposit',
      shortfall: round2(hold - available)
    };
  }

  function availableBalance(balance, held) {
    return round2((Number(balance) || 0) - (Number(held) || 0));
  }

  var api = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    MIN_BATTERY: MIN_BATTERY,
    TOP_UP_AMOUNT: TOP_UP_AMOUNT,
    MINUTE_MS: MINUTE_MS,
    HOUR_MS: HOUR_MS,
    normalizeSettings: normalizeSettings,
    round2: round2,
    blocksForMinutes: blocksForMinutes,
    splitByDay: splitByDay,
    localDateKey: localDateKey,
    calculateFee: calculateFee,
    rentalState: rentalState,
    calculateSettlement: calculateSettlement,
    bankAvailability: bankAvailability,
    freeSlots: freeSlots,
    canReturnToStation: canReturnToStation,
    canStartRental: canStartRental,
    canPayWithWallet: canPayWithWallet,
    canHoldDeposit: canHoldDeposit,
    availableBalance: availableBalance
  };

  global.Pricing = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
