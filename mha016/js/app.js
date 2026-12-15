/* ==========================================================================
   PBRental — customer application (hash router + renter flows)
   Routes: #/login #/stations #/scan #/session #/return #/receipt
           #/history #/wallet  (admin routes are handled by admin.js)
   ========================================================================== */

(function (global) {
  'use strict';

  var esc = UI.esc;
  var App = {};

  var sessionTimer = null;
  var stationsSearch = '';
  var stationsSort = 'distance';
  var scanState = { stationId: null, scanned: false };

  var STATION_SHORT_NAMES = {
    'Green Lake Park North Gate': 'Green Lake',
    'Kunming University Town Library': 'Uni Town',
    'Wanda Plaza 3F Food Court': 'Wanda Plaza',
    'South Railway Station B1': 'South Station',
    'Yunnan University Donglu Campus Canteen': 'YNU Canteen',
    'Tongde Plaza Metro Exit C': 'Tongde Plaza'
  };

  function $(selector) {
    return document.querySelector(selector);
  }

  function db() {
    return Store.get();
  }

  function currentUser() {
    return Store.currentUser();
  }

  function activeRentalFor(userId) {
    return Store.openRentalFor(userId);
  }

  function settingsFor(rental) {
    return Pricing.normalizeSettings(rental && rental.settingsSnapshot ? rental.settingsSnapshot : db().settings);
  }

  function stationName(stationId) {
    var station = Store.getStation(stationId);
    return station ? station.name : 'Unknown station';
  }

  function batteryNow(startBattery, elapsedMs) {
    var minutes = Math.max(0, Number(elapsedMs) || 0) / 60000;
    var drop = Math.floor(minutes / 6);
    return Math.max(0, Math.round(Number(startBattery) - drop));
  }

  function shortStationName(name) {
    return STATION_SHORT_NAMES[name] || String(name || '').split(' ').slice(0, 2).join(' ');
  }

  function addTopUp(userId, amount) {
    var data = db();
    var user = data.users.filter(function (item) { return item.id === userId; })[0];
    if (!user) { return null; }
    user.wallet = Pricing.round2(user.wallet + amount);
    var payment = Store.addPayment({
      userId: user.id,
      type: 'topup',
      amount: amount,
      status: 'approved',
      at: Date.now(),
      method: 'wallet'
    });
    Store.save(data);
    return payment;
  }

  /* ------------------------------------------------------------- chrome/nav */

  function navFor(path) {
    if (path.indexOf('/admin') === 0) {
      return path === '/admin' ? '/admin' : path.replace(/\?.*$/, '');
    }
    if (path === '/scan' || path === '/stations') { return '/stations'; }
    if (path === '/receipt') { return '/history'; }
    if (path === '/session') { return '/session'; }
    if (path === '/return') { return '/return'; }
    if (path === '/history') { return '/history'; }
    if (path === '/wallet') { return '/wallet'; }
    return '';
  }

  function paintChrome(path, user) {
    var isAuth = path === '/login';
    var isAdmin = path.indexOf('/admin') === 0;
    document.body.classList.toggle('is-auth', isAuth);
    document.body.classList.toggle('is-admin', isAdmin);

    var chip = $('#user-chip');
    var signout = $('#signout');
    var adminLink = $('#admin-shortcut');

    if (user) {
      if (chip) {
        chip.hidden = false;
        chip.innerHTML =
          '<span class="avatar">' + esc(UI.initials(user.name)) + '</span>' +
          '<span class="user-meta"><strong>' + esc(user.name) + '</strong>' +
          '<small>' + esc(user.phone) + '</small></span>';
      }
      if (signout) { signout.hidden = false; }
      if (adminLink) { adminLink.hidden = false; }
    } else {
      if (chip) {
        chip.hidden = true;
        chip.innerHTML = '';
      }
      if (signout) { signout.hidden = true; }
      if (adminLink) { adminLink.hidden = true; }
    }

    var active = navFor(path);
    var links = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < links.length; i += 1) {
      var link = links[i];
      var on = link.getAttribute('data-nav') === active;
      link.classList.toggle('active', on);
      if (on) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  /* ------------------------------------------------------------------ login */

  function renderLogin(app) {
    UI.setPageTitle('Sign in');
    app.innerHTML =
      '<div class="auth-wrap">' +
      '<section class="auth-hero">' +
      '<div class="auth-hero-top">' +
      '<span class="hero-kicker">Yunnan University · Software Engineering 2026</span>' +
      '<h2>Power banks,<br>wherever you are.</h2>' +
      '<p class="hero-lead">Find a station around Kunming, scan the code, and keep your phone alive. Return it anywhere with a free slot — pay only for the time you used.</p>' +
      '<ul class="auth-points">' +
      '<li>' + UI.icon('pin', 18) + '<span><strong>6 live stations</strong> across Wuhua, Chenggong and Guandu</span></li>' +
      '<li>' + UI.icon('clock', 18) + '<span><strong>5 free minutes</strong>, then ¥1.50 per started 30 minutes</span></li>' +
      '<li>' + UI.icon('wallet', 18) + '<span><strong>Hold &amp; release</strong> ¥99.00 deposit on return</span></li>' +
      '</ul>' +
      '</div>' +
      '<div class="auth-hero-foot">' +
      '<div class="hero-stat"><strong>6</strong><span>stations online</span></div>' +
      '<div class="hero-stat"><strong>¥1.50</strong><span>per 30 min</span></div>' +
      '<div class="hero-stat"><strong>48h</strong><span>before overdue</span></div>' +
      '</div>' +
      '</section>' +
      '<section class="card auth-card">' +
      '<div class="auth-brand">' +
      '<span class="brand-mark">' + boltSvg() + '</span>' +
      '<div><strong>PBRental</strong><span>Renter sign in</span></div>' +
      '</div>' +
      '<h1>Welcome back</h1>' +
      '<p class="muted auth-sub">Sign in with your phone number to rent or return a power bank.</p>' +
      '<form id="login-form" novalidate>' +
      '<div class="field">' +
      '<label for="login-phone">Phone number</label>' +
      '<input id="login-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="13800138016" aria-describedby="login-error">' +
      '</div>' +
      '<div class="field">' +
      '<label for="login-password">Password</label>' +
      '<input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="••••••" aria-describedby="login-error">' +
      '</div>' +
      '<div class="form-error" id="login-error" role="alert" hidden></div>' +
      '<button class="btn primary btn-block" type="submit">Sign in</button>' +
      '<button class="btn ghost btn-block" type="button" id="demo-fill">Use demo account</button>' +
      '</form>' +
      '<div class="auth-foot">New to PBRental? <button type="button" class="link-btn" id="register-link">Create an account</button></div>' +
      '<div class="demo-credentials"><span>Demo</span><code>13800138016</code><code>123456</code></div>' +
      '</section>' +
      '</div>';

    var form = $('#login-form');
    var errorBox = $('#login-error');

    function showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = !message;
    }

    $('#demo-fill').addEventListener('click', function () {
      $('#login-phone').value = '13800138016';
      $('#login-password').value = '123456';
      showError('');
      UI.toast('Demo credentials filled in. Press “Sign in” to continue.', 'info', 'Demo account');
    });

    $('#register-link').addEventListener('click', openRegister);

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var phone = $('#login-phone').value.trim();
      var password = $('#login-password').value;
      if (!phone) {
        showError('Please enter your phone number.');
        $('#login-phone').focus();
        return;
      }
      if (!password) {
        showError('Please enter your password.');
        $('#login-password').focus();
        return;
      }
      var found = Store.getUserByPhone(phone);
      if (!found || found.password !== password) {
        showError('Phone number or password is incorrect. Try the demo account below.');
        return;
      }
      showError('');
      Store.signIn(found.id);
      UI.toast('Welcome back, ' + found.name + '. Your wallet is ready.', 'ok', 'Signed in');
      UI.go('#/stations');
    });
  }

  function openRegister() {
    var handle = UI.openModal({
      title: 'Create a renter account',
      subtitle: 'New accounts start with a simulated wallet balance of ¥200.00.',
      body:
        '<form id="register-form" novalidate>' +
        '<div class="field"><label for="reg-name">Full name</label><input id="reg-name" name="name" autocomplete="name" placeholder="e.g. ALEX CHEN"></div>' +
        '<div class="field"><label for="reg-phone">Phone number</label><input id="reg-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="11-digit mobile number"></div>' +
        '<div class="field"><label for="reg-password">Password</label><input id="reg-password" name="password" type="password" autocomplete="new-password" placeholder="At least 6 characters"></div>' +
        '<div class="field"><label for="reg-confirm">Confirm password</label><input id="reg-confirm" name="confirm" type="password" autocomplete="new-password" placeholder="Repeat password"></div>' +
        '<div class="form-error" id="register-error" role="alert" hidden></div>' +
        '<button class="btn primary btn-block" type="submit">Create account &amp; sign in</button>' +
        '</form>',
      actions: [{ label: 'Cancel', kind: 'ghost' }]
    });

    var form = handle.el.querySelector('#register-form');
    var errorBox = handle.el.querySelector('#register-error');

    function showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = !message;
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = handle.el.querySelector('#reg-name').value.trim();
      var phone = handle.el.querySelector('#reg-phone').value.trim();
      var password = handle.el.querySelector('#reg-password').value;
      var confirm = handle.el.querySelector('#reg-confirm').value;

      if (name.length < 2) {
        showError('Please enter your full name.');
        return;
      }
      if (!/^1\d{10}$/.test(phone)) {
        showError('Enter a valid 11-digit Chinese mobile number (starts with 1).');
        return;
      }
      if (Store.getUserByPhone(phone)) {
        showError('An account with this phone number already exists.');
        return;
      }
      if (password.length < 6) {
        showError('The password must be at least 6 characters long.');
        return;
      }
      if (password !== confirm) {
        showError('The two passwords do not match.');
        return;
      }

      var data = db();
      var userId = Store.nextId('U-', data.users);
      data.users.push({
        id: userId,
        name: name.toUpperCase(),
        phone: phone,
        password: password,
        wallet: 200,
        joinedAt: Date.now()
      });
      Store.addPayment({
        userId: userId,
        type: 'topup',
        amount: 200,
        status: 'approved',
        at: Date.now()
      });
      Store.save(data);
      Store.signIn(userId);
      handle.close();
      UI.toast('Account created. ¥200.00 has been added to your simulated wallet.', 'ok', 'Welcome to PBRental');
      UI.go('#/stations');
    });
  }

  /* --------------------------------------------------------------- stations */

  function banksAtStation(stationId) {
    return db().powerBanks.filter(function (bank) {
      return bank.stationId === stationId && bank.status === 'available';
    });
  }

  function renderStations(app, user) {
    UI.setPageTitle('Stations');
    var data = db();
    var stations = data.stations.slice();

    stations.sort(function (a, b) {
      if (stationsSort === 'availability') {
        var countA = banksAtStation(a.id).filter(function (bank) {
          return Pricing.bankAvailability(bank).ok;
        }).length;
        var countB = banksAtStation(b.id).filter(function (bank) {
          return Pricing.bankAvailability(bank).ok;
        }).length;
        if (countB !== countA) { return countB - countA; }
        return a.distanceKm - b.distanceKm;
      }
      return a.distanceKm - b.distanceKm;
    });

    var availableStations = stations.filter(function (station) { return station.status === 'open'; }).length;
    var wallet = data.users.filter(function (item) { return item.id === user.id; })[0];

    var pins = stations.map(function (station) {
      var left = Math.max(6, Math.min(94, station.x));
      var top = Math.max(10, Math.min(90, station.y));
      return '<a class="map-pin" href="#/scan?station=' + esc(station.id) + '" style="left:' + left + '%;top:' + top + '%" ' +
        'aria-label="Open the scanner at ' + esc(station.name) + '" title="' + esc(station.name) + '">' +
        '<span class="pin-pulse"></span><span class="pin-dot">' + UI.icon('pin', 14) + '</span>' +
        '<span class="pin-label">' + esc(shortStationName(station.name)) + '</span></a>';
    }).join('');

    var cards = stations.map(function (station) {
      var banks = banksAtStation(station.id);
      var dispensable = banks.filter(function (bank) { return Pricing.bankAvailability(bank).ok; });
      var free = Store.freeSlots(station);
      var total = station.slots.length;
      var occupied = total - free;
      var occupancy = total ? Math.round((occupied / total) * 100) : 0;
      var sortedBanks = banks.slice().sort(function (a, b) { return b.battery - a.battery; });
      var shown = sortedBanks.slice(0, 4);
      var bankChips = shown.map(function (bank) {
        return '<span class="bank-pill" title="' + esc(bank.serial) + ' · ' + bank.battery + '% battery">' +
          UI.icon('battery', 13) + '<span>' + bank.battery + '%</span></span>';
      }).join('');
      if (sortedBanks.length > shown.length) {
        bankChips += '<span class="bank-pill more">+' + (sortedBanks.length - shown.length) + '</span>';
      }
      if (!bankChips) {
        bankChips = '<span class="muted small">No power banks in this cabinet</span>';
      }

      var action;
      if (station.status !== 'open') {
        action = '<button class="btn sm" type="button" disabled>Station closed</button>';
      } else if (!dispensable.length) {
        action = '<button class="btn sm" type="button" disabled>No banks ready</button>';
      } else {
        action = '<a class="btn primary sm" href="#/scan?station=' + esc(station.id) + '">' +
          UI.icon('scan', 15) + ' Scan &amp; rent</a>';
      }

      var searchText = (station.name + ' ' + station.address + ' ' + station.id).toLowerCase();

      return '<article class="card station-card" data-search="' + esc(searchText) + '">' +
        '<div class="station-card-top">' +
        '<div><h3 class="station-name">' + esc(station.name) + '</h3>' +
        '<p class="station-address">' + UI.icon('pin', 13) + '<span>' + esc(station.address) + '</span></p></div>' +
        UI.chip(station.status) +
        '</div>' +
        '<div class="station-meta">' +
        '<span class="meta-item">' + station.distanceKm.toFixed(1) + ' km away</span>' +
        '<span class="meta-item">' + free + ' of ' + total + ' slots free</span>' +
        (free === 0 ? '<span class="chip warn">Full</span>' : '') +
        '</div>' +
        '<div class="slot-bar" role="img" aria-label="' + occupied + ' of ' + total + ' slots occupied">' +
        '<span class="slot-fill" style="width:' + occupancy + '%"></span></div>' +
        '<div class="station-banks">' +
        '<span class="mini-label">Charged banks</span>' +
        '<div class="bank-chips">' + bankChips + '</div>' +
        '</div>' +
        '<div class="station-card-foot">' +
        '<span class="muted small">' + dispensable.length + ' ready to rent</span>' +
        action +
        '</div>' +
        '</article>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Renter · Kunming',
        title: 'Choose a station',
        subtitle: 'Six stations across the city. Tap a pin on the map or pick a card to open the simulated QR scanner.',
        actions: '<a class="btn ghost" href="#/wallet">' + UI.icon('wallet', 16) + ' Wallet · ' +
          UI.money(Pricing.availableBalance(wallet ? wallet.wallet : 0, Store.heldDeposit(user.id))) + ' available</a>'
      }) +
      '<div class="stations-layout">' +
      '<div class="card map-card">' +
      '<div class="map-canvas" role="group" aria-label="Stylised map of Kunming with six PBRental station pins">' +
      '<div class="map-grid" aria-hidden="true"></div>' +
      '<div class="map-road road-a" aria-hidden="true"></div>' +
      '<div class="map-road road-b" aria-hidden="true"></div>' +
      '<div class="map-road road-c" aria-hidden="true"></div>' +
      '<div class="map-park" aria-hidden="true"></div>' +
      '<div class="map-lake" aria-hidden="true"></div>' +
      '<span class="map-caption caption-north">Wuhua</span>' +
      '<span class="map-caption caption-east">Chenggong</span>' +
      '<span class="map-caption caption-south">Guandu</span>' +
      pins +
      '</div>' +
      '<div class="map-foot">' +
      '<div><strong>Kunming network</strong><span>' + availableStations + ' stations open · 6 seeded locations</span></div>' +
      '<span class="chip ok">Live demo map</span>' +
      '</div>' +
      '</div>' +
      '<div class="stations-panel">' +
      '<div class="card toolbar-card">' +
      '<div class="field search-field">' +
      '<label for="station-search">Search stations</label>' +
      '<div class="input-icon">' + UI.icon('search', 16) +
      '<input id="station-search" type="search" placeholder="Name, address or station id…" value="' + esc(stationsSearch) + '" autocomplete="off">' +
      '</div>' +
      '</div>' +
      '<div class="field sort-field">' +
      '<label for="station-sort">Sort by</label>' +
      '<select id="station-sort">' +
      '<option value="distance"' + (stationsSort === 'distance' ? ' selected' : '') + '>Nearest first</option>' +
      '<option value="availability"' + (stationsSort === 'availability' ? ' selected' : '') + '>Most banks available</option>' +
      '</select>' +
      '</div>' +
      '</div>' +
      '<div class="results-line"><span id="station-count">Showing ' + stations.length + ' stations</span>' +
      '<span class="muted small">Prices: ¥1.50 / 30 min after 5 free minutes</span></div>' +
      '<div class="station-grid" id="station-grid">' + cards + '</div>' +
      '<div class="card" id="station-empty" hidden>' +
      UI.empty({
        icon: 'search',
        title: 'No station matches that search',
        message: 'Try a station name, a district or a station id such as ST-03.'
      }) +
      '</div>' +
      '</div>' +
      '</div>';

    var searchInput = $('#station-search');
    var grid = $('#station-grid');
    var emptyState = $('#station-empty');
    var countLabel = $('#station-count');

    function filterCards() {
      var query = stationsSearch.trim().toLowerCase();
      var visible = 0;
      var cardsInGrid = grid.querySelectorAll('.station-card');
      for (var i = 0; i < cardsInGrid.length; i += 1) {
        var card = cardsInGrid[i];
        var show = !query || card.getAttribute('data-search').indexOf(query) >= 0;
        card.hidden = !show;
        if (show) { visible += 1; }
      }
      emptyState.hidden = visible > 0;
      countLabel.textContent = 'Showing ' + visible + ' of ' + stations.length + ' stations';
    }

    searchInput.addEventListener('input', function () {
      stationsSearch = searchInput.value;
      filterCards();
    });

    $('#station-sort').addEventListener('change', function () {
      stationsSort = this.value;
      App.rerender();
    });

    filterCards();
  }

  /* ------------------------------------------------------------------- scan */

  function hash32(text, salt) {
    var hash = 2166136261 ^ (salt >>> 0);
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0x5bd1e995);
    hash ^= hash >>> 15;
    return hash >>> 0;
  }

  function qrPattern(seed) {
    var size = 21;
    var cells = [];
    var finders = [[0, 0], [0, 14], [14, 0]];

    function finderValue(localRow, localCol) {
      if (localRow === 0 || localRow === 6 || localCol === 0 || localCol === 6) { return true; }
      if (localRow >= 2 && localRow <= 4 && localCol >= 2 && localCol <= 4) { return true; }
      return false;
    }

    for (var row = 0; row < size; row += 1) {
      for (var col = 0; col < size; col += 1) {
        var on = false;
        var matchedFinder = false;
        for (var f = 0; f < finders.length; f += 1) {
          var fr = finders[f][0];
          var fc = finders[f][1];
          if (row >= fr && row < fr + 7 && col >= fc && col < fc + 7) {
            matchedFinder = true;
            on = finderValue(row - fr, col - fc);
            break;
          }
        }
        if (!matchedFinder) {
          if (row === 6 || col === 6) {
            on = (row + col) % 2 === 0;
          } else {
            on = (hash32(seed, row * 31 + col) & 3) !== 0;
          }
        }
        cells.push('<span class="' + (on ? 'on' : '') + '"></span>');
      }
    }
    return '<div class="qr" role="img" aria-label="Simulated QR code for this station">' + cells.join('') + '</div>';
  }

  function renderScan(app, user, query) {
    var station = query.station ? Store.getStation(query.station) : null;
    UI.setPageTitle(station ? 'Scan · ' + station.name : 'Scan');

    if (!station) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Scan & rent',
        title: 'Choose a station first',
        subtitle: 'Scanning works per station. Pick a station from the map to generate its QR code.',
        actions: '<a class="btn primary" href="#/stations">Browse stations</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'qr',
        title: 'No station selected',
        message: 'Open the stations page and choose a station to simulate a QR scan.',
        action: '<a class="btn primary" href="#/stations">Go to stations</a>'
      }) + '</div>';
      return;
    }

    if (scanState.stationId !== station.id) {
      scanState = { stationId: station.id, scanned: false };
    }

    var active = activeRentalFor(user.id);
    if (active) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Scan & rent',
        title: 'One rental at a time',
        subtitle: 'You already have an open rental. Return that power bank before renting another.',
        actions: '<a class="btn ghost" href="#/stations">Back to stations</a>'
      }) +
        '<div class="card card-pad">' +
        '<div class="notice notice-warn"><span class="notice-icon">' + UI.icon('alert', 20) + '</span>' +
        '<div><strong>Rental ' + esc(active.id) + ' is still open</strong>' +
        '<p>Started ' + esc(UI.dateTime(active.startAt)) + ' at ' + esc(stationName(active.startStationId)) +
        '. A renter can hold only one power bank at a time.</p></div></div>' +
        '<div class="row gap">' +
        '<a class="btn primary" href="#/session">Open active session</a>' +
        '<a class="btn ghost" href="#/return">Return power bank</a>' +
        '</div></div>';
      return;
    }

    var data = db();
    var cabinet = data.powerBanks.filter(function (bank) {
      return bank.stationId === station.id && (bank.status === 'available' || bank.status === 'maintenance');
    }).sort(function (a, b) {
      var aOk = Pricing.bankAvailability(a).ok ? 0 : 1;
      var bOk = Pricing.bankAvailability(b).ok ? 0 : 1;
      if (aOk !== bOk) { return aOk - bOk; }
      return b.battery - a.battery;
    });

    var anyEligible = station.status === 'open' && cabinet.some(function (bank) {
      return Pricing.bankAvailability(bank).ok;
    });
    var deposit = data.settings.deposit;
    var free = Store.freeSlots(station);
    var wallet = data.users.filter(function (item) { return item.id === user.id; })[0];
    var held = Store.heldDeposit(user.id);

    var bankOptions = cabinet.map(function (bank) {
      var availability = Pricing.bankAvailability(bank);
      var checked = availability.ok && !cabinet.some(function (other, index) {
        return other.id !== bank.id && cabinet.indexOf(other) < cabinet.indexOf(bank) && Pricing.bankAvailability(other).ok;
      });
      return '<label class="bank-option' + (availability.ok ? '' : ' is-disabled') + '">' +
        '<input type="radio" name="bank" value="' + esc(bank.id) + '"' +
        (checked ? ' checked' : '') + (availability.ok ? '' : ' disabled') + '>' +
        '<span class="bank-option-main">' +
        '<strong>' + esc(bank.serial) + '</strong>' +
        '<small>' + (availability.ok ? 'Ready to dispense' : esc(availability.reason)) + '</small>' +
        '</span>' +
        UI.battery(bank.battery) +
        UI.chip(bank.status, availability.ok ? 'Ready' : 'Unavailable') +
        '</label>';
    }).join('');

    if (!bankOptions) {
      bankOptions = UI.empty({
        icon: 'banks',
        title: 'No power banks in this cabinet',
        message: 'Every bank here is out with a renter. Try another station.',
        action: '<a class="btn primary" href="#/stations">Find another station</a>'
      });
    }

    var results;
    if (!scanState.scanned) {
      results =
        '<div class="card card-pad scan-wait">' +
        '<div class="scan-wait-icon">' + UI.icon('qr', 30) + '</div>' +
        '<h2>Scan the station code</h2>' +
        '<p>The prototype has no camera access. Press the button below to simulate a successful scan of the QR code on this cabinet.</p>' +
        '<ul class="plain-list">' +
        '<li>' + UI.icon('check', 15) + ' The scan opens the cabinet’s bank list</li>' +
        '<li>' + UI.icon('check', 15) + ' Pick a charged bank and confirm the rental</li>' +
        '<li>' + UI.icon('check', 15) + ' A ¥' + deposit.toFixed(2) + ' deposit is held while you rent</li>' +
        '</ul>' +
        '<div class="scan-wait-meta">' +
        '<span>' + UI.icon('banks', 15) + ' ' + cabinet.length + ' banks in cabinet</span>' +
        '<span>' + UI.icon('pin', 15) + ' ' + free + ' free return slots</span>' +
        '</div>' +
        '</div>';
    } else {
      results =
        '<div class="card">' +
        '<div class="card-head card-head-pad">' +
        '<div><h2 class="card-title">Choose a power bank</h2>' +
        '<p class="muted small">The cabinet is open. Select one charged bank and confirm.</p></div>' +
        UI.chip('open', 'Scan successful') +
        '</div>' +
        '<form id="rent-form" class="card-pad" novalidate>' +
        '<div class="bank-options">' + bankOptions + '</div>' +
        '<div class="form-error" id="rent-error" role="alert" hidden></div>' +
        '<div class="deposit-note"><span>' + UI.icon('lock', 16) + '</span>' +
        '<p>The ¥' + deposit.toFixed(2) + ' deposit is authorised, not spent. It is released automatically when you return the power bank.</p></div>' +
        '<button class="btn primary btn-block" type="submit"' + (anyEligible ? '' : ' disabled') + '>' +
        UI.icon('banks', 16) + (anyEligible ? 'Confirm &amp; dispense · hold ¥' + deposit.toFixed(2) : 'No bank available') +
        '</button>' +
        '</form>' +
        '</div>';
    }

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Scan & rent',
        title: station.name,
        subtitle: esc(station.address) + ' · ' + station.distanceKm.toFixed(1) + ' km from you · ' + free + ' free return slots',
        actions: '<a class="btn ghost" href="#/stations">' + UI.icon('return', 15) + ' Change station</a>'
      }) +
      '<div class="scan-grid">' +
      '<div class="card card-pad qr-card">' +
      '<div class="card-head">' +
      '<div><h2 class="card-title">Station QR</h2><p class="muted small">Simulated scanner · ' + esc(station.id) + '</p></div>' +
      UI.chip(station.status) +
      '</div>' +
      '<div class="qr-shell">' +
      qrPattern(station.id + '|' + station.name) +
      '<div class="qr-logo">' + boltSvg() + '</div>' +
      (scanState.scanned ? '<div class="qr-scanned">' + UI.icon('check', 22) + '</div>' : '<div class="qr-line" aria-hidden="true"></div>') +
      '</div>' +
      '<button type="button" class="btn ' + (scanState.scanned ? 'ghost' : 'primary') + ' btn-block" id="simulate-scan"' +
      (station.status !== 'open' ? ' disabled' : '') + '>' +
      (scanState.scanned ? 'Scan again' : UI.icon('scan', 16) + ' Simulate successful scan') + '</button>' +
      '<p class="demo-note">Demo tool: the camera and the QR scanner are emulated; no camera permission is requested.</p>' +
      '<div class="qr-meta">' +
      '<div><span>Return slots</span><strong>' + free + ' free</strong></div>' +
      '<div><span>Banks in cabinet</span><strong>' + cabinet.length + '</strong></div>' +
      '<div><span>Your wallet</span><strong>' + UI.money(Pricing.availableBalance(wallet ? wallet.wallet : 0, held)) + '</strong></div>' +
      '</div>' +
      '</div>' +
      '<div class="stack" id="scan-results">' + results + '</div>' +
      '</div>';

    $('#simulate-scan').addEventListener('click', function () {
      if (station.status !== 'open') {
        UI.toast('This station is closed. Choose an open station to rent.', 'warn', 'Station closed');
        return;
      }
      scanState.scanned = !scanState.scanned;
      App.rerender();
    });

    var rentForm = $('#rent-form');
    if (!rentForm) { return; }

    rentForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var errorBox = $('#rent-error');
      var selected = rentForm.querySelector('input[name="bank"]:checked');
      var live = db();
      var me = live.users.filter(function (item) { return item.id === user.id; })[0];
      var open = Store.openRentalFor(me.id);
      var startCheck = Pricing.canStartRental(open);
      if (!startCheck.ok) {
        UI.toast(startCheck.reason, 'warn', 'Rental already active');
        return;
      }
      if (!selected) {
        errorBox.textContent = 'Select a power bank first.';
        errorBox.hidden = false;
        return;
      }
      var bank = live.powerBanks.filter(function (item) { return item.id === selected.value; })[0];
      var availability = Pricing.bankAvailability(bank);
      if (!availability.ok) {
        errorBox.textContent = availability.reason;
        errorBox.hidden = false;
        return;
      }
      var stationLive = live.stations.filter(function (item) { return item.id === station.id; })[0];
      if (!stationLive || stationLive.status !== 'open') {
        errorBox.textContent = 'This station is closed. Choose another station to rent from.';
        errorBox.hidden = false;
        return;
      }
      var heldNow = Store.heldDeposit(me.id);
      var availableNow = Pricing.availableBalance(me.wallet, heldNow);
      var depositCheck = Pricing.canHoldDeposit(availableNow, live.settings.deposit);
      if (!depositCheck.ok) {
        errorBox.textContent = depositCheck.reason;
        errorBox.hidden = false;
        showDepositHelp(depositCheck.reason);
        return;
      }

      var startAt = Date.now();
      var rental = {
        id: Store.nextId('R-', live.rentals),
        userId: me.id,
        bankId: bank.id,
        startStationId: stationLive.id,
        endStationId: null,
        startAt: startAt,
        endAt: null,
        status: 'active',
        durationMinutes: null,
        fee: 0,
        blocks: 0,
        deposit: live.settings.deposit,
        depositRefunded: false,
        lostFee: 0,
        settingsSnapshot: JSON.parse(JSON.stringify(live.settings)),
        walletAfter: null,
        paymentId: null
      };

      var slot = stationLive.slots.filter(function (item) { return item.bankId === bank.id; })[0];
      if (slot) { slot.bankId = null; }
      bank.status = 'rented';
      bank.stationId = stationLive.id;
      bank.slotId = null;
      bank.rentalId = rental.id;
      live.rentals.push(rental);
      Store.addPayment({
        userId: me.id,
        rentalId: rental.id,
        type: 'deposit',
        amount: rental.deposit,
        status: 'authorized',
        at: startAt
      });
      Store.save(live);

      UI.toast('Power bank ' + bank.serial + ' dispensed. Your timer has started.', 'ok', 'Rental started');
      UI.go('#/session');
    });
  }

  function showDepositHelp(reason) {
    UI.openModal({
      title: 'Deposit cannot be authorised',
      subtitle: 'The simulated wallet does not have enough available balance.',
      body: '<p class="muted">' + esc(reason) + '</p>' +
        '<p class="muted">Top up your wallet by ¥100.00 and try again. Deposits are released when the power bank is returned.</p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Top up ¥100',
          kind: 'primary',
          onClick: function (handle) {
            var user = currentUser();
            if (user) {
              addTopUp(user.id, 100);
              UI.toast('¥100.00 added to your simulated wallet.', 'ok', 'Top-up complete');
            }
            handle.close();
            App.rerender();
          }
        }
      ]
    });
  }

  /* ---------------------------------------------------------------- session */

  function renderSession(app, user) {
    UI.setPageTitle('Active rental');
    var rental = activeRentalFor(user.id);
    if (!rental) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Active rental',
        title: 'No rental running',
        subtitle: 'You do not have a power bank checked out right now.',
        actions: '<a class="btn primary" href="#/stations">Rent a power bank</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'session',
        title: 'You are all clear',
        message: 'Find a station, scan the QR code and dispense a power bank to start a rental.',
        action: '<a class="btn primary" href="#/stations">Browse stations</a>'
      }) + '</div>';
      return;
    }

    var bank = Store.getBank(rental.bankId);
    var settings = settingsFor(rental);
    var startStation = Store.getStation(rental.startStationId);
    var elapsed = Date.now() - rental.startAt;
    var calc = Pricing.calculateFee(rental.startAt, Date.now(), settings);
    var state = Pricing.rentalState(rental.startAt, Date.now(), settings);
    var level = bank ? batteryNow(bank.battery, elapsed) : 0;
    var held = Store.heldDeposit(user.id);

    var warning = '';
    if (state === 'overdue') {
      warning = '<div class="notice notice-warn"><span class="notice-icon">' + UI.icon('alert', 20) + '</span>' +
        '<div><strong>This rental is overdue (over 48 hours)</strong><p>Return the power bank as soon as possible to avoid it being marked lost.</p></div></div>';
    } else if (state === 'lost') {
      warning = '<div class="notice notice-danger"><span class="notice-icon">' + UI.icon('alert', 20) + '</span>' +
        '<div><strong>This rental is past 72 hours and is treated as lost</strong><p>The ¥' + settings.deposit.toFixed(2) +
        ' deposit is forfeited. An operator can close the rental from the admin console.</p></div></div>';
    }

    var dayRows = calc.days.map(function (day) {
      return '<div class="fee-row"><span>' + esc(day.date) + ' · ' + UI.duration(day.minutes) + '</span>' +
        '<span>' + day.blocks + ' blocks · ' + UI.money(day.fee) + (day.capped ? ' <span class="chip warn">capped</span>' : '') + '</span></div>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Active rental',
        title: 'Your power bank is on the move',
        subtitle: 'The timer, accrued fee and battery estimate update every second.',
        actions: '<a class="btn ghost" href="#/stations">' + UI.icon('stations', 15) + ' Stations</a>'
      }) +
      warning +
      '<div class="session-grid">' +
      '<section class="card session-hero">' +
      '<div class="session-top">' +
      '<div id="session-status">' + UI.chip(state, state === 'active' ? 'Active' : state === 'overdue' ? 'Overdue' : 'Lost') + '</div>' +
      '<span class="session-id">' + esc(rental.id) + '</span>' +
      '</div>' +
      '<div class="session-timer-label">Elapsed time</div>' +
      '<div class="timer-display" id="session-clock">' + UI.clock(elapsed) + '</div>' +
      '<div class="session-fee-row">' +
      '<span>Accrued fee</span>' +
      '<strong id="session-fee">' + UI.money(calc.total) + '</strong>' +
      '</div>' +
      '<div class="session-meta">' +
      '<div><span>Power bank</span><strong>' + esc(bank ? bank.serial : '—') + '</strong></div>' +
      '<div><span>Battery now</span><strong id="session-battery-text">' + level + '%</strong></div>' +
      '<div><span>Deposit held</span><strong>' + UI.money(rental.deposit) + '</strong></div>' +
      '<div><span>Picked up at</span><strong>' + esc(startStation ? shortStationName(startStation.name) : '—') + '</strong></div>' +
      '</div>' +
      '<div class="session-battery" id="session-battery">' + UI.battery(level) + '</div>' +
      '<div class="session-actions">' +
      '<a class="btn light" href="#/return">' + UI.icon('return', 17) + ' Return power bank</a>' +
      '<button type="button" class="btn demo-btn" id="fast-forward">' +
      UI.icon('clock', 16) + ' Demo: simulate 45 minutes passed</button>' +
      '</div>' +
      '<p class="session-demo-note">The fast-forward button is a presentation helper. It moves this rental’s start time back by 45 minutes so the pricing rules can be shown quickly.</p>' +
      '</section>' +
      '<aside class="stack">' +
      '<div class="card card-pad">' +
      '<h2 class="card-title">Pricing locked at checkout</h2>' +
      '<div class="fee-list">' +
      '<div class="fee-row"><span>Grace period</span><strong>first ' + settings.graceMinutes + ' min free</strong></div>' +
      '<div class="fee-row"><span>After grace</span><strong>' + UI.money(settings.blockPrice) + ' / started ' + settings.blockMinutes + ' min</strong></div>' +
      '<div class="fee-row"><span>Daily cap</span><strong>' + UI.money(settings.dailyCap) + ' per calendar day</strong></div>' +
      '<div class="fee-row"><span>Deposit</span><strong>' + UI.money(settings.deposit) + ' held</strong></div>' +
      '</div>' +
      '<p class="hint">Days are counted separately: a rental crossing midnight is split by local date.</p>' +
      (calc.days.length > 1 ? '<div class="day-breakdown">' + dayRows + '</div>' : '') +
      '</div>' +
      '<div class="card card-pad">' +
      '<h2 class="card-title">Wallet</h2>' +
      '<div class="fee-row"><span>Balance</span><strong>' + UI.money(user.wallet) + '</strong></div>' +
      '<div class="fee-row"><span>Held deposits</span><strong>' + UI.money(held) + '</strong></div>' +
      '<div class="fee-row"><span>Available</span><strong>' + UI.money(Pricing.availableBalance(user.wallet, held)) + '</strong></div>' +
      '<a class="btn ghost btn-block" href="#/wallet">Open wallet</a>' +
      '</div>' +
      '</aside>' +
      '</div>';

    var clockEl = $('#session-clock');
    var feeEl = $('#session-fee');
    var batteryEl = $('#session-battery');
    var batteryTextEl = $('#session-battery-text');
    var statusEl = $('#session-status');

    function tick() {
      var now = Date.now();
      var elapsedNow = now - rental.startAt;
      var calcNow = Pricing.calculateFee(rental.startAt, now, settings);
      var stateNow = Pricing.rentalState(rental.startAt, now, settings);
      var levelNow = batteryNow(bank ? bank.battery : 0, elapsedNow);
      if (clockEl) { clockEl.textContent = UI.clock(elapsedNow); }
      if (feeEl) { feeEl.textContent = UI.money(calcNow.total); }
      if (batteryEl) { batteryEl.innerHTML = UI.battery(levelNow); }
      if (batteryTextEl) { batteryTextEl.textContent = levelNow + '%'; }
      if (statusEl) {
        var label = stateNow === 'active' ? 'Active' : stateNow === 'overdue' ? 'Overdue' : 'Lost';
        statusEl.innerHTML = UI.chip(stateNow, label);
      }
    }

    tick();
    if (sessionTimer) { clearInterval(sessionTimer); }
    sessionTimer = setInterval(tick, 1000);

    $('#fast-forward').addEventListener('click', function () {
      var live = db();
      var record = live.rentals.filter(function (item) { return item.id === rental.id; })[0];
      if (!record) { return; }
      record.startAt -= 45 * 60000;
      Store.save(live);
      UI.toast('Demo clock moved forward 45 minutes. The fee has been recalculated.', 'info', 'Demo tool');
      App.rerender();
    });
  }

  /* ----------------------------------------------------------------- return */

  function renderReturn(app, user) {
    UI.setPageTitle('Return power bank');
    var rental = activeRentalFor(user.id);
    if (!rental) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Return',
        title: 'Nothing to return',
        subtitle: 'There is no open rental on this account.',
        actions: '<a class="btn primary" href="#/stations">Rent a power bank</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'return',
        title: 'No power bank checked out',
        message: 'Once you rent a power bank you can return it here at any station with a free slot.',
        action: '<a class="btn primary" href="#/stations">Browse stations</a>'
      }) + '</div>';
      return;
    }

    var now = Date.now();
    var settings = settingsFor(rental);
    var bank = Store.getBank(rental.bankId);
    var settlement = Pricing.calculateSettlement(rental.startAt, now, settings, false);
    var state = Pricing.rentalState(rental.startAt, now, settings);
    var data = db();
    var stations = data.stations.slice().sort(function (a, b) { return a.distanceKm - b.distanceKm; });
    var available = stations.filter(function (station) { return Pricing.canReturnToStation(station).ok; });
    var selectedId = available.length ? available[0].id : '';

    var stationOptions = stations.map(function (station) {
      var can = Pricing.canReturnToStation(station);
      var free = Store.freeSlots(station);
      return '<label class="station-pick' + (can.ok ? '' : ' is-disabled') + '">' +
        '<input type="radio" name="return-station" value="' + esc(station.id) + '"' +
        (station.id === selectedId ? ' checked' : '') + (can.ok ? '' : ' disabled') + '>' +
        '<span class="pick-main"><strong>' + esc(station.name) + '</strong>' +
        '<small>' + esc(station.address) + ' · ' + station.distanceKm.toFixed(1) + ' km</small></span>' +
        '<span class="pick-side">' + UI.chip(station.status !== 'open' ? 'closed' : free > 0 ? 'available' : 'overdue',
          station.status !== 'open' ? 'Closed' : free > 0 ? free + ' free' : 'Full') + '</span>' +
        '</label>';
    }).join('');

    var warning = '';
    if (state === 'overdue') {
      warning = '<div class="notice notice-warn"><span class="notice-icon">' + UI.icon('alert', 20) + '</span>' +
        '<div><strong>This rental is overdue</strong><p>It has been running for more than 48 hours. Return it now to avoid the lost-power-bank fee.</p></div></div>';
    } else if (state === 'lost') {
      warning = '<div class="notice notice-danger"><span class="notice-icon">' + UI.icon('alert', 20) + '</span>' +
        '<div><strong>Treated as lost</strong><p>This rental is over 72 hours old. The ¥' + settings.deposit.toFixed(2) +
        ' deposit is forfeited and an operator must close the rental.</p></div></div>';
    }

    var capped = settlement.days.filter(function (day) { return day.capped; }).length > 0;
    var totalDue = settlement.fee;
    var canConfirm = state !== 'lost' && available.length > 0;

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Return & pay',
        title: 'Return your power bank',
        subtitle: 'Choose an open station with a free slot. The fee is calculated before you confirm.',
        actions: '<a class="btn ghost" href="#/session">' + UI.icon('session', 15) + ' Back to session</a>'
      }) +
      warning +
      '<div class="return-grid">' +
      '<section class="card">' +
      '<div class="card-head card-head-pad">' +
      '<div><h2 class="card-title">Return station</h2>' +
      '<p class="muted small">Returning is instant. The station must have an empty slot.</p></div>' +
      UI.chip('open', available.length + ' accepting returns') +
      '</div>' +
      '<div class="station-picks">' + stationOptions + '</div>' +
      '</section>' +
      '<aside class="card card-pad fee-card">' +
      '<h2 class="card-title">Fee breakdown</h2>' +
      '<div class="fee-list">' +
      '<div class="fee-row"><span>Power bank</span><strong>' + esc(bank ? bank.serial : '—') + '</strong></div>' +
      '<div class="fee-row"><span>Duration</span><strong>' + UI.duration(settlement.durationMinutes) + '</strong></div>' +
      '<div class="fee-row"><span>Billable blocks</span><strong>' + settlement.blocks + ' × ' + UI.money(settings.blockPrice) + '</strong></div>' +
      '<div class="fee-row"><span>Rental fee</span><strong>' + UI.money(totalDue) + '</strong></div>' +
      (capped ? '<div class="fee-row"><span>Daily cap applied</span><span class="chip warn">' + UI.money(settings.dailyCap) + ' / day</span></div>' : '') +
      '<div class="fee-row positive"><span>Deposit refund</span><strong>+' + UI.money(settlement.depositRefund) + '</strong></div>' +
      '<div class="fee-row total"><span>Total to pay</span><strong>' + UI.money(totalDue) + '</strong></div>' +
      '</div>' +
      '<p class="hint">Paid from the PBRental Wallet. The deposit hold is released in full on return.</p>' +
      '<div class="wallet-mini"><span>Wallet balance</span><strong>' + UI.money(user.wallet) + '</strong></div>' +
      (available.length === 0 ? '<div class="notice notice-warn compact">All stations are full. Free a slot from the admin console.</div>' : '') +
      '<button type="button" class="btn primary btn-block" id="confirm-return"' + (canConfirm ? '' : ' disabled') + '>' +
      (state === 'lost' ? 'Rental marked lost' : 'Confirm return &amp; pay ' + UI.money(totalDue)) +
      '</button>' +
      '</aside>' +
      '</div>';

    var button = $('#confirm-return');
    if (!button) { return; }

    button.addEventListener('click', function () {
      var selected = document.querySelector('input[name="return-station"]:checked');
      if (!selected) {
        UI.toast('Choose a station with a free slot.', 'warn');
        return;
      }
      var live = db();
      var record = live.rentals.filter(function (item) { return item.id === rental.id; })[0];
      var station = live.stations.filter(function (item) { return item.id === selected.value; })[0];
      if (!record || !station) {
        UI.toast('This rental could not be loaded.', 'danger');
        return;
      }
      var at = Date.now();
      var liveState = Pricing.rentalState(record.startAt, at, settingsFor(record));
      if (liveState === 'lost') {
        UI.toast('This rental is past 72 hours and must be closed by an operator.', 'danger', 'Rental lost');
        return;
      }
      var canReturn = Pricing.canReturnToStation(station);
      if (!canReturn.ok) {
        UI.toast(canReturn.reason, 'warn', 'Cannot return here');
        return;
      }
      openPaymentSheet(record.id, station.id);
    });
  }

  function paymentFormHtml(user, settlement, forceDecline) {
    return '<div class="gateway">' +
      '<div class="gateway-bar"><span class="gateway-badge">SIMULATED GATEWAY</span>' +
      '<span class="muted small">sandbox · no real money</span></div>' +
      '<div class="pay-amount"><span>Amount due</span><strong>' + UI.money(settlement.fee) + '</strong></div>' +
      '<div class="pay-rows">' +
      '<div><span>Rental fee</span><strong>' + UI.money(settlement.fee) + '</strong></div>' +
      '<div><span>Deposit released</span><strong class="positive">+' + UI.money(settlement.depositRefund) + '</strong></div>' +
      '<div><span>Payment method</span><strong>PBRental Wallet</strong></div>' +
      '<div><span>Wallet balance</span><strong>' + UI.money(user.wallet) + '</strong></div>' +
      '</div>' +
      '<label class="check-row"><input type="checkbox" id="force-decline"' + (forceDecline ? ' checked' : '') + '>' +
      '<span><strong>Demo tool:</strong> force the gateway to decline this payment</span></label>' +
      '<p class="hint">Processing takes about one second. A successful payment closes the rental, returns the bank and issues a receipt.</p>' +
      '</div>';
  }

  function processingHtml(amount) {
    return '<div class="gateway-processing">' +
      '<div class="spinner" aria-hidden="true"></div>' +
      '<h3>Processing payment</h3>' +
      '<p class="muted">Contacting the simulated payment gateway for ' + UI.money(amount) + '…</p>' +
      '<span class="gateway-badge">Secure sandbox</span>' +
      '</div>';
  }

  function declinedHtml(reason, shortfall, amountDue, user) {
    return '<div class="gateway-declined">' +
      '<div class="declined-icon">' + UI.icon('alert', 24) + '</div>' +
      '<h3>Payment declined</h3>' +
      '<p>' + esc(reason) + '</p>' +
      (shortfall > 0 ? '<p class="muted">Top up ¥100.00 to cover the shortfall, then try again. The simulated top-up is instant.</p>' : '') +
      '<div class="pay-rows">' +
      '<div><span>Wallet balance</span><strong>' + UI.money(user.wallet) + '</strong></div>' +
      '<div><span>Amount due</span><strong>' + UI.money(amountDue) + '</strong></div>' +
      '</div>' +
      '</div>';
  }

  function openPaymentSheet(rentalId, stationId) {
    var modalClosed = false;
    var forceDecline = false;
    var paymentRef = 'GW-' + String(Date.now()).slice(-8);

    var modal = UI.openModal({
      title: 'Payment',
      subtitle: 'Simulated payment gateway · PBRental Wallet',
      dismissible: true,
      body: '',
      actions: [],
      onClose: function () { modalClosed = true; }
    });

    function liveData() {
      var fresh = db();
      return {
        db: fresh,
        rental: fresh.rentals.filter(function (item) { return item.id === rentalId; })[0],
        station: fresh.stations.filter(function (item) { return item.id === stationId; })[0],
        user: fresh.users.filter(function (item) { return item.id === currentUser().id; })[0]
      };
    }

    function bindForm() {
      var checkbox = modal.el.querySelector('#force-decline');
      if (checkbox) {
        checkbox.addEventListener('change', function () {
          forceDecline = checkbox.checked;
        });
      }
    }

    function renderForm() {
      if (modalClosed) { return; }
      var data = liveData();
      if (!data.rental || !data.user) {
        modal.close();
        return;
      }
      var at = Date.now();
      var settlement = Pricing.calculateSettlement(data.rental.startAt, at, settingsFor(data.rental), false);
      modal.setTitle('Payment', 'Simulated payment gateway · PBRental Wallet');
      modal.setBody(paymentFormHtml(data.user, settlement, forceDecline));
      modal.setActions([
        {
          label: 'Cancel',
          kind: 'ghost',
          onClick: function (handle) { handle.close(); }
        },
        {
          label: 'Pay ' + UI.money(settlement.fee),
          kind: 'primary',
          onClick: function () { process(); }
        }
      ]);
      bindForm();
    }

    function showDeclined(reason, shortfall, amountDue) {
      var data = liveData();
      modal.setTitle('Payment declined', 'The simulated gateway rejected this payment.');
      modal.setBody(declinedHtml(reason, shortfall, amountDue, data.user));
      modal.setActions([
        { label: 'Cancel', kind: 'ghost', onClick: function (handle) { handle.close(); } },
        {
          label: 'Top up ¥100',
          kind: 'primary',
          onClick: function () {
            var me = currentUser();
            if (me) {
              addTopUp(me.id, 100);
              UI.toast('¥100.00 added to your simulated wallet. You can retry the payment.', 'ok', 'Top-up complete');
            }
            forceDecline = false;
            renderForm();
          }
        },
        {
          label: 'Try again',
          kind: 'ghost',
          onClick: function () { process(); }
        }
      ]);
    }

    function showError(message) {
      modal.setTitle('Cannot complete the return', 'The station could not accept the power bank.');
      modal.setBody('<div class="gateway-declined"><div class="declined-icon">' + UI.icon('alert', 24) + '</div>' +
        '<h3>Return not completed</h3><p>' + esc(message) + '</p></div>');
      modal.setActions([
        { label: 'Close', kind: 'ghost', onClick: function (handle) { handle.close(); } },
        {
          label: 'Choose another station',
          kind: 'primary',
          onClick: function (handle) {
            handle.close();
            App.rerender();
          }
        }
      ]);
    }

    function finalise(data, at, settlement) {
      var live = data.db;
      var rental = data.rental;
      var station = data.station;
      var user = data.user;
      var bank = live.powerBanks.filter(function (item) { return item.id === rental.bankId; })[0];
      var slot = station.slots.filter(function (item) { return !item.bankId; })[0];
      if (!slot) {
        showError('The station is now full. Pick another station.');
        return;
      }
      if (!Pricing.canPayWithWallet(user.wallet, settlement.fee).ok) {
        var check = Pricing.canPayWithWallet(user.wallet, settlement.fee);
        showDeclined(check.reason, check.shortfall, settlement.fee);
        return;
      }

      var elapsed = at - rental.startAt;
      if (bank) {
        bank.battery = batteryNow(bank.battery, elapsed);
        bank.status = 'available';
        bank.stationId = station.id;
        bank.slotId = slot.id;
        bank.rentalId = null;
        slot.bankId = bank.id;
      }
      rental.endAt = at;
      rental.status = 'completed';
      rental.fee = settlement.fee;
      rental.blocks = settlement.blocks;
      rental.durationMinutes = Math.round(elapsed / 60000);
      rental.depositRefunded = true;
      rental.lostFee = 0;
      user.wallet = Pricing.round2(user.wallet - settlement.fee);
      rental.walletAfter = user.wallet;

      live.payments.forEach(function (paymentRow) {
        if (paymentRow.rentalId === rental.id && paymentRow.type === 'deposit' && paymentRow.status === 'authorized') {
          paymentRow.status = 'refunded';
        }
      });

      var payment = Store.addPayment({
        userId: user.id,
        rentalId: rental.id,
        type: 'rental',
        amount: settlement.fee,
        status: 'approved',
        at: at,
        gatewayRef: paymentRef
      });
      rental.paymentId = payment.id;
      Store.save(live);

      modal.setBody('<div class="gateway-success">' +
        '<div class="success-check">' + UI.icon('check', 28) + '</div>' +
        '<h3>Payment approved</h3>' +
        '<p class="muted">' + UI.money(settlement.fee) + ' paid from your PBRental Wallet.</p>' +
        '<div class="pay-rows">' +
        '<div><span>Deposit released</span><strong class="positive">+' + UI.money(settlement.depositRefund) + '</strong></div>' +
        '<div><span>Wallet balance</span><strong>' + UI.money(user.wallet) + '</strong></div>' +
        '<div><span>Receipt</span><strong>' + esc(rental.id) + '</strong></div>' +
        '</div>' +
        '<p class="hint">Opening your receipt…</p>' +
        '</div>');
      modal.setActions([]);
      UI.toast('Return complete. Receipt ' + rental.id + ' is ready.', 'ok', 'Payment approved');

      setTimeout(function () {
        modal.close();
        UI.go('#/receipt?id=' + encodeURIComponent(rental.id));
      }, 950);
    }

    function process() {
      if (modalClosed) { return; }
      var data = liveData();
      if (!data.rental || !data.station || !data.user) {
        showError('The rental or station could not be loaded.');
        return;
      }
      if (!Store.isOpenStatus(data.rental.status)) {
        showError('This rental is already closed.');
        return;
      }
      var at = Date.now();
      var settlement = Pricing.calculateSettlement(data.rental.startAt, at, settingsFor(data.rental), false);
      modal.setBody(processingHtml(settlement.fee));
      modal.setActions([]);

      setTimeout(function () {
        if (modalClosed) { return; }
        var latest = liveData();
        if (!latest.rental || !latest.station || !latest.user) {
          showError('The rental or station could not be loaded.');
          return;
        }
        var atNow = Date.now();
        var settlementNow = Pricing.calculateSettlement(latest.rental.startAt, atNow, settingsFor(latest.rental), false);
        var canReturn = Pricing.canReturnToStation(latest.station);
        if (!canReturn.ok) {
          showError(canReturn.reason);
          return;
        }
        var walletCheck = Pricing.canPayWithWallet(latest.user.wallet, settlementNow.fee);
        if (forceDecline) {
          showDeclined('The simulated gateway declined this payment (demo tool). No money was taken.', 0, settlementNow.fee);
          return;
        }
        if (!walletCheck.ok) {
          showDeclined(walletCheck.reason, walletCheck.shortfall, settlementNow.fee);
          return;
        }
        finalise(latest, atNow, settlementNow);
      }, 1000);
    }

    renderForm();
  }

  /* ---------------------------------------------------------------- receipt */

  function renderReceipt(app, user, query) {
    UI.setPageTitle('Receipt');
    var rental = query.id ? Store.getRental(query.id) : null;

    if (!rental) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Receipt',
        title: 'Receipt not found',
        subtitle: 'The receipt link is missing or the rental no longer exists.',
        actions: '<a class="btn primary" href="#/history">Open history</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'receipt',
        title: 'No receipt to show',
        message: 'Open a completed rental from your history to view its receipt.',
        action: '<a class="btn primary" href="#/history">Go to history</a>'
      }) + '</div>';
      return;
    }

    if (rental.userId !== user.id) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Receipt',
        title: 'Receipt unavailable',
        subtitle: 'This receipt belongs to another renter account.',
        actions: '<a class="btn primary" href="#/history">My history</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'lock',
        title: 'Not your rental',
        message: 'Receipts are private to the renter who made the rental.',
        action: '<a class="btn" href="#/history">Back to my history</a>'
      }) + '</div>';
      return;
    }

    if (Store.isOpenStatus(rental.status)) {
      app.innerHTML = UI.pageHead({
        eyebrow: 'Receipt',
        title: 'This rental is still open',
        subtitle: 'The receipt is issued after the power bank is returned and paid for.',
        actions: '<a class="btn ghost" href="#/session">Open session</a>'
      }) + '<div class="card">' + UI.empty({
        icon: 'clock',
        title: 'Receipt pending',
        message: 'Return the power bank to generate the receipt and release your deposit.',
        action: '<a class="btn primary" href="#/return">Return power bank</a>'
      }) + '</div>';
      return;
    }

    var settings = settingsFor(rental);
    var isLost = rental.status === 'lost';
    var settlement = Pricing.calculateSettlement(rental.startAt, rental.endAt, settings, isLost);
    var startStation = Store.getStation(rental.startStationId);
    var endStation = Store.getStation(rental.endStationId);
    var bank = Store.getBank(rental.bankId);
    var totalPaid = isLost ? settlement.lostFee : settlement.fee;
    var payment = db().payments.filter(function (item) {
      return item.rentalId === rental.id && (item.type === 'rental' || item.type === 'lost');
    })[0];
    var walletAfter = rental.walletAfter !== null && rental.walletAfter !== undefined ? rental.walletAfter : user.wallet;
    var days = settlement.days || [];

    var dayRows = days.map(function (day) {
      return '<tr><td>' + esc(day.date) + '</td><td>' + UI.duration(day.minutes) + '</td><td>' + day.blocks +
        '</td><td>' + UI.money(day.fee) + (day.capped ? ' <span class="chip warn">cap</span>' : '') + '</td></tr>';
    }).join('');

    app.innerHTML =
      '<div class="page-head no-print">' +
      '<div class="page-head-text"><div class="eyebrow">Receipt</div>' +
      '<h1 class="page-title">Payment receipt</h1>' +
      '<p class="page-sub">Rental ' + esc(rental.id) + ' · issued ' + esc(UI.dateTime(rental.endAt)) + '</p></div>' +
      '<div class="page-actions">' +
      '<a class="btn ghost" href="#/history">Back to history</a>' +
      '<a class="btn primary" href="#/stations">Rent again</a>' +
      '</div></div>' +
      '<div class="receipt-print-area">' +
      '<article class="receipt" id="receipt-paper">' +
      '<header class="receipt-head">' +
      '<div class="receipt-brand">' +
      '<span class="brand-mark">' + boltSvg() + '</span>' +
      '<div><strong>PBRental</strong><span>Power bank rental network · Kunming</span></div>' +
      '</div>' +
      '<div class="receipt-title"><span>RECEIPT</span><strong>RCP-' + esc(String(rental.id).replace('R-', '')) + '</strong>' +
      '<small>' + esc(UI.dateOnly(rental.endAt)) + '</small></div>' +
      '</header>' +
      '<div class="receipt-status">' + UI.chip(isLost ? 'lost' : 'completed') +
      '<span class="muted small">Paid with PBRental Wallet · simulated gateway</span></div>' +
      '<div class="receipt-grid">' +
      '<div><span>Renter</span><strong>' + esc(user.name) + '</strong><small>' + esc(user.phone) + '</small></div>' +
      '<div><span>Power bank</span><strong>' + esc(bank ? bank.serial : '—') + '</strong><small>Serial number</small></div>' +
      '<div><span>Pickup station</span><strong>' + esc(startStation ? startStation.name : '—') + '</strong><small>' + esc(UI.dateTime(rental.startAt)) + '</small></div>' +
      '<div><span>Return station</span><strong>' + esc(endStation ? endStation.name : isLost ? 'Not returned' : '—') + '</strong><small>' + esc(UI.dateTime(rental.endAt)) + '</small></div>' +
      '</div>' +
      '<div class="receipt-summary">' +
      '<div class="receipt-summary-item"><span>Duration</span><strong>' + UI.duration(rental.durationMinutes || settlement.durationMinutes) + '</strong></div>' +
      '<div class="receipt-summary-item"><span>Billable blocks</span><strong>' + (isLost ? '—' : settlement.blocks) + '</strong></div>' +
      '<div class="receipt-summary-item"><span>Rate</span><strong>' + UI.money(settings.blockPrice) + ' / ' + settings.blockMinutes + ' min</strong></div>' +
      '<div class="receipt-summary-item"><span>Daily cap</span><strong>' + UI.money(settings.dailyCap) + '</strong></div>' +
      '</div>' +
      (isLost ? '' :
        '<div class="receipt-days"><div class="receipt-section-title">Daily breakdown</div>' +
        '<div class="table-wrap"><table class="table compact"><thead><tr><th>Day</th><th>Duration</th><th>Blocks</th><th>Fee</th></tr></thead>' +
        '<tbody>' + dayRows + '</tbody></table></div></div>') +
      '<div class="receipt-lines">' +
      '<div class="fee-row"><span>Rental fee</span><strong>' + UI.money(settlement.fee) + '</strong></div>' +
      '<div class="fee-row"><span>Deposit authorised</span><strong>' + UI.money(settlement.deposit) + '</strong></div>' +
      '<div class="fee-row positive"><span>Deposit refunded</span><strong>+' + UI.money(settlement.depositRefund) + '</strong></div>' +
      (isLost ? '<div class="fee-row negative"><span>Lost power bank fee (deposit forfeited)</span><strong>' + UI.money(settlement.lostFee) + '</strong></div>' : '') +
      '<div class="receipt-total"><span>Total ' + (isLost ? 'charged' : 'paid') + '</span><strong>' + UI.money(totalPaid) + '</strong></div>' +
      '</div>' +
      '<div class="receipt-wallet">' +
      '<div><span>Wallet balance after</span><strong>' + UI.money(walletAfter) + '</strong></div>' +
      '<div><span>Payment reference</span><strong>' + esc(payment ? payment.gatewayRef : '—') + '</strong></div>' +
      '<div><span>Payment status</span><strong>' + esc(payment ? payment.status : isLost ? 'captured' : 'approved') + '</strong></div>' +
      '</div>' +
      '<div class="receipt-note">This is a simulated receipt produced by the PBRental university prototype. No real money was charged. ' +
      'Rental fees are ¥' + settings.blockPrice.toFixed(2) + ' per started ' + settings.blockMinutes + ' minutes after the first ' +
      settings.graceMinutes + ' free minutes, capped at ¥' + settings.dailyCap.toFixed(2) + ' per calendar day.</div>' +
      '<footer class="receipt-foot"><span>Thank you for riding with PBRental.</span>' +
      '<button type="button" class="btn ghost sm no-print" id="print-receipt">' + UI.icon('print', 15) + ' Download receipt</button></footer>' +
      '</article>' +
      '</div>';

    var printButton = $('#print-receipt');
    if (printButton) {
      printButton.addEventListener('click', function () {
        UI.toast('Opening the print dialog — choose “Save as PDF” to download the receipt.', 'info', 'Receipt');
        global.print();
      });
    }
  }

  /* ---------------------------------------------------------------- history */

  function rentalStatusForDisplay(rental) {
    if (rental.status === 'completed' || rental.status === 'lost') { return rental.status; }
    return Pricing.rentalState(rental.startAt, Date.now(), settingsFor(rental));
  }

  function renderHistory(app, user, query) {
    UI.setPageTitle('History');
    var filter = query.status || 'all';
    var allowed = ['all', 'active', 'completed', 'overdue', 'lost'];
    if (allowed.indexOf(filter) < 0) { filter = 'all'; }

    var data = db();
    var all = data.rentals.filter(function (rental) { return rental.userId === user.id; })
      .sort(function (a, b) { return b.startAt - a.startAt; });

    var counts = { all: all.length, active: 0, completed: 0, overdue: 0, lost: 0 };
    all.forEach(function (rental) {
      if (counts[rental.status] !== undefined) { counts[rental.status] += 1; }
    });

    var visible = filter === 'all' ? all : all.filter(function (rental) { return rental.status === filter; });
    var rows = visible.map(function (rental) {
      var displayStatus = rentalStatusForDisplay(rental);
      var isOpen = Store.isOpenStatus(rental.status);
      var start = Store.getStation(rental.startStationId);
      var end = Store.getStation(rental.endStationId);
      var bank = Store.getBank(rental.bankId);
      var fee = isOpen
        ? Pricing.calculateFee(rental.startAt, Date.now(), settingsFor(rental)).total
        : rental.status === 'lost' ? rental.lostFee : rental.fee;
      var durationText = isOpen
        ? UI.duration((Date.now() - rental.startAt) / 60000)
        : UI.duration(rental.durationMinutes);
      var action = isOpen
        ? '<a class="btn ghost sm" href="#/session">Open</a>'
        : '<a class="btn ghost sm" href="#/receipt?id=' + encodeURIComponent(rental.id) + '">Receipt</a>';
      return '<tr>' +
        '<td><span class="cell-strong">' + esc(rental.id) + '</span><span class="cell-sub">' + esc(UI.dateTime(rental.startAt)) + '</span></td>' +
        '<td><span class="cell-strong">' + esc(bank ? bank.serial : '—') + '</span><span class="cell-sub">' + UI.battery(bank ? bank.battery : 0) + '</span></td>' +
        '<td><span class="cell-strong">' + esc(start ? start.name : '—') + '</span><span class="cell-sub">' + esc(end ? end.name : isOpen ? 'Not returned yet' : '—') + '</span></td>' +
        '<td>' + durationText + '</td>' +
        '<td><strong>' + UI.money(fee) + '</strong>' + (isOpen ? '<span class="cell-sub">accruing</span>' : '') + '</td>' +
        '<td>' + UI.chip(displayStatus) + '</td>' +
        '<td class="cell-actions">' + action + '</td>' +
        '</tr>';
    }).join('');

    var filters = [
      { key: 'all', label: 'All' },
      { key: 'active', label: 'Active' },
      { key: 'completed', label: 'Completed' },
      { key: 'overdue', label: 'Overdue' },
      { key: 'lost', label: 'Lost' }
    ].map(function (item) {
      return '<a class="filter-btn' + (filter === item.key ? ' active' : '') + '" href="#/history' +
        (item.key === 'all' ? '' : '?status=' + item.key) + '">' + item.label +
        '<span>' + counts[item.key] + '</span></a>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Renter',
        title: 'Rental history',
        subtitle: 'Every rental on your account, newest first. Filter by status and open a receipt.',
        actions: '<a class="btn ghost" href="#/wallet">' + UI.icon('wallet', 15) + ' Wallet</a>'
      }) +
      '<div class="card">' +
      '<div class="card-head card-head-pad">' +
      '<div><h2 class="card-title">My rentals</h2><p class="muted small">' + all.length + ' rentals on record</p></div>' +
      '<div class="filter-row">' + filters + '</div>' +
      '</div>' +
      '<div class="table-wrap">' +
      (rows ? '<table class="table history-table"><thead><tr><th>Rental</th><th>Power bank</th><th>Stations</th>' +
        '<th>Duration</th><th>Fee</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : UI.empty({
          icon: 'history',
          title: 'No rentals in this filter',
          message: filter === 'all' ? 'Scan a station QR code to make your first rental.' : 'Try another status filter.',
          action: '<a class="btn primary" href="#/stations">Rent a power bank</a>'
        })) +
      '</div>' +
      '</div>';
  }

  /* ----------------------------------------------------------------- wallet */

  function paymentLabel(type) {
    var labels = {
      topup: 'Wallet top-up',
      rental: 'Rental payment',
      deposit: 'Deposit hold',
      lost: 'Lost power bank fee',
      refund: 'Deposit refund'
    };
    return labels[type] || type;
  }

  function renderWallet(app, user) {
    UI.setPageTitle('Wallet');
    var data = db();
    var me = data.users.filter(function (item) { return item.id === user.id; })[0];
    var held = Store.heldDeposit(me.id);
    var available = Pricing.availableBalance(me.wallet, held);
    var transactions = data.payments.filter(function (payment) { return payment.userId === me.id; })
      .sort(function (a, b) { return b.at - a.at; });

    var rows = transactions.map(function (payment) {
      var amount;
      if (payment.type === 'topup') {
        amount = '<span class="amount positive">' + UI.moneySigned(payment.amount) + '</span>';
      } else if (payment.type === 'rental' || payment.type === 'lost') {
        amount = '<span class="amount negative">-' + UI.money(payment.amount) + '</span>';
      } else {
        amount = '<span class="amount neutral">' + UI.money(payment.amount) + '</span>';
      }
      var rental = payment.rentalId ? Store.getRental(payment.rentalId) : null;
      var reference;
      if (rental && !Store.isOpenStatus(rental.status)) {
        reference = '<a class="link" href="#/receipt?id=' + encodeURIComponent(rental.id) + '">' + esc(rental.id) + '</a>';
      } else if (rental) {
        reference = '<a class="link" href="#/session">' + esc(rental.id) + '</a>';
      } else {
        reference = '<span class="muted">—</span>';
      }
      return '<tr>' +
        '<td><span class="cell-strong">' + esc(UI.dateTime(payment.at)) + '</span><span class="cell-sub">' + esc(payment.gatewayRef) + '</span></td>' +
        '<td>' + esc(paymentLabel(payment.type)) + '</td>' +
        '<td>' + reference + '</td>' +
        '<td>' + amount + '</td>' +
        '<td>' + UI.chip(payment.status) + '</td>' +
        '</tr>';
    }).join('');

    app.innerHTML =
      UI.pageHead({
        eyebrow: 'Renter',
        title: 'Wallet',
        subtitle: 'A simulated prepaid balance. Top-ups are instant; every payment is recorded.',
        actions: '<a class="btn ghost" href="#/history">' + UI.icon('history', 15) + ' History</a>'
      }) +
      '<div class="wallet-grid">' +
      '<section class="card wallet-hero">' +
      '<div class="wallet-hero-top"><span>PBRental Wallet</span><span class="wallet-badge">SIMULATED</span></div>' +
      '<div class="wallet-balance">' + UI.money(me.wallet) + '</div>' +
      '<div class="wallet-sub"><span>Available ' + UI.money(available) + '</span><span>·</span>' +
      '<span>' + UI.money(held) + ' held as deposit</span></div>' +
      '<div class="topup-row">' +
      '<button type="button" class="btn light sm" data-topup="50">+ ¥50</button>' +
      '<button type="button" class="btn light sm" data-topup="100">+ ¥100</button>' +
      '<button type="button" class="btn light sm" data-topup="200">+ ¥200</button>' +
      '</div>' +
      '<p class="wallet-note">Top-ups are simulated and credited immediately — no card or network is involved.</p>' +
      '</section>' +
      '<section class="card card-pad">' +
      '<h2 class="card-title">How the wallet works</h2>' +
      '<div class="fee-list">' +
      '<div class="fee-row"><span>Rental payment</span><strong>wallet debit on return</strong></div>' +
      '<div class="fee-row"><span>Deposit</span><strong>' + UI.money(data.settings.deposit) + ' held, then released</strong></div>' +
      '<div class="fee-row"><span>Lost power bank</span><strong>deposit forfeited</strong></div>' +
      '<div class="fee-row"><span>Top-up</span><strong>instant simulation</strong></div>' +
      '</div>' +
      '<p class="hint">A deposit hold reduces the available balance but does not leave your wallet. It is released in full when the bank is returned.</p>' +
      '</section>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-head card-head-pad">' +
      '<div><h2 class="card-title">Wallet activity</h2><p class="muted small">' + transactions.length + ' transactions</p></div>' +
      '<span class="chip">' + UI.money(available) + ' available</span>' +
      '</div>' +
      '<div class="table-wrap">' +
      (rows ? '<table class="table"><thead><tr><th>When</th><th>Type</th><th>Reference</th><th>Amount</th><th>Status</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' : UI.empty({
          icon: 'wallet',
          title: 'No transactions yet',
          message: 'Top up your wallet or rent a power bank to create activity.',
          action: '<a class="btn primary" href="#/stations">Browse stations</a>'
        })) +
      '</div>' +
      '</div>';

    var topUpButtons = document.querySelectorAll('[data-topup]');
    for (var i = 0; i < topUpButtons.length; i += 1) {
      topUpButtons[i].addEventListener('click', function () {
        var amount = Number(this.getAttribute('data-topup'));
        var meNow = currentUser();
        if (!meNow || !amount) { return; }
        addTopUp(meNow.id, amount);
        UI.toast(UI.money(amount) + ' added to your simulated wallet.', 'ok', 'Top-up complete');
        App.rerender();
      });
    }
  }

  /* ------------------------------------------------------------------- misc */

  function renderNotFound(app) {
    UI.setPageTitle('Page not found');
    app.innerHTML = UI.pageHead({
      eyebrow: 'Navigation',
      title: 'Page not found',
      subtitle: 'That hash route does not exist in the prototype.',
      actions: '<a class="btn primary" href="#/stations">Go to stations</a>'
    }) + '<div class="card">' + UI.empty({
      icon: 'info',
      title: 'Nothing lives at this address',
      message: 'Use the navigation to reach stations, your active rental, history, wallet or the admin console.',
      action: '<a class="btn" href="#/history">Open history</a>'
    }) + '</div>';
  }

  function boltSvg() {
    return '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M13.4 2 4.8 13.3h5.3L9 22l8.9-11.8h-5.5L13.4 2Z"/></svg>';
  }

  function cleanup() {
    if (sessionTimer) {
      clearInterval(sessionTimer);
      sessionTimer = null;
    }
    UI.closeModal();
  }

  function route() {
    cleanup();
    var parsed = UI.parseHash();
    var path = parsed.path;
    var user = currentUser();
    var app = document.getElementById('app');
    if (!app) { return; }

    if (!global.location.hash) {
      global.location.replace('#' + (user ? '/stations' : '/login'));
      return;
    }

    if (path === '/login') {
      paintChrome('/login', user);
      renderLogin(app);
      return;
    }

    if (!user) {
      paintChrome('/login', null);
      UI.toast('Please sign in to continue.', 'warn', 'Signed out');
      UI.go('#/login');
      return;
    }

    paintChrome(path, user);
    global.scrollTo(0, 0);

    if (path === '/admin' || path.indexOf('/admin/') === 0) {
      Admin.mount(app, path, parsed.query, user);
      return;
    }

    switch (path) {
      case '/stations':
        renderStations(app, user);
        break;
      case '/scan':
        renderScan(app, user, parsed.query);
        break;
      case '/session':
        renderSession(app, user);
        break;
      case '/return':
        renderReturn(app, user);
        break;
      case '/receipt':
        renderReceipt(app, user, parsed.query);
        break;
      case '/history':
        renderHistory(app, user, parsed.query);
        break;
      case '/wallet':
        renderWallet(app, user);
        break;
      case '/':
        UI.go('#/stations');
        break;
      default:
        renderNotFound(app);
        break;
    }
  }

  function init() {
    var signout = document.getElementById('signout');
    if (signout) {
      signout.addEventListener('click', function () {
        Store.signOut();
        UI.toast('You have been signed out of the prototype.', 'info', 'Signed out');
        UI.closeModal();
        UI.go('#/login');
      });
    }
    global.addEventListener('hashchange', route);
    route();
  }

  App.rerender = route;
  global.App = App;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
