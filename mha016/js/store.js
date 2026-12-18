/* ==========================================================================
   PBRental — persistence layer and deterministic seed data
   --------------------------------------------------------------------------
   Everything is stored under localStorage['pbrental.v1'] as one JSON document.
   Store.reset() rebuilds exactly the same seed (same ids, same structure;
   timestamps are naturally anchored to the moment of the reset so that the
   dashboard, live timers and "today's revenue" look alive).

   New records use incrementing ids derived from the current data, seeded
   records never use Math.random().
   ========================================================================== */

(function (global) {
  'use strict';

  var KEY = 'pbrental.v1';
  var VERSION = 1;
  var SESSION_KEY = 'pbrental.session';
  var DAY = 86400000;
  var HOUR = 3600000;
  var MINUTE = 60000;

  var cached = null;
  var sessionMemory = null;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function pad(value, width) {
    var text = String(value);
    while (text.length < width) { text = '0' + text; }
    return text;
  }

  function round2(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function readRaw() {
    try {
      return global.localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  }

  function writeRaw(text) {
    try {
      global.localStorage.setItem(KEY, text);
    } catch (error) {
      /* storage can be blocked on some file:// configurations — keep the in-memory copy */
    }
  }

  function readSessionRaw() {
    try {
      return global.localStorage.getItem(SESSION_KEY);
    } catch (error) {
      return sessionMemory;
    }
  }

  function writeSessionRaw(value) {
    sessionMemory = value;
    try {
      if (value === null) {
        global.localStorage.removeItem(SESSION_KEY);
      } else {
        global.localStorage.setItem(SESSION_KEY, value);
      }
    } catch (error) {
      /* file:// storage may be unavailable — the in-memory session still works */
    }
  }

  /* ------------------------------------------------------------------ seed */

  var STATION_DEFS = [
    {
      id: 'ST-01',
      name: 'Green Lake Park North Gate',
      address: '66 Luofeng Street, Wuhua District',
      distanceKm: 0.4,
      x: 26,
      y: 34,
      status: 'open',
      slots: 8,
      stocked: 6
    },
    {
      id: 'ST-02',
      name: 'Kunming University Town Library',
      address: '1 Wenming Road, Chenggong District',
      distanceKm: 8.6,
      x: 76,
      y: 80,
      status: 'open',
      slots: 10,
      stocked: 7
    },
    {
      id: 'ST-03',
      name: 'Wanda Plaza 3F Food Court',
      address: '289 Qianxing Road, Xishan District',
      distanceKm: 2.1,
      x: 44,
      y: 29,
      status: 'open',
      slots: 8,
      stocked: 6
    },
    {
      id: 'ST-04',
      name: 'South Railway Station B1',
      address: 'Zhanqian Road, Guandu District',
      distanceKm: 11.4,
      x: 84,
      y: 60,
      status: 'open',
      slots: 10,
      stocked: 6
    },
    {
      id: 'ST-05',
      name: 'Yunnan University Donglu Campus Canteen',
      address: '122 Cuihu North Road, Wuhua District',
      distanceKm: 1.3,
      x: 32,
      y: 16,
      status: 'open',
      slots: 6,
      stocked: 4
    },
    {
      id: 'ST-06',
      name: 'Tongde Plaza Metro Exit C',
      address: '790 Beijing Road, Panlong District',
      distanceKm: 3.2,
      x: 58,
      y: 46,
      status: 'open',
      slots: 6,
      stocked: 6
    }
  ];

  var USER_DEFS = [
    { id: 'U-1001', name: 'MHNIA HATIM', phone: '13800138016', password: '123456', wallet: 200 },
    { id: 'U-1002', name: 'LIU WEI', phone: '13900139002', password: '123456', wallet: 214.5 },
    { id: 'U-1003', name: 'ZHANG MIN', phone: '13700137003', password: '123456', wallet: 158 },
    { id: 'U-1004', name: 'AHMED SALEM', phone: '13600136004', password: '123456', wallet: 176.4 }
  ];

  var HISTORY_PLAN = [
    { hoursAgo: 3, minutes: 42, userId: 'U-1001', from: 'ST-01', to: 'ST-03' },
    { hoursAgo: 7, minutes: 18, userId: 'U-1002', from: 'ST-03', to: 'ST-03' },
    { hoursAgo: 12, minutes: 96, userId: 'U-1001', from: 'ST-05', to: 'ST-02' },
    { hoursAgo: 20, minutes: 150, userId: 'U-1003', from: 'ST-04', to: 'ST-06' },
    { hoursAgo: 27, minutes: 33, userId: 'U-1001', from: 'ST-06', to: 'ST-06' },
    { hoursAgo: 31, minutes: 61, userId: 'U-1004', from: 'ST-02', to: 'ST-02' },
    { hoursAgo: 38, minutes: 240, userId: 'U-1001', from: 'ST-01', to: 'ST-04' },
    { hoursAgo: 45, minutes: 205, userId: 'U-1002', from: 'ST-04', to: 'ST-05' },
    { hoursAgo: 52, minutes: 12, userId: 'U-1003', from: 'ST-03', to: 'ST-03' },
    { hoursAgo: 60, minutes: 480, userId: 'U-1001', from: 'ST-02', to: 'ST-01' },
    { hoursAgo: 72, minutes: 77, userId: 'U-1004', from: 'ST-05', to: 'ST-03' },
    { hoursAgo: 84, minutes: 130, userId: 'U-1002', from: 'ST-06', to: 'ST-02' },
    { hoursAgo: 108, minutes: 55, userId: 'U-1001', from: 'ST-03', to: 'ST-06' },
    { hoursAgo: 132, minutes: 28, userId: 'U-1003', from: 'ST-01', to: 'ST-01' },
    { hoursAgo: 156, minutes: 300, userId: 'U-1004', from: 'ST-02', to: 'ST-04' }
  ];

  function buildSeed() {
    var settings = {
      graceMinutes: 5,
      blockMinutes: 30,
      blockPrice: 1.5,
      dailyCap: 30,
      deposit: 99,
      currency: '¥',
      overdueHours: 48,
      lostHours: 72
    };

    /* Seed timestamps are anchored to the current minute — never random. */
    var now = Math.floor(Date.now() / MINUTE) * MINUTE;
    var todayStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime();

    var users = USER_DEFS.map(function (def, index) {
      return {
        id: def.id,
        name: def.name,
        phone: def.phone,
        password: def.password,
        wallet: def.wallet,
        joinedAt: now - (46 + index * 3) * DAY
      };
    });

    var stations = STATION_DEFS.map(function (def) {
      var slots = [];
      for (var i = 0; i < def.slots; i += 1) {
        slots.push({ id: def.id + '-S' + pad(i + 1, 2), bankId: null });
      }
      return {
        id: def.id,
        name: def.name,
        address: def.address,
        distanceKm: def.distanceKm,
        x: def.x,
        y: def.y,
        status: def.status,
        slots: slots
      };
    });

    var banks = [];
    var bankSeq = 0;

    var BATTERY_OVERRIDES = { 5: 20, 11: 23, 18: 27, 26: 29, 34: 100 };

    function batteryFor(seq) {
      if (BATTERY_OVERRIDES[seq] !== undefined) { return BATTERY_OVERRIDES[seq]; }
      return 44 + ((seq * 7) % 57);
    }

    function createBank(props) {
      bankSeq += 1;
      var serial = 'PB-2401-' + pad(bankSeq, 4);
      var bank = {
        id: serial,
        serial: serial,
        stationId: props.stationId || null,
        slotId: props.slotId || null,
        battery: props.battery,
        status: props.status || 'available',
        rentalId: props.rentalId || null,
        cycleCount: 38 + bankSeq * 2,
        lastServiceAt: now - (2 + (bankSeq % 9)) * DAY
      };
      banks.push(bank);
      return bank;
    }

    /* Fill a deterministic subset of each station's slots with power banks.
       Free slots remain so the station can accept returns. */
    stations.forEach(function (station, stationIndex) {
      var def = STATION_DEFS[stationIndex];
      for (var i = 0; i < def.stocked; i += 1) {
        var bank = createBank({
          battery: batteryFor(bankSeq + 1),
          status: 'available'
        });
        bank.stationId = station.id;
        bank.slotId = station.slots[i].id;
        station.slots[i].bankId = bank.id;
      }
    });

    var rentals = [];
    var payments = [];
    var rentalSeq = 1000;
    var paymentSeq = 2000;

    function nextRentalId() {
      rentalSeq += 1;
      return 'R-' + rentalSeq;
    }

    function addSeedPayment(data) {
      paymentSeq += 1;
      var payment = {
        id: 'P-' + paymentSeq,
        userId: data.userId,
        rentalId: data.rentalId || null,
        type: data.type,
        amount: round2(data.amount),
        status: data.status || 'approved',
        method: data.method || 'wallet',
        at: data.at || now,
        gatewayRef: 'GW-' + pad(paymentSeq, 6)
      };
      payments.push(payment);
      return payment;
    }

    function findUser(userId) {
      return users.filter(function (user) { return user.id === userId; })[0];
    }

    function availableBanksAt(stationId) {
      return banks.filter(function (bank) {
        return bank.status === 'available' && bank.stationId === stationId;
      });
    }

    function pickBank(stationId, salt) {
      var list = availableBanksAt(stationId);
      return list[salt % list.length];
    }

    /* ---- historical completed rentals (15, spread over the last 7 days) --- */
    HISTORY_PLAN.forEach(function (plan, index) {
      var startAt = now - plan.hoursAgo * HOUR;
      var endAt = startAt + plan.minutes * MINUTE;
      var bank = pickBank(plan.from, index * 3 + 1);
      var fee = Pricing.calculateFee(startAt, endAt, settings);
      var rental = {
        id: nextRentalId(),
        userId: plan.userId,
        bankId: bank ? bank.id : null,
        startStationId: plan.from,
        endStationId: plan.to,
        startAt: startAt,
        endAt: endAt,
        status: 'completed',
        durationMinutes: plan.minutes,
        fee: fee.total,
        blocks: fee.blocks,
        deposit: settings.deposit,
        depositRefunded: true,
        lostFee: 0,
        settingsSnapshot: clone(settings),
        walletAfter: null,
        paymentId: null
      };
      rentals.push(rental);
      var payment = addSeedPayment({
        userId: rental.userId,
        rentalId: rental.id,
        type: 'rental',
        amount: rental.fee,
        status: 'approved',
        at: endAt
      });
      rental.paymentId = payment.id;
    });

    /* ---- open rentals: two active + one overdue ------------------------- */
    var openPlan = [
      { userId: 'U-1002', minutesAgo: 126, stationId: 'ST-02', status: 'active', battery: 87 },
      { userId: 'U-1004', minutesAgo: 37, stationId: 'ST-04', status: 'active', battery: 73 },
      { userId: 'U-1003', minutesAgo: 3180, stationId: 'ST-01', status: 'overdue', battery: 61 }
    ];

    openPlan.forEach(function (plan) {
      var bank = createBank({
        battery: plan.battery,
        status: 'rented',
        stationId: plan.stationId
      });
      var startAt = now - plan.minutesAgo * MINUTE;
      var rental = {
        id: nextRentalId(),
        userId: plan.userId,
        bankId: bank.id,
        startStationId: plan.stationId,
        endStationId: null,
        startAt: startAt,
        endAt: null,
        status: plan.status,
        durationMinutes: null,
        fee: 0,
        blocks: 0,
        deposit: settings.deposit,
        depositRefunded: false,
        lostFee: 0,
        settingsSnapshot: clone(settings),
        walletAfter: null,
        paymentId: null
      };
      rentals.push(rental);
      bank.rentalId = rental.id;
      var hold = addSeedPayment({
        userId: rental.userId,
        rentalId: rental.id,
        type: 'deposit',
        amount: settings.deposit,
        status: 'authorized',
        at: startAt
      });
      rental.depositPaymentId = hold.id;
    });

    /* ---- one lost power bank case (deposit forfeited, rental closed) ----- */
    var lostBank = createBank({ battery: 20, status: 'lost', stationId: 'ST-04' });
    var lostStart = now - 76 * HOUR;
    var lostEnd = now - 3 * HOUR;
    var lostRental = {
      id: nextRentalId(),
      userId: 'U-1003',
      bankId: lostBank.id,
      startStationId: 'ST-04',
      endStationId: null,
      startAt: lostStart,
      endAt: lostEnd,
      status: 'lost',
      durationMinutes: 73 * 60,
      fee: 0,
      blocks: 0,
      deposit: settings.deposit,
      depositRefunded: false,
      lostFee: settings.deposit,
      settingsSnapshot: clone(settings),
      walletAfter: null,
      paymentId: null
    };
    rentals.push(lostRental);
    lostBank.rentalId = lostRental.id;
    var lostPayment = addSeedPayment({
      userId: lostRental.userId,
      rentalId: lostRental.id,
      type: 'lost',
      amount: settings.deposit,
      status: 'captured',
      at: lostEnd
    });
    lostRental.paymentId = lostPayment.id;

    /* ---- one maintenance power bank, sitting unwired in a station ------- */
    createBank({ battery: 38, status: 'maintenance', stationId: 'ST-03' });

    /* ---- wallet ledgers: top-ups that make the seeded balances add up ---- */
    users.forEach(function (user) {
      var paid = payments.filter(function (payment) {
        return payment.userId === user.id &&
          (payment.type === 'rental' || payment.type === 'lost') &&
          (payment.status === 'approved' || payment.status === 'captured');
      }).reduce(function (sum, payment) { return sum + payment.amount; }, 0);

      var totalTopUp = round2(user.wallet + paid);
      if (totalTopUp <= 0) { return; }
      var first = round2(totalTopUp * 0.6);
      var second = round2(totalTopUp - first);
      addSeedPayment({
        userId: user.id,
        type: 'topup',
        amount: first,
        status: 'approved',
        at: now - 30 * DAY
      });
      if (second > 0) {
        addSeedPayment({
          userId: user.id,
          type: 'topup',
          amount: second,
          status: 'approved',
          at: now - 24 * DAY
        });
      }
    });

    /* ---- reconstruct "wallet balance after" for receipt history --------- */
    users.forEach(function (user) {
      var completed = rentals.filter(function (rental) {
        return rental.userId === user.id && rental.status === 'completed';
      }).sort(function (a, b) { return a.endAt - b.endAt; });
      var after = user.wallet;
      for (var i = completed.length - 1; i >= 0; i -= 1) {
        completed[i].walletAfter = after;
        after = round2(after + completed[i].fee);
      }
    });

    rentals.filter(function (rental) { return rental.status === 'lost'; }).forEach(function (rental) {
      var user = findUser(rental.userId);
      rental.walletAfter = user ? user.wallet : 0;
    });

    return {
      version: VERSION,
      savedAt: now,
      settings: settings,
      users: users,
      stations: stations,
      powerBanks: banks,
      rentals: rentals,
      payments: payments
    };
  }

  /* ------------------------------------------------------------- storage */

  function load() {
    var raw = readRaw();
    if (!raw) { return null; }
    try {
      var data = JSON.parse(raw);
      if (!data || data.version !== VERSION || !data.stations || !data.users) {
        return null;
      }
      return data;
    } catch (error) {
      return null;
    }
  }

  function save(data) {
    var db = data || cached;
    if (!db) { return null; }
    db.version = VERSION;
    db.savedAt = Date.now();
    cached = db;
    writeRaw(JSON.stringify(db));
    return db;
  }

  function get() {
    if (cached) { return cached; }
    cached = load();
    if (!cached) {
      cached = buildSeed();
      save(cached);
    }
    return cached;
  }

  function reload() {
    cached = load();
    if (!cached) {
      cached = buildSeed();
      save(cached);
    }
    return cached;
  }

  function reset() {
    cached = buildSeed();
    save(cached);
    return cached;
  }

  /* -------------------------------------------------------------- helpers */

  function nextId(prefix, list) {
    var max = 0;
    (list || []).forEach(function (item) {
      var match = String(item && item.id ? item.id : '').match(/(\d+)$/);
      if (match) {
        max = Math.max(max, Number(match[1]));
      }
    });
    return prefix + (max > 0 ? max + 1 : 1001);
  }

  function getStation(stationId) {
    return get().stations.filter(function (station) { return station.id === stationId; })[0] || null;
  }

  function getBank(bankId) {
    return get().powerBanks.filter(function (bank) { return bank.id === bankId; })[0] || null;
  }

  function getRental(rentalId) {
    return get().rentals.filter(function (rental) { return rental.id === rentalId; })[0] || null;
  }

  function getUserById(userId) {
    return get().users.filter(function (user) { return user.id === userId; })[0] || null;
  }

  function getUserByPhone(phone) {
    var target = String(phone || '').trim();
    return get().users.filter(function (user) { return user.phone === target; })[0] || null;
  }

  function isOpenStatus(status) {
    return status === 'active' || status === 'overdue';
  }

  function openRentals() {
    return get().rentals.filter(function (rental) { return isOpenStatus(rental.status); });
  }

  function openRentalFor(userId) {
    return openRentals().filter(function (rental) { return rental.userId === userId; })
      .sort(function (a, b) { return b.startAt - a.startAt; })[0] || null;
  }

  function heldDeposit(userId) {
    return round2(openRentals().filter(function (rental) {
      return rental.userId === userId;
    }).reduce(function (sum, rental) { return sum + (Number(rental.deposit) || 0); }, 0));
  }

  function freeSlots(station) {
    if (!station || !station.slots) { return 0; }
    return station.slots.filter(function (slot) { return !slot.bankId; }).length;
  }

  function addPayment(data) {
    var db = get();
    var payment = {
      id: nextId('P-', db.payments),
      userId: data.userId,
      rentalId: data.rentalId || null,
      type: data.type,
      amount: round2(data.amount),
      status: data.status || 'approved',
      method: data.method || 'wallet',
      at: data.at || Date.now(),
      gatewayRef: data.gatewayRef || ('GW-' + pad(db.payments.length + 1, 6))
    };
    db.payments.push(payment);
    return payment;
  }

  function signIn(userId) {
    writeSessionRaw(String(userId));
  }

  function signOut() {
    writeSessionRaw(null);
  }

  function sessionUserId() {
    return readSessionRaw();
  }

  function currentUser() {
    var id = sessionUserId();
    if (!id) { return null; }
    return getUserById(id);
  }

  var Store = {
    KEY: KEY,
    SESSION_KEY: SESSION_KEY,
    VERSION: VERSION,
    get: get,
    reload: reload,
    save: save,
    reset: reset,
    nextId: nextId,
    getStation: getStation,
    getBank: getBank,
    getRental: getRental,
    getUserById: getUserById,
    getUserByPhone: getUserByPhone,
    isOpenStatus: isOpenStatus,
    openRentals: openRentals,
    openRentalFor: openRentalFor,
    heldDeposit: heldDeposit,
    freeSlots: freeSlots,
    addPayment: addPayment,
    signIn: signIn,
    signOut: signOut,
    sessionUserId: sessionUserId,
    currentUser: currentUser
  };

  global.Store = Store;
})(typeof window !== 'undefined' ? window : globalThis);
