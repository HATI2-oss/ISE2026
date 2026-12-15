/* ==========================================================================
   PBRental — operator console (admin flows)
   Mounted by the hash router in app.js for every route starting with /admin.
   ========================================================================== */

(function (global) {
  'use strict';

  var Admin = {};
  var esc = UI.esc;

  function db() {
    return Store.get();
  }

  function settingsFor(rental) {
    return Pricing.normalizeSettings(rental && rental.settingsSnapshot ? rental.settingsSnapshot : db().settings);
  }

  function displayStatus(rental) {
    if (rental.status === 'completed' || rental.status === 'lost') { return rental.status; }
    return Pricing.rentalState(rental.startAt, Date.now(), settingsFor(rental));
  }

  function userOf(rental) {
    return Store.getUserById(rental.userId);
  }

  function todayStart() {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }

  function markLost(rentalId) {
    var data = db();
    var rental = data.rentals.filter(function (item) { return item.id === rentalId; })[0];
    if (!rental || !Store.isOpenStatus(rental.status)) { return false; }
    var bank = data.powerBanks.filter(function (item) { return item.id === rental.bankId; })[0];
    var user = data.users.filter(function (item) { return item.id === rental.userId; })[0];
    var settings = settingsFor(rental);
    var at = Date.now();

    rental.status = 'lost';
    rental.endAt = at;
    rental.fee = 0;
    rental.blocks = 0;
    rental.lostFee = settings.deposit;
    rental.depositRefunded = false;
    rental.durationMinutes = Math.round((at - rental.startAt) / 60000);

    if (bank) {
      bank.status = 'lost';
      bank.stationId = null;
      bank.slotId = null;
      bank.rentalId = rental.id;
    }
    if (user) {
      user.wallet = Pricing.round2(Math.max(0, user.wallet - settings.deposit));
      rental.walletAfter = user.wallet;
    }

    /* The authorised deposit is replaced by the captured lost fee. */
    data.payments = data.payments.filter(function (payment) {
      return !(payment.rentalId === rental.id && payment.type === 'deposit');
    });

    var payment = Store.addPayment({
      userId: rental.userId,
      rentalId: rental.id,
      type: 'lost',
      amount: settings.deposit,
      status: 'captured',
      at: at
    });
    rental.paymentId = payment.id;
    Store.save(data);
    return true;
  }

  function confirmLost(rentalId) {
    var rental = Store.getRental(rentalId);
    if (!rental) { return; }
    var user = userOf(rental);
    var settings = settingsFor(rental);
    UI.confirm({
      title: 'Mark this rental as lost?',
      message: 'Rental ' + esc(rental.id) + ' for ' + esc(user ? user.name : 'this renter') + '.',
      body: '<p class="muted">The ¥' + settings.deposit.toFixed(2) +
        ' deposit will be forfeited, the power bank will be marked lost, and the rental will be closed.</p>',
      confirmLabel: 'Forfeit deposit & close',
      danger: true
    }).then(function (confirmed) {
      if (!confirmed) { return; }
      if (markLost(rentalId)) {
        UI.toast('Rental ' + rentalId + ' closed as lost. Deposit forfeited.', 'warn', 'Rental resolved');
        App.rerender();
      } else {
        UI.toast('This rental is already closed.', 'warn');
      }
    });
  }

  /* ------------------------------------------------------------- dashboard */

  function chartBuckets(rentals) {
    var now = new Date();
    var currentHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours()).getTime();
    var buckets = [];
    for (var i = 11; i >= 0; i -= 1) {
      var start = currentHour - i * Pricing.HOUR_MS;
      var count = rentals.filter(function (rental) {
        return rental.startAt >= start && rental.startAt < start + Pricing.HOUR_MS;
      }).length;
      buckets.push({
        start: start,
        hour: new Date(start).getHours(),
        count: count
      });
    }
    return buckets;
  }

  function renderDashboard(app) {
    UI.setPageTitle('Admin dashboard');
    var data = db();
    var now = Date.now();
    var active = data.rentals.filter(function (rental) { return rental.status === 'active'; });
    var openRentals = data.rentals.filter(function (rental) { return Store.isOpenStatus(rental.status); });
    var overdue = openRentals.filter(function (rental) {
      var state = displayStatus(rental);
      return state === 'overdue' || state === 'lost';
    });
    var lostBanks = data.powerBanks.filter(function (bank) { return bank.status === 'lost'; });
    var online = data.stations.filter(function (station) { return station.status === 'open'; });
    var start = todayStart();
    var revenue = data.payments.filter(function (payment) {
      return (payment.type === 'rental' || payment.type === 'lost') &&
        (payment.status === 'approved' || payment.status === 'captured') &&
        payment.at >= start && payment.at <= now;
    }).reduce(function (sum, payment) { return sum + payment.amount; }, 0);

    var buckets = chartBuckets(data.rentals);
    var maxCount = Math.max.apply(null, buckets.map(function (bucket) { return bucket.count; }).concat([1]));
    var bars = buckets.map(function (bucket, index) {
      var height = 6 + Math.round((bucket.count / maxCount) * 72);
      return '<div class="chart-col">' +
        '<span class="chart-count">' + (bucket.count || '') + '</span>' +
        '<div class="chart-bar" style="height:' + height + '%" title="' + bucket.count + ' rentals started around ' +
        UI.pad2(bucket.hour) + ':00"></div>' +
        '<span class="chart-label">' + (index % 2 === 0 ? UI.pad2(bucket.hour) + ':00' : '') + '</span>' +
        '</div>';
    }).join('');

    var recent = data.rentals.slice().sort(function (a, b) { return b.startAt - a.startAt; }).slice(0, 7);
    var recentRows = recent.map(function (rental) {
      var user = userOf(rental);
      var bank = Store.getBank(rental.bankId);
      var state = displayStatus(rental);
      var amount = state === 'lost' ? rental.lostFee : state === 'completed' ? rental.fee :
        Pricing.calculateFee(rental.startAt, now, settingsFor(rental)).total;
      return '<tr>' +
        '<td><span class="cell-strong">' + esc(rental.id) + '</span></td>' +
        '<td>' + esc(user ? user.name : '—') + '</td>' +
        '<td>' + esc(bank ? bank.serial : '—') + '</td>' +
        '<td>' + esc(UI.since(rental.startAt)) + '</td>' +
        '<td>' + UI.chip(state) + '</td>' +
        '<td><strong>' + UI.money(amount) + '</strong></td>' +
        '</tr>';
    }).join('');

    var lowBattery = data.powerBanks.filter(function (bank) {
      return bank.status === 'available' && bank.battery <= 30;
    }).sort(function (a, b) { return a.battery - b.battery; }).slice(0, 6);
    var lowBatteryRows = lowBattery.map(function (bank) {
      var station = Store.getStation(bank.stationId);
      return '<div class="compact-row">' +
        '<div><strong>' + esc(bank.serial) + '</strong><span>' + esc(station ? station.name : 'Unassigned') + '</span></div>' +
        UI.battery(bank.battery) +
        '</div>';
    }).join('');

    var overdueRows = overdue.map(function (rental) {
      var user = userOf(rental);
      var bank = Store.getBank(rental.bankId);
      var elapsed = UI.duration((now - rental.startAt) / 60000);
      var state = displayStatus(rental);
      return '<div class="overdue-item">' +
        '<div class="overdue-main"><div class="overdue-title">' + esc(rental.id) + ' · ' + esc(user ? user.name : '—') +
        ' ' + UI.chip(state) + '</div>' +
        '<span>' + esc(bank ? bank.serial : '—') + ' · running ' + elapsed + ' · started ' + esc(UI.dateTime(rental.startAt)) + '</span></div>' +
        '<div class="overdue-actions">' +
        '<button type="button" class="btn danger sm" data-lost="' + esc(rental.id) + '">Mark lost</button>' +
        '<button type="button" class="btn ghost sm" data-contact="' + esc(rental.id) + '">Contact</button>' +
        '</div></div>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Operator console',
        title: 'Network dashboard',
        subtitle: 'Live operational view of the rental network, inventory health and overdue power banks.',
        actions: '<a class="btn ghost" href="#/admin/rentals">' + UI.icon('rentals', 15) + ' All rentals</a>' +
          '<a class="btn primary" href="#/admin/stations">' + UI.icon('stations', 15) + ' Manage stations</a>'
      }) +
      '<div class="kpi-grid">' +
      '<article class="card kpi"><span class="kpi-icon">' + UI.icon('session', 19) + '</span>' +
      '<div class="kpi-label">Active rentals</div><div class="kpi-value">' + active.length + '</div>' +
      '<div class="kpi-meta">' + openRentals.length + ' open · ' + overdue.length + ' need attention</div></article>' +
      '<article class="card kpi"><span class="kpi-icon">' + UI.icon('wallet', 19) + '</span>' +
      '<div class="kpi-label">Today’s revenue</div><div class="kpi-value">' + UI.money(revenue) + '</div>' +
      '<div class="kpi-meta">Rental payments and lost fees today</div></article>' +
      '<article class="card kpi"><span class="kpi-icon">' + UI.icon('stations', 19) + '</span>' +
      '<div class="kpi-label">Stations online</div><div class="kpi-value">' + online.length + ' / ' + data.stations.length + '</div>' +
      '<div class="kpi-meta">' + data.stations.reduce(function (sum, station) { return sum + Store.freeSlots(station); }, 0) +
      ' free return slots</div></article>' +
      '<article class="card kpi"><span class="kpi-icon">' + UI.icon('banks', 19) + '</span>' +
      '<div class="kpi-label">Lost power banks</div><div class="kpi-value">' + lostBanks.length + '</div>' +
      '<div class="kpi-meta">Deposits forfeited, inventory written off</div></article>' +
      '</div>' +
      '<div class="dashboard-grid">' +
      '<section class="card card-pad chart-card">' +
      '<div class="card-head"><div><h2 class="card-title">Rentals by hour</h2>' +
      '<p class="muted small">Rentals started in each of the last 12 hours</p></div>' +
      '<span class="chip">' + data.rentals.filter(function (rental) { return rental.startAt >= Date.now() - 12 * Pricing.HOUR_MS; }).length +
      ' in window</span></div>' +
      '<div class="chart">' + bars + '</div>' +
      '</section>' +
      '<section class="card card-pad overdue-card">' +
      '<div class="card-head"><div><h2 class="card-title">Overdue rentals</h2>' +
      '<p class="muted small">Rentals over 48 hours need a decision</p></div>' +
      (overdue.length ? '<span class="chip warn">' + overdue.length + '</span>' : '<span class="chip ok">Clear</span>') +
      '</div>' +
      (overdue.length ? overdueRows : UI.empty({
        icon: 'check',
        title: 'No overdue rentals',
        message: 'All open rentals are inside the 48-hour window.'
      })) +
      '</section>' +
      '</div>' +
      '<div class="dashboard-grid dashboard-grid-2">' +
      '<section class="card">' +
      '<div class="card-head card-head-pad"><div><h2 class="card-title">Recent rentals</h2>' +
      '<p class="muted small">Newest activity across all renters</p></div>' +
      '<a class="btn ghost sm" href="#/admin/rentals">View all</a></div>' +
      '<div class="table-wrap"><table class="table"><thead><tr><th>Rental</th><th>Renter</th><th>Bank</th>' +
      '<th>Started</th><th>Status</th><th>Amount</th></tr></thead><tbody>' + recentRows + '</tbody></table></div>' +
      '</section>' +
      '<section class="card card-pad">' +
      '<div class="card-head"><div><h2 class="card-title">Low battery inventory</h2>' +
      '<p class="muted small">Available banks at 30% or below</p></div>' +
      '<a class="btn ghost sm" href="#/admin/banks">Inventory</a></div>' +
      (lowBatteryRows || UI.empty({
        icon: 'banks',
        title: 'All banks are healthy',
        message: 'No available power bank is below 30%.'
      })) +
      '</section>' +
      '</div>';

    var lostButtons = app.querySelectorAll('[data-lost]');
    for (var i = 0; i < lostButtons.length; i += 1) {
      lostButtons[i].addEventListener('click', function () {
        confirmLost(this.getAttribute('data-lost'));
      });
    }
    var contactButtons = app.querySelectorAll('[data-contact]');
    for (var j = 0; j < contactButtons.length; j += 1) {
      contactButtons[j].addEventListener('click', function () {
        var rental = Store.getRental(this.getAttribute('data-contact'));
        var user = rental ? userOf(rental) : null;
        UI.toast('Reminder sent to ' + (user ? user.name : 'the renter') + ' (simulated SMS).', 'info', 'Contact renter');
      });
    }
  }

  /* -------------------------------------------------------------- stations */

  function openStationForm(station) {
    var isEdit = Boolean(station);
    var modal = UI.openModal({
      title: isEdit ? 'Edit station' : 'New station',
      subtitle: isEdit ? esc(station.id + ' · ' + station.name) : 'Add a cabinet location to the Kunming network.',
      body:
        '<form id="station-form" novalidate>' +
        '<div class="field"><label for="station-name">Station name</label>' +
        '<input id="station-name" name="name" value="' + esc(station ? station.name : '') + '" placeholder="e.g. Green Lake Park East Gate"></div>' +
        '<div class="field"><label for="station-address">Address</label>' +
        '<input id="station-address" name="address" value="' + esc(station ? station.address : '') + '" placeholder="Street, district"></div>' +
        '<div class="form-grid-2">' +
        '<div class="field"><label for="station-distance">Distance (km)</label>' +
        '<input id="station-distance" name="distance" type="number" min="0" max="60" step="0.1" value="' + (station ? station.distanceKm : 1.0) + '"></div>' +
        '<div class="field"><label for="station-slots">Slots</label>' +
        '<input id="station-slots" name="slots" type="number" min="1" max="24" step="1" value="' + (station ? station.slots.length : 8) + '"></div>' +
        '</div>' +
        '<div class="form-error" id="station-error" role="alert" hidden></div>' +
        '<p class="hint">Each slot holds one power bank. At least one slot should stay empty so returns are possible.</p>' +
        '</form>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: isEdit ? 'Save changes' : 'Create station',
          kind: 'primary',
          onClick: function () { submit(); }
        }
      ]
    });

    var form = modal.el.querySelector('#station-form');
    var errorBox = modal.el.querySelector('#station-error');

    function showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = !message;
    }

    function submit() {
      var name = modal.el.querySelector('#station-name').value.trim();
      var address = modal.el.querySelector('#station-address').value.trim();
      var distance = Number(modal.el.querySelector('#station-distance').value);
      var slots = Number(modal.el.querySelector('#station-slots').value);

      if (name.length < 2) { showError('Please enter a station name.'); return; }
      if (address.length < 3) { showError('Please enter a station address.'); return; }
      if (!isFinite(distance) || distance < 0 || distance > 60) { showError('Distance must be between 0 and 60 km.'); return; }
      if (!isFinite(slots) || slots < 1 || slots > 24 || Math.round(slots) !== slots) {
        showError('Slot count must be a whole number between 1 and 24.');
        return;
      }

      var data = db();
      if (isEdit) {
        var live = data.stations.filter(function (item) { return item.id === station.id; })[0];
        if (!live) { modal.close(); return; }
        var target = slots;
        if (target < live.slots.length) {
          var toRemove = live.slots.length - target;
          var firstRemoved = live.slots.length - toRemove;
          for (var i = firstRemoved; i < live.slots.length; i += 1) {
            if (live.slots[i].bankId) {
              showError('A power bank still sits in the slot you are removing. Move it first.');
              return;
            }
          }
          live.slots.length = target;
        } else {
          var next = 1;
          live.slots.forEach(function (slot) {
            var match = slot.id.match(/S(\d+)$/);
            if (match) { next = Math.max(next, Number(match[1]) + 1); }
          });
          while (live.slots.length < target) {
            live.slots.push({ id: live.id + '-S' + UI.pad2(next), bankId: null });
            next += 1;
          }
        }
        live.name = name;
        live.address = address;
        live.distanceKm = distance;
      } else {
        var maxNumber = 0;
        data.stations.forEach(function (item) {
          var match = String(item.id).match(/(\d+)$/);
          if (match) { maxNumber = Math.max(maxNumber, Number(match[1])); }
        });
        var stationId = 'ST-' + UI.pad2(maxNumber + 1);
        var slotList = [];
        for (var s = 1; s <= slots; s += 1) {
          slotList.push({ id: stationId + '-S' + UI.pad2(s), bankId: null });
        }
        data.stations.push({
          id: stationId,
          name: name,
          address: address,
          distanceKm: distance,
          x: 14 + ((data.stations.length * 13) % 72),
          y: 16 + ((data.stations.length * 19) % 66),
          status: 'open',
          slots: slotList
        });
      }
      Store.save(data);
      modal.close();
      UI.toast(isEdit ? 'Station updated.' : 'Station created.', 'ok', isEdit ? 'Station saved' : 'Station added');
      App.rerender();
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      submit();
    });
  }

  function adjustSlots(stationId, delta) {
    var data = db();
    var station = data.stations.filter(function (item) { return item.id === stationId; })[0];
    if (!station) { return; }
    if (delta > 0) {
      if (station.slots.length >= 24) {
        UI.toast('A station can have at most 24 slots.', 'warn');
        return;
      }
      var next = 1;
      station.slots.forEach(function (slot) {
        var match = slot.id.match(/S(\d+)$/);
        if (match) { next = Math.max(next, Number(match[1]) + 1); }
      });
      station.slots.push({ id: station.id + '-S' + UI.pad2(next), bankId: null });
      Store.save(data);
      UI.toast('Empty slot added to ' + station.name + '.', 'ok', 'Slot added');
      App.rerender();
      return;
    }
    if (station.slots.length <= 1) {
      UI.toast('A station needs at least one slot.', 'warn');
      return;
    }
    var last = station.slots[station.slots.length - 1];
    if (last.bankId) {
      UI.toast('The last slot still holds a power bank. Move it before removing the slot.', 'warn', 'Slot occupied');
      return;
    }
    station.slots.pop();
    Store.save(data);
    UI.toast('Slot removed from ' + station.name + '.', 'ok', 'Slot removed');
    App.rerender();
  }

  function toggleStation(stationId) {
    var data = db();
    var station = data.stations.filter(function (item) { return item.id === stationId; })[0];
    if (!station) { return; }
    station.status = station.status === 'open' ? 'closed' : 'open';
    Store.save(data);
    UI.toast(station.name + ' is now ' + station.status + '.', station.status === 'open' ? 'ok' : 'warn', 'Station status');
    App.rerender();
  }

  function rebalanceInventory() {
    var data = db();
    var open = data.stations.filter(function (station) { return station.status === 'open'; })
      .sort(function (a, b) { return a.distanceKm - b.distanceKm; });
    if (!open.length) {
      UI.toast('There are no open stations to rebalance.', 'warn');
      return;
    }
    var openIds = open.map(function (station) { return station.id; });
    var banks = data.powerBanks.filter(function (bank) {
      return bank.status === 'available' && (bank.stationId === null || openIds.indexOf(bank.stationId) >= 0);
    });
    if (!banks.length) {
      UI.toast('There are no available power banks to move.', 'warn');
      return;
    }

    open.forEach(function (station) {
      station.slots.forEach(function (slot) { slot.bankId = null; });
    });

    var total = banks.length;
    var base = Math.floor(total / open.length);
    var remainder = total % open.length;
    var targets = {};
    var capacitySum = 0;
    open.forEach(function (station, index) {
      var capacity = Math.max(0, station.slots.length - 1);
      capacitySum += capacity;
      targets[station.id] = Math.min(base + (index < remainder ? 1 : 0), capacity);
    });

    var assigned = Object.keys(targets).reduce(function (sum, key) { return sum + targets[key]; }, 0);
    var remaining = total - assigned;
    while (remaining > 0) {
      var placed = false;
      for (var i = 0; i < open.length && remaining > 0; i += 1) {
        var station = open[i];
        var capacity = Math.max(0, station.slots.length - 1);
        if (targets[station.id] < capacity) {
          targets[station.id] += 1;
          remaining -= 1;
          placed = true;
        }
      }
      if (!placed) { break; }
    }

    var pool = banks.slice();
    var moved = 0;
    open.forEach(function (station) {
      var need = targets[station.id];
      while (need > 0 && pool.length) {
        var index = pool.findIndex(function (bank) { return bank.stationId === station.id; });
        if (index < 0) { index = 0; }
        var bank = pool.splice(index, 1)[0];
        var slot = station.slots.filter(function (item) { return !item.bankId; })[0];
        if (!slot) { break; }
        if (bank.stationId !== station.id) { moved += 1; }
        bank.stationId = station.id;
        bank.slotId = slot.id;
        slot.bankId = bank.id;
        need -= 1;
      }
    });

    // Any bank left over is parked at the nearest open station without a slot.
    pool.forEach(function (bank) {
      bank.stationId = open[0].id;
      bank.slotId = null;
    });

    Store.save(data);
    if (moved === 0) {
      UI.toast('Inventory is already balanced across the open stations.', 'info', 'Rebalance complete');
    } else {
      UI.toast('Moved ' + moved + ' power bank' + (moved === 1 ? '' : 's') + ' across ' + open.length +
        ' open stations. Every station keeps at least one free slot.', 'ok', 'Inventory rebalanced');
    }
    App.rerender();
  }

  function renderStations(app) {
    UI.setPageTitle('Admin stations');
    var data = db();
    var stations = data.stations.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });

    var rows = stations.map(function (station) {
      var free = Store.freeSlots(station);
      var total = station.slots.length;
      var available = data.powerBanks.filter(function (bank) {
        return bank.stationId === station.id && bank.status === 'available';
      }).length;
      var occupancy = total ? Math.round(((total - free) / total) * 100) : 0;
      return '<tr>' +
        '<td><span class="cell-strong">' + esc(station.id) + '</span><span class="cell-sub">' + esc(station.name) + '</span></td>' +
        '<td><span class="cell-strong">' + esc(station.name) + '</span><span class="cell-sub">' + esc(station.address) + '</span></td>' +
        '<td>' + station.distanceKm.toFixed(1) + ' km</td>' +
        '<td><span class="cell-strong">' + free + ' / ' + total + ' free</span>' +
        '<div class="slot-bar mini"><span class="slot-fill" style="width:' + occupancy + '%"></span></div></td>' +
        '<td>' + available + '</td>' +
        '<td>' + UI.chip(station.status) + '</td>' +
        '<td><div class="row-actions">' +
        '<button type="button" class="btn ghost sm" data-edit="' + esc(station.id) + '">Edit</button>' +
        '<button type="button" class="btn ghost sm" data-add-slot="' + esc(station.id) + '" aria-label="Add a slot to ' + esc(station.name) + '">+ Slot</button>' +
        '<button type="button" class="btn ghost sm" data-remove-slot="' + esc(station.id) + '" aria-label="Remove a slot from ' + esc(station.name) + '">− Slot</button>' +
        '<button type="button" class="btn ' + (station.status === 'open' ? 'danger' : 'ghost') + ' sm" data-toggle="' + esc(station.id) + '">' +
        (station.status === 'open' ? 'Close' : 'Open') + '</button>' +
        '</div></td>' +
        '</tr>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Operator · network',
        title: 'Stations & slots',
        subtitle: 'Create cabinets, manage slot counts, open or close a station and rebalance the fleet.',
        actions: '<button type="button" class="btn ghost" id="rebalance">' + UI.icon('refresh', 15) + ' Rebalance inventory</button>' +
          '<button type="button" class="btn primary" id="new-station">' + UI.icon('plus', 15) + ' New station</button>'
      }) +
      '<div class="card">' +
      '<div class="card-head card-head-pad"><div><h2 class="card-title">' + stations.length + ' stations</h2>' +
      '<p class="muted small">A full station cannot accept a return until a slot is freed.</p></div>' +
      '<span class="chip ok">' + stations.filter(function (station) { return station.status === 'open'; }).length + ' open</span></div>' +
      '<div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>Station</th><th>Distance</th>' +
      '<th>Slots free</th><th>Available banks</th><th>Status</th><th>Actions</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>' +
      '</div>';

    document.getElementById('new-station').addEventListener('click', function () { openStationForm(null); });
    document.getElementById('rebalance').addEventListener('click', rebalanceInventory);

    var editButtons = app.querySelectorAll('[data-edit]');
    for (var e = 0; e < editButtons.length; e += 1) {
      editButtons[e].addEventListener('click', function () {
        var station = Store.getStation(this.getAttribute('data-edit'));
        if (station) { openStationForm(station); }
      });
    }
    var addButtons = app.querySelectorAll('[data-add-slot]');
    for (var a = 0; a < addButtons.length; a += 1) {
      addButtons[a].addEventListener('click', function () { adjustSlots(this.getAttribute('data-add-slot'), 1); });
    }
    var removeButtons = app.querySelectorAll('[data-remove-slot]');
    for (var r = 0; r < removeButtons.length; r += 1) {
      removeButtons[r].addEventListener('click', function () { adjustSlots(this.getAttribute('data-remove-slot'), -1); });
    }
    var toggleButtons = app.querySelectorAll('[data-toggle]');
    for (var t = 0; t < toggleButtons.length; t += 1) {
      toggleButtons[t].addEventListener('click', function () { toggleStation(this.getAttribute('data-toggle')); });
    }
  }

  /* ----------------------------------------------------------- power banks */

  function stationWithFreeSlot(preferredId) {
    var data = db();
    var preferred = preferredId ? Store.getStation(preferredId) : null;
    if (preferred && preferred.status === 'open' && Store.freeSlots(preferred) > 0) {
      return preferred;
    }
    return data.stations.filter(function (station) {
      return station.status === 'open' && Store.freeSlots(station) > 0;
    })[0] || null;
  }

  function setBankStatus(bankId, action) {
    var data = db();
    var bank = data.powerBanks.filter(function (item) { return item.id === bankId; })[0];
    if (!bank) { return; }

    if (action === 'maintenance') {
      data.stations.forEach(function (station) {
        station.slots.forEach(function (slot) {
          if (slot.bankId === bank.id) { slot.bankId = null; }
        });
      });
      bank.status = 'maintenance';
      bank.slotId = null;
      Store.save(data);
      UI.toast(bank.serial + ' moved to maintenance. Its slot is now free.', 'warn', 'Inventory updated');
      App.rerender();
      return;
    }

    if (action === 'restore') {
      var station = stationWithFreeSlot(bank.stationId);
      if (!station) {
        UI.toast('No open station has a free slot. Add a slot first.', 'warn', 'Cannot restore');
        return;
      }
      data.stations.forEach(function (item) {
        item.slots.forEach(function (slot) {
          if (slot.bankId === bank.id) { slot.bankId = null; }
        });
      });
      var freeSlot = station.slots.filter(function (slot) { return !slot.bankId; })[0];
      if (!freeSlot) {
        UI.toast('That station is full.', 'warn');
        return;
      }
      freeSlot.bankId = bank.id;
      bank.status = 'available';
      bank.stationId = station.id;
      bank.slotId = freeSlot.id;
      bank.rentalId = null;
      Store.save(data);
      UI.toast(bank.serial + ' restored to ' + station.name + '.', 'ok', 'Inventory updated');
      App.rerender();
      return;
    }

    if (action === 'lost') {
      if (bank.rentalId) {
        confirmLost(bank.rentalId);
      } else {
        data.stations.forEach(function (station) {
          station.slots.forEach(function (slot) {
            if (slot.bankId === bank.id) { slot.bankId = null; }
          });
        });
        bank.status = 'lost';
        bank.stationId = null;
        bank.slotId = null;
        Store.save(data);
        UI.toast(bank.serial + ' marked as lost.', 'warn', 'Inventory updated');
        App.rerender();
      }
    }
  }

  function renderBanks(app, query) {
    UI.setPageTitle('Admin power banks');
    var data = db();
    var filter = query.status || 'all';
    var allowed = ['all', 'available', 'rented', 'maintenance', 'lost'];
    if (allowed.indexOf(filter) < 0) { filter = 'all'; }

    var counts = { all: data.powerBanks.length, available: 0, rented: 0, maintenance: 0, lost: 0 };
    data.powerBanks.forEach(function (bank) {
      if (counts[bank.status] !== undefined) { counts[bank.status] += 1; }
    });

    var banks = data.powerBanks.slice().sort(function (a, b) {
      var order = { lost: 0, maintenance: 1, rented: 2, available: 3 };
      var diff = (order[a.status] === undefined ? 9 : order[a.status]) - (order[b.status] === undefined ? 9 : order[b.status]);
      if (diff !== 0) { return diff; }
      return a.serial < b.serial ? -1 : 1;
    }).filter(function (bank) {
      return filter === 'all' || bank.status === filter;
    });

    var rows = banks.map(function (bank) {
      var station = Store.getStation(bank.stationId);
      var rental = bank.rentalId ? Store.getRental(bank.rentalId) : null;
      var user = rental ? userOf(rental) : null;
      var actions = '';
      if (bank.status === 'available') {
        actions += '<button type="button" class="btn ghost sm" data-action="maintenance" data-bank="' + esc(bank.id) + '">Maintenance</button>';
      } else if (bank.status === 'maintenance') {
        actions += '<button type="button" class="btn ghost sm" data-action="restore" data-bank="' + esc(bank.id) + '">Restore</button>';
      } else if (bank.status === 'lost') {
        actions += '<button type="button" class="btn ghost sm" data-action="restore" data-bank="' + esc(bank.id) + '">Restore</button>';
      } else if (bank.status === 'rented') {
        actions += '<button type="button" class="btn danger sm" data-action="lost" data-bank="' + esc(bank.id) + '">Mark lost</button>';
      }
      var searchText = (bank.serial + ' ' + (station ? station.name : '') + ' ' + bank.status + ' ' +
        (rental ? rental.id : '') + ' ' + (user ? user.name : '')).toLowerCase();
      return '<tr data-bank-row data-search="' + esc(searchText) + '">' +
        '<td><span class="cell-strong">' + esc(bank.serial) + '</span><span class="cell-sub">Cycle ' + bank.cycleCount + '</span></td>' +
        '<td>' + UI.battery(bank.battery) + '</td>' +
        '<td>' + UI.chip(bank.status, bank.status === 'available' ? 'Available' : bank.status === 'maintenance' ? 'Maintenance' : bank.status === 'rented' ? 'Rented' : 'Lost') + '</td>' +
        '<td>' + (station ? esc(station.name) : '<span class="muted">—</span>') + '</td>' +
        '<td>' + (rental ? '<a class="link" href="#/admin/rentals">' + esc(rental.id) + '</a>' +
          (user ? '<span class="cell-sub">' + esc(user.name) + '</span>' : '') : '<span class="muted">—</span>') + '</td>' +
        '<td><div class="row-actions">' + actions + '</div></td>' +
        '</tr>';
    }).join('');

    var filterLinks = allowed.map(function (key) {
      var labels = { all: 'All', available: 'Available', rented: 'Rented', maintenance: 'Maintenance', lost: 'Lost' };
      return '<a class="filter-btn' + (filter === key ? ' active' : '') + '" href="#/admin/banks' +
        (key === 'all' ? '' : '?status=' + key) + '">' + labels[key] + '<span>' + counts[key] + '</span></a>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Operator · inventory',
        title: 'Power bank inventory',
        subtitle: 'Serial numbers, battery health and lifecycle actions. Marking a rented bank lost charges the deposit.',
        actions: '<a class="btn ghost" href="#/admin/stations">' + UI.icon('stations', 15) + ' Stations</a>'
      }) +
      '<div class="card">' +
      '<div class="card-head card-head-pad">' +
      '<div><h2 class="card-title">' + banks.length + ' power banks</h2>' +
      '<p class="muted small">' + counts.available + ' available · ' + counts.rented + ' rented · ' +
      counts.maintenance + ' maintenance · ' + counts.lost + ' lost</p></div>' +
      '<div class="filter-row">' + filterLinks + '</div>' +
      '</div>' +
      '<div class="toolbar-inline">' +
      '<div class="field search-field"><label for="bank-search">Search inventory</label>' +
      '<div class="input-icon">' + UI.icon('search', 16) +
      '<input id="bank-search" type="search" placeholder="Serial, station, renter or rental…" autocomplete="off"></div></div>' +
      '<span class="muted small" id="bank-count">' + banks.length + ' shown</span>' +
      '</div>' +
      '<div class="table-wrap">' +
      (rows ? '<table class="table"><thead><tr><th>Serial</th><th>Battery</th><th>Status</th><th>Station</th>' +
        '<th>Rental</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table>' : UI.empty({
          icon: 'banks',
          title: 'No power banks in this filter',
          message: 'Try a different status filter.'
        })) +
      '</div>' +
      '</div>';

    var searchInput = document.getElementById('bank-search');
    var countLabel = document.getElementById('bank-count');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var queryText = this.value.trim().toLowerCase();
        var rowList = app.querySelectorAll('[data-bank-row]');
        var shown = 0;
        for (var i = 0; i < rowList.length; i += 1) {
          var row = rowList[i];
          var show = !queryText || row.getAttribute('data-search').indexOf(queryText) >= 0;
          row.hidden = !show;
          if (show) { shown += 1; }
        }
        if (countLabel) { countLabel.textContent = shown + ' shown'; }
      });
    }

    var actionButtons = app.querySelectorAll('[data-action][data-bank]');
    for (var b = 0; b < actionButtons.length; b += 1) {
      actionButtons[b].addEventListener('click', function () {
        setBankStatus(this.getAttribute('data-bank'), this.getAttribute('data-action'));
      });
    }
  }

  /* --------------------------------------------------------------- rentals */

  function rentalDetail(rentalId) {
    var data = db();
    var rental = data.rentals.filter(function (item) { return item.id === rentalId; })[0];
    if (!rental) { return; }
    var user = userOf(rental);
    var bank = Store.getBank(rental.bankId);
    var start = Store.getStation(rental.startStationId);
    var end = Store.getStation(rental.endStationId);
    var settings = settingsFor(rental);
    var state = displayStatus(rental);
    var settlement = Store.isOpenStatus(rental.status)
      ? Pricing.calculateSettlement(rental.startAt, Date.now(), settings, false)
      : Pricing.calculateSettlement(rental.startAt, rental.endAt, settings, state === 'lost');
    var actions = [{ label: 'Close', kind: 'ghost' }];
    if (Store.isOpenStatus(rental.status)) {
      actions.push({
        label: 'Mark lost',
        kind: 'danger',
        onClick: function (handle) {
          handle.close();
          confirmLost(rental.id);
        }
      });
    }
    UI.openModal({
      title: 'Rental ' + rental.id,
      subtitle: esc(user ? user.name + ' · ' + user.phone : 'Unknown renter'),
      body:
        '<div class="detail-grid">' +
        '<div><span>Power bank</span><strong>' + esc(bank ? bank.serial : '—') + '</strong></div>' +
        '<div><span>Status</span><strong>' + UI.chip(state) + '</strong></div>' +
        '<div><span>Pickup</span><strong>' + esc(start ? start.name : '—') + '</strong><small>' + esc(UI.dateTime(rental.startAt)) + '</small></div>' +
        '<div><span>Return</span><strong>' + esc(end ? end.name : 'Not returned') + '</strong><small>' + esc(UI.dateTime(rental.endAt)) + '</small></div>' +
        '<div><span>Duration</span><strong>' + UI.duration(settlement.durationMinutes) + '</strong></div>' +
        '<div><span>Rental fee</span><strong>' + UI.money(settlement.fee) + '</strong></div>' +
        '<div><span>Deposit</span><strong>' + UI.money(settlement.deposit) + '</strong></div>' +
        '<div><span>Lost fee</span><strong>' + UI.money(settlement.lostFee) + '</strong></div>' +
        '</div>' +
        '<p class="hint">Terms locked at checkout: ' + settings.graceMinutes + ' free minutes, then ' +
        UI.money(settings.blockPrice) + ' per started ' + settings.blockMinutes + ' minutes, capped at ' +
        UI.money(settings.dailyCap) + ' per day.</p>',
      actions: actions
    });
  }

  function renderRentals(app) {
    UI.setPageTitle('Admin rentals');
    var data = db();
    var now = Date.now();
    var rentals = data.rentals.slice().sort(function (a, b) { return b.startAt - a.startAt; });

    var rows = rentals.map(function (rental) {
      var user = userOf(rental);
      var bank = Store.getBank(rental.bankId);
      var start = Store.getStation(rental.startStationId);
      var end = Store.getStation(rental.endStationId);
      var state = displayStatus(rental);
      var isOpen = Store.isOpenStatus(rental.status);
      var amount = state === 'lost' ? rental.lostFee : state === 'completed' ? rental.fee :
        Pricing.calculateFee(rental.startAt, now, settingsFor(rental)).total;
      var duration = isOpen ? UI.duration((now - rental.startAt) / 60000) : UI.duration(rental.durationMinutes);
      var actions = '';
      if (isOpen) {
        actions += '<button type="button" class="btn danger sm" data-lost="' + esc(rental.id) + '">Mark lost</button>';
        actions += '<button type="button" class="btn ghost sm" data-remind="' + esc(rental.id) + '">Remind</button>';
      } else {
        actions += '<button type="button" class="btn ghost sm" data-detail="' + esc(rental.id) + '">Details</button>';
      }
      var searchText = [rental.id, user ? user.name : '', user ? user.phone : '', bank ? bank.serial : '',
        start ? start.name : '', end ? end.name : '', state].join(' ').toLowerCase();
      return '<tr data-rental-row data-status="' + esc(state) + '" data-search="' + esc(searchText) + '">' +
        '<td><span class="cell-strong">' + esc(rental.id) + '</span><span class="cell-sub">' + esc(UI.dateTime(rental.startAt)) + '</span></td>' +
        '<td><span class="cell-strong">' + esc(user ? user.name : '—') + '</span><span class="cell-sub">' + esc(user ? user.phone : '') + '</span></td>' +
        '<td>' + esc(bank ? bank.serial : '—') + '</td>' +
        '<td><span class="cell-strong">' + esc(start ? start.name : '—') + '</span><span class="cell-sub">' +
        esc(end ? end.name : isOpen ? 'Not returned' : '—') + '</span></td>' +
        '<td>' + duration + '</td>' +
        '<td><strong>' + UI.money(amount) + '</strong>' + (isOpen ? '<span class="cell-sub">accruing</span>' : '') + '</td>' +
        '<td>' + UI.chip(state) + '</td>' +
        '<td><div class="row-actions">' + (actions || '<span class="muted">—</span>') + '</div></td>' +
        '</tr>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Operator · records',
        title: 'Rental records',
        subtitle: 'Search every rental, filter by live status, and resolve overdue or lost power banks.',
        actions: '<a class="btn ghost" href="#/admin">' + UI.icon('dashboard', 15) + ' Dashboard</a>'
      }) +
      '<div class="card">' +
      '<div class="card-head card-head-pad">' +
      '<div><h2 class="card-title">' + rentals.length + ' rentals</h2>' +
      '<p class="muted small">Live status is calculated from the 48 h / 72 h rules.</p></div>' +
      '<span class="chip">' + rentals.filter(function (rental) { return Store.isOpenStatus(rental.status); }).length + ' open</span>' +
      '</div>' +
      '<div class="toolbar-inline">' +
      '<div class="field search-field"><label for="rental-search">Search</label>' +
      '<div class="input-icon">' + UI.icon('search', 16) +
      '<input id="rental-search" type="search" placeholder="Rental, renter, phone, serial, station…" autocomplete="off"></div></div>' +
      '<div class="field"><label for="rental-status">Status</label>' +
      '<select id="rental-status"><option value="all">All statuses</option><option value="active">Active</option>' +
      '<option value="completed">Completed</option><option value="overdue">Overdue</option><option value="lost">Lost</option></select></div>' +
      '<span class="muted small" id="rental-count">' + rentals.length + ' shown</span>' +
      '</div>' +
      '<div class="table-wrap"><table class="table"><thead><tr><th>Rental</th><th>Renter</th><th>Bank</th>' +
      '<th>Stations</th><th>Duration</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="8"><div class="empty">No rentals recorded yet.</div></td></tr>') + '</tbody></table></div>' +
      '</div>';

    var searchInput = document.getElementById('rental-search');
    var statusSelect = document.getElementById('rental-status');
    var countLabel = document.getElementById('rental-count');

    function applyFilters() {
      var queryText = searchInput ? searchInput.value.trim().toLowerCase() : '';
      var status = statusSelect ? statusSelect.value : 'all';
      var rowList = app.querySelectorAll('[data-rental-row]');
      var shown = 0;
      for (var i = 0; i < rowList.length; i += 1) {
        var row = rowList[i];
        var matchesText = !queryText || row.getAttribute('data-search').indexOf(queryText) >= 0;
        var matchesStatus = status === 'all' || row.getAttribute('data-status') === status;
        var show = matchesText && matchesStatus;
        row.hidden = !show;
        if (show) { shown += 1; }
      }
      if (countLabel) { countLabel.textContent = shown + ' shown'; }
    }

    if (searchInput) { searchInput.addEventListener('input', applyFilters); }
    if (statusSelect) { statusSelect.addEventListener('change', applyFilters); }

    var lostButtons = app.querySelectorAll('[data-lost]');
    for (var i = 0; i < lostButtons.length; i += 1) {
      lostButtons[i].addEventListener('click', function () { confirmLost(this.getAttribute('data-lost')); });
    }
    var remindButtons = app.querySelectorAll('[data-remind]');
    for (var j = 0; j < remindButtons.length; j += 1) {
      remindButtons[j].addEventListener('click', function () {
        var rental = Store.getRental(this.getAttribute('data-remind'));
        var user = rental ? userOf(rental) : null;
        UI.toast('Reminder sent to ' + (user ? user.name : 'the renter') + ' (simulated SMS).', 'info', 'Contact renter');
      });
    }
    var detailButtons = app.querySelectorAll('[data-detail]');
    for (var d = 0; d < detailButtons.length; d += 1) {
      detailButtons[d].addEventListener('click', function () { rentalDetail(this.getAttribute('data-detail')); });
    }
  }

  /* -------------------------------------------------------------- settings */

  function updatePreview(form) {
    var preview = document.getElementById('price-preview');
    if (!preview) { return; }
    var settings = {
      graceMinutes: Number(form.querySelector('#setting-grace').value) || 0,
      blockMinutes: Number(form.querySelector('#setting-block').value) || 30,
      blockPrice: Number(form.querySelector('#setting-price').value) || 0,
      dailyCap: Number(form.querySelector('#setting-cap').value) || 0,
      deposit: Number(form.querySelector('#setting-deposit').value) || 0,
      overdueHours: 48,
      lostHours: 72
    };
    if (settings.blockMinutes < 1) { settings.blockMinutes = 1; }
    var base = new Date();
    base.setHours(10, 0, 0, 0);
    var start = base.getTime();
    var samples = [
      { label: settings.graceMinutes + ' min (grace)', minutes: settings.graceMinutes },
      { label: '35 min', minutes: 35 },
      { label: '36 min', minutes: 36 },
      { label: '2 hours', minutes: 120 }
    ];
    preview.innerHTML = samples.map(function (sample) {
      var calc = Pricing.calculateFee(start, start + sample.minutes * Pricing.MINUTE_MS, settings);
      return '<div class="fee-row"><span>' + sample.label + '</span><strong>' + UI.money(calc.total) + '</strong></div>';
    }).join('');
  }

  function renderSettings(app) {
    UI.setPageTitle('Admin settings');
    var data = db();
    var settings = data.settings;
    var stats = {
      stations: data.stations.length,
      banks: data.powerBanks.length,
      rentals: data.rentals.length,
      users: data.users.length
    };

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Operator · configuration',
        title: 'Settings & pricing',
        subtitle: 'The pricing engine reads these values for every new rental. Existing rentals keep the terms locked at checkout.',
        actions: '<a class="btn ghost" href="#/admin">' + UI.icon('dashboard', 15) + ' Dashboard</a>'
      }) +
      '<div class="settings-grid">' +
      '<section class="card card-pad">' +
      '<h2 class="card-title">Pricing rules</h2>' +
      '<p class="muted small">Changes apply to future rentals only. The rules live in <code>js/pricing.js</code>.</p>' +
      '<form id="settings-form" novalidate>' +
      '<div class="form-grid-2">' +
      '<div class="field"><label for="setting-grace">Grace period (minutes)</label>' +
      '<input id="setting-grace" type="number" min="0" max="120" step="1" value="' + settings.graceMinutes + '"></div>' +
      '<div class="field"><label for="setting-block">Block length (minutes)</label>' +
      '<input id="setting-block" type="number" min="1" max="240" step="1" value="' + settings.blockMinutes + '"></div>' +
      '<div class="field"><label for="setting-price">Price per block (¥)</label>' +
      '<input id="setting-price" type="number" min="0.1" max="50" step="0.1" value="' + settings.blockPrice + '"></div>' +
      '<div class="field"><label for="setting-cap">Daily cap (¥)</label>' +
      '<input id="setting-cap" type="number" min="1" max="500" step="1" value="' + settings.dailyCap + '"></div>' +
      '<div class="field"><label for="setting-deposit">Deposit (¥)</label>' +
      '<input id="setting-deposit" type="number" min="0" max="500" step="1" value="' + settings.deposit + '"></div>' +
      '<div class="field"><label>Overdue / lost</label>' +
      '<input type="text" value="48 h / 72 h" disabled aria-label="Overdue and lost thresholds (fixed in this prototype)"></div>' +
      '</div>' +
      '<div class="form-error" id="settings-error" role="alert" hidden></div>' +
      '<div class="row gap">' +
      '<button type="submit" class="btn primary">' + UI.icon('check', 15) + ' Save pricing</button>' +
      '<button type="reset" class="btn ghost">Reset fields</button>' +
      '</div>' +
      '</form>' +
      '</section>' +
      '<section class="card card-pad">' +
      '<h2 class="card-title">Live preview</h2>' +
      '<p class="muted small">Example fees with the values currently in the form.</p>' +
      '<div class="fee-list" id="price-preview"></div>' +
      '<div class="notice notice-info compact"><span class="notice-icon">' + UI.icon('info', 18) + '</span>' +
      '<div><p>Rentals spanning midnight are split at local midnight and each day is capped separately.</p></div></div>' +
      '</section>' +
      '</div>' +
      '<div class="settings-grid">' +
      '<section class="card card-pad">' +
      '<h2 class="card-title">Data snapshot</h2>' +
      '<div class="mini-stats">' +
      '<div><strong>' + stats.stations + '</strong><span>stations</span></div>' +
      '<div><strong>' + stats.banks + '</strong><span>power banks</span></div>' +
      '<div><strong>' + stats.rentals + '</strong><span>rentals</span></div>' +
      '<div><strong>' + stats.users + '</strong><span>renters</span></div>' +
      '</div>' +
      '<p class="hint">Stored locally in <code>localStorage["pbrental.v1"]</code>. Nothing leaves this browser.</p>' +
      '</section>' +
      '<section class="card card-pad danger-zone">' +
      '<h2 class="card-title">Reset demo data</h2>' +
      '<p class="muted small">Restore the deterministic seed: 6 stations, 2 active rentals, 1 overdue, 1 lost case and full history. You will be signed out.</p>' +
      '<button type="button" class="btn danger" id="reset-demo">' + UI.icon('refresh', 15) + ' Reset demo data</button>' +
      '</section>' +
      '</div>';

    var form = document.getElementById('settings-form');
    var errorBox = document.getElementById('settings-error');

    function showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = !message;
    }

    form.addEventListener('input', function () { updatePreview(form); });
    updatePreview(form);

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var grace = Number(document.getElementById('setting-grace').value);
      var block = Number(document.getElementById('setting-block').value);
      var price = Number(document.getElementById('setting-price').value);
      var cap = Number(document.getElementById('setting-cap').value);
      var deposit = Number(document.getElementById('setting-deposit').value);

      if (!isFinite(grace) || grace < 0 || grace > 120 || Math.round(grace) !== grace) {
        showError('Grace period must be a whole number of minutes between 0 and 120.');
        return;
      }
      if (!isFinite(block) || block < 1 || block > 240 || Math.round(block) !== block) {
        showError('Block length must be a whole number of minutes between 1 and 240.');
        return;
      }
      if (!isFinite(price) || price < 0.1 || price > 50) {
        showError('Block price must be between ¥0.10 and ¥50.00.');
        return;
      }
      if (!isFinite(cap) || cap < price || cap > 500) {
        showError('The daily cap must be at least the block price and no more than ¥500.00.');
        return;
      }
      if (!isFinite(deposit) || deposit < 0 || deposit > 500) {
        showError('Deposit must be between ¥0.00 and ¥500.00.');
        return;
      }

      var live = db();
      live.settings.graceMinutes = grace;
      live.settings.blockMinutes = block;
      live.settings.blockPrice = Pricing.round2(price);
      live.settings.dailyCap = Pricing.round2(cap);
      live.settings.deposit = Pricing.round2(deposit);
      Store.save(live);
      showError('');
      UI.toast('Pricing saved. New rentals use the new rates; open rentals keep their locked terms.', 'ok', 'Settings updated');
      App.rerender();
    });

    form.addEventListener('reset', function () {
      setTimeout(function () { updatePreview(form); }, 0);
    });

    document.getElementById('reset-demo').addEventListener('click', function () {
      UI.confirm({
        title: 'Reset all demo data?',
        message: 'This restores the seed data and signs you out. Any rentals or top-ups made in this session are lost.',
        confirmLabel: 'Reset demo data',
        danger: true
      }).then(function (confirmed) {
        if (!confirmed) { return; }
        Store.reset();
        Store.signOut();
        UI.toast('Demo data restored to the original seed. Please sign in again.', 'ok', 'Reset complete');
        UI.go('#/login');
      });
    });
  }

  /* ----------------------------------------------------------------- mount */

  Admin.mount = function (app, path, query) {
    if (path === '/admin') {
      renderDashboard(app);
    } else if (path === '/admin/stations') {
      renderStations(app);
    } else if (path === '/admin/banks') {
      renderBanks(app, query);
    } else if (path === '/admin/rentals') {
      renderRentals(app);
    } else if (path === '/admin/settings') {
      renderSettings(app);
    } else {
      UI.setPageTitle('Admin page not found');
      app.innerHTML = UI.pageHead({
        eyebrow: 'Operator console',
        title: 'Admin page not found',
        subtitle: 'That operator route does not exist.',
        actions: '<a class="btn primary" href="#/admin">Open dashboard</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'dashboard',
        title: 'Nothing at this admin route',
        message: 'Use the operator navigation to reach the dashboard, stations, inventory, rentals or settings.',
        action: '<a class="btn" href="#/admin">Back to dashboard</a>'
      }) + '</div>';
    }
  };

  global.Admin = Admin;
})(typeof window !== 'undefined' ? window : globalThis);
