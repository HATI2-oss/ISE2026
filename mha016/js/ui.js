/* ==========================================================================
   PBRental — shared UI helpers: formatting, icons, toasts, modals, chips
   ========================================================================== */

(function (global) {
  'use strict';

  var UI = {};
  var activeModal = null;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ICON_NAMES = {};

  ICON_NAMES = {
    stations:
      '<path d="M12 21s7-6.05 7-11a7 7 0 1 0-14 0c0 4.95 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
    scan:
      '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><rect x="8" y="8" width="8" height="8" rx="1.2"/>',
    session:
      '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    return:
      '<path d="M9 14 4 9l5-5"/><path d="M4 9h9.5a6.5 6.5 0 0 1 0 13H9"/>',
    history:
      '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    wallet:
      '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 14.5h2"/><path d="M6 6V5a2 2 0 0 1 2-2h8"/>',
    dashboard:
      '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
    banks:
      '<rect x="3" y="7" width="15" height="10" rx="2.4"/><path d="M20.5 10v4"/><path d="M7 10.5v3M10.5 10.5v3"/>',
    rentals:
      '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
    receipt:
      '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    settings:
      '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.4"/><circle cx="9" cy="17" r="2.4"/>',
    logout:
      '<path d="M10 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5"/><path d="M15 8l4 4-4 4M19 12H9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    alert:
      '<path d="M12 4 3 20h18L12 4Z"/><path d="M12 10v4.5M12 17.5v.1"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>',
    edit: '<path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m14 6 4 4"/>',
    refresh:
      '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    pin: '<path d="M12 21s6-5.6 6-10a6 6 0 1 0-12 0c0 4.4 6 10 6 10Z"/><circle cx="12" cy="11" r="2.2"/>',
    print:
      '<path d="M7 8V3h10v5"/><rect x="4" y="8" width="16" height="9" rx="2"/><path d="M7 14h10v7H7z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    qr: '<path d="M4 4h4v4H4zM16 4h4v4h-4zM4 16h4v4H4z"/><path d="M14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    battery:
      '<rect x="3" y="7" width="15" height="10" rx="2.4"/><path d="M20.5 10v4"/><path d="M7 10.5v3M11 10.5v3"/>'
  };

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function icon(name, size) {
    var body = ICON_NAMES[name] || ICON_NAMES.info;
    var dimension = size || 18;
    return '<svg class="icon" width="' + dimension + '" height="' + dimension +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      body + '</svg>';
  }

  function currency() {
    try {
      return (global.Store && Store.get().settings.currency) || '¥';
    } catch (error) {
      return '¥';
    }
  }

  function money(value) {
    var amount = Number(value);
    if (!isFinite(amount)) { amount = 0; }
    var sign = amount < 0 ? '-' : '';
    return sign + currency() + Math.abs(amount).toFixed(2);
  }

  function moneySigned(value) {
    var amount = Number(value) || 0;
    var sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
    return sign + currency() + Math.abs(amount).toFixed(2);
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function duration(minutes) {
    var total = Math.max(0, Math.round(Number(minutes) || 0));
    var hours = Math.floor(total / 60);
    var mins = total % 60;
    if (hours === 0) { return mins + 'm'; }
    return hours + 'h ' + pad2(mins) + 'm';
  }

  function clock(ms) {
    var totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    var hours = Math.floor(totalSeconds / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;
    return pad2(hours) + ':' + pad2(minutes) + ':' + pad2(seconds);
  }

  function dateOnly(ms) {
    if (!ms) { return '—'; }
    var d = new Date(ms);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function timeOnly(ms) {
    if (!ms) { return '—'; }
    var d = new Date(ms);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function dateTime(ms) {
    if (!ms) { return '—'; }
    return dateOnly(ms) + ' · ' + timeOnly(ms);
  }

  function since(ms) {
    if (!ms) { return '—'; }
    var minutes = Math.max(0, Math.round((Date.now() - Number(ms)) / 60000));
    if (minutes < 1) { return 'just now'; }
    if (minutes < 60) { return minutes + 'm ago'; }
    var hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return hours + 'h ' + pad2(minutes % 60) + 'm ago';
    }
    return Math.floor(hours / 24) + 'd ago';
  }

  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) { return '?'; }
    if (parts.length === 1) { return parts[0].slice(0, 2).toUpperCase(); }
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  var CHIP_MAP = {
    active: { tone: 'info', label: 'Active' },
    completed: { tone: 'ok', label: 'Completed' },
    overdue: { tone: 'warn', label: 'Overdue' },
    lost: { tone: 'danger', label: 'Lost' },
    available: { tone: 'ok', label: 'Available' },
    rented: { tone: 'info', label: 'Rented' },
    maintenance: { tone: 'warn', label: 'Maintenance' },
    open: { tone: 'ok', label: 'Open' },
    closed: { tone: 'danger', label: 'Closed' },
    approved: { tone: 'ok', label: 'Approved' },
    authorized: { tone: 'info', label: 'Held' },
    refunded: { tone: 'ok', label: 'Refunded' },
    captured: { tone: 'warn', label: 'Captured' },
    pending: { tone: 'warn', label: 'Pending' }
  };

  function chip(status, label) {
    var meta = CHIP_MAP[status] || { tone: 'neutral', label: status || '—' };
    return '<span class="chip ' + meta.tone + '">' + escapeHtml(label || meta.label) + '</span>';
  }

  function battery(level) {
    var value = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    var tone = value >= 60 ? 'ok' : value >= 30 ? 'warn' : 'danger';
    return '<span class="battery"><span class="battery-track"><span class="battery-fill ' + tone +
      '" style="width:' + value + '%"></span></span><span class="battery-text">' + value + '%</span></span>';
  }

  function pageHead(options) {
    var opts = options || {};
    return '<div class="page-head">' +
      '<div class="page-head-text">' +
      (opts.eyebrow ? '<div class="eyebrow">' + escapeHtml(opts.eyebrow) + '</div>' : '') +
      '<h1 class="page-title">' + escapeHtml(opts.title || '') + '</h1>' +
      (opts.subtitle ? '<p class="page-sub">' + opts.subtitle + '</p>' : '') +
      '</div>' +
      (opts.actions ? '<div class="page-actions">' + opts.actions + '</div>' : '') +
      '</div>';
  }

  function empty(options) {
    var opts = options || {};
    return '<div class="empty">' +
      '<div class="empty-icon">' + icon(opts.icon || 'info', 24) + '</div>' +
      '<h3>' + escapeHtml(opts.title || 'Nothing here yet') + '</h3>' +
      '<p>' + escapeHtml(opts.message || '') + '</p>' +
      (opts.action || '') +
      '</div>';
  }

  /* --------------------------------------------------------------- toasts */

  function toast(message, type, title) {
    var host = document.getElementById('toast-host');
    if (!host) { return; }
    var kind = type || 'ok';
    var titles = { ok: 'Done', warn: 'Heads up', danger: 'Something went wrong', info: 'Info' };
    var icons = { ok: 'check', warn: 'alert', danger: 'alert', info: 'info' };
    var element = document.createElement('div');
    element.className = 'toast ' + kind;
    element.setAttribute('role', 'status');
    element.innerHTML =
      '<span class="toast-icon">' + icon(icons[kind] || 'info', 17) + '</span>' +
      '<div class="toast-copy"><strong>' + escapeHtml(title || titles[kind] || 'Info') + '</strong>' +
      '<span>' + escapeHtml(message) + '</span></div>' +
      '<button type="button" class="toast-close" aria-label="Dismiss notification">' +
      icon('x', 14) + '</button>';

    function remove() {
      if (!element.parentNode) { return; }
      element.classList.add('leaving');
      setTimeout(function () {
        if (element.parentNode) { element.parentNode.removeChild(element); }
      }, 180);
    }

    element.querySelector('.toast-close').addEventListener('click', remove);
    host.appendChild(element);

    var all = host.querySelectorAll('.toast');
    if (all.length > 4) { host.removeChild(all[0]); }

    setTimeout(remove, 4400);
  }

  /* --------------------------------------------------------------- modals */

  function openModal(options) {
    var opts = options || {};
    var root = document.getElementById('modal-root');
    if (!root) {
      return { close: function () {}, setBody: function () {}, setActions: function () {}, setTitle: function () {} };
    }
    if (activeModal) { activeModal.close(); }

    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    var sizeClass = opts.size === 'lg' ? ' modal-lg' : opts.size === 'sm' ? ' modal-sm' : '';
    backdrop.innerHTML =
      '<div class="modal' + sizeClass + '" role="dialog" aria-modal="true" aria-labelledby="pb-modal-title">' +
      '<div class="modal-head">' +
      '<div class="modal-head-text">' +
      '<h2 id="pb-modal-title" class="modal-title"></h2>' +
      '<p class="modal-sub"></p>' +
      '</div>' +
      '<button type="button" class="icon-btn modal-close" aria-label="Close dialog">' + icon('x', 16) + '</button>' +
      '</div>' +
      '<div class="modal-body"></div>' +
      '<div class="modal-foot"></div>' +
      '</div>';

    var modalEl = backdrop.querySelector('.modal');
    var titleEl = backdrop.querySelector('.modal-title');
    var subEl = backdrop.querySelector('.modal-sub');
    var bodyEl = backdrop.querySelector('.modal-body');
    var footEl = backdrop.querySelector('.modal-foot');
    var closeBtn = backdrop.querySelector('.modal-close');
    var closed = false;

    titleEl.textContent = opts.title || 'Dialog';
    subEl.innerHTML = opts.subtitle || '';
    subEl.style.display = opts.subtitle ? '' : 'none';
    bodyEl.innerHTML = opts.body || '';

    function close() {
      if (closed) { return; }
      closed = true;
      document.removeEventListener('keydown', onKey);
      if (backdrop.parentNode) { backdrop.parentNode.removeChild(backdrop); }
      document.body.classList.remove('modal-open');
      if (activeModal === handle) { activeModal = null; }
      if (typeof opts.onClose === 'function') { opts.onClose(); }
    }

    function setBody(html) {
      bodyEl.innerHTML = html;
    }

    function setTitle(title, subtitle) {
      titleEl.textContent = title || '';
      subEl.innerHTML = subtitle || '';
      subEl.style.display = subtitle ? '' : 'none';
    }

    function setActions(actions) {
      footEl.innerHTML = '';
      var list = actions || [];
      if (!list.length) {
        footEl.style.display = 'none';
        return;
      }
      footEl.style.display = '';
      list.forEach(function (action) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn ' + (action.kind || 'ghost') + (action.small ? ' sm' : '');
        if (action.id) { button.id = action.id; }
        button.textContent = action.label;
        button.addEventListener('click', function () {
          if (typeof action.onClick === 'function') {
            action.onClick(handle);
          } else if (action.close !== false) {
            handle.close();
          }
        });
        footEl.appendChild(button);
      });
    }

    var handle = {
      el: modalEl,
      close: close,
      setBody: setBody,
      setActions: setActions,
      setTitle: setTitle
    };

    closeBtn.addEventListener('click', function () {
      if (opts.dismissible !== false) { close(); }
    });
    backdrop.addEventListener('mousedown', function (event) {
      if (event.target === backdrop && opts.dismissible !== false) { close(); }
    });
    function onKey(event) {
      if (event.key === 'Escape' && opts.dismissible !== false) { close(); }
    }
    document.addEventListener('keydown', onKey);

    setActions(opts.actions && opts.actions.length ? opts.actions : [{ label: 'Close', kind: 'ghost' }]);

    if (root.firstChild) {
      while (root.firstChild) { root.removeChild(root.firstChild); }
    }
    root.appendChild(backdrop);
    document.body.classList.add('modal-open');
    activeModal = handle;

    setTimeout(function () {
      if (closed) { return; }
      var focusable = modalEl.querySelector('input, select, textarea, button.btn.primary');
      if (focusable) { focusable.focus(); }
    }, 40);

    return handle;
  }

  function confirm(options) {
    var opts = options || {};
    return new Promise(function (resolve) {
      var settled = false;
      function finish(value) {
        if (settled) { return; }
        settled = true;
        resolve(value);
      }
      openModal({
        title: opts.title || 'Are you sure?',
        subtitle: opts.message || '',
        body: opts.body || '',
        size: 'sm',
        actions: [
          {
            label: opts.cancelLabel || 'Cancel',
            kind: 'ghost',
            onClick: function (handle) {
              finish(false);
              handle.close();
            }
          },
          {
            label: opts.confirmLabel || 'Confirm',
            kind: opts.danger ? 'danger' : 'primary',
            onClick: function (handle) {
              finish(true);
              handle.close();
            }
          }
        ],
        onClose: function () { finish(false); }
      });
    });
  }

  /* ---------------------------------------------------------------- routing */

  function parseHash() {
    var raw = global.location.hash || '#/login';
    var hash = raw.charAt(0) === '#' ? raw.slice(1) : raw;
    var query = {};
    var queryIndex = hash.indexOf('?');
    var path = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash;
    if (queryIndex >= 0) {
      hash.slice(queryIndex + 1).split('&').forEach(function (pair) {
        if (!pair) { return; }
        var equals = pair.indexOf('=');
        var key = equals >= 0 ? pair.slice(0, equals) : pair;
        var value = equals >= 0 ? pair.slice(equals + 1) : '';
        try {
          query[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
        } catch (error) {
          query[key] = value;
        }
      });
    }
    if (!path) { path = '/'; }
    return { path: path, query: query, raw: raw };
  }

  function go(path) {
    var target = String(path || '');
    if (target.charAt(0) !== '#') { target = '#' + target; }
    global.location.hash = target;
  }

  function setPageTitle(title) {
    global.document.title = title ? title + ' · PBRental' : 'PBRental — Power bank rental network';
  }

  UI.escapeHtml = escapeHtml;
  UI.esc = escapeHtml;
  UI.icon = icon;
  UI.money = money;
  UI.moneySigned = moneySigned;
  UI.currency = currency;
  UI.duration = duration;
  UI.clock = clock;
  UI.dateOnly = dateOnly;
  UI.timeOnly = timeOnly;
  UI.dateTime = dateTime;
  UI.since = since;
  UI.initials = initials;
  UI.chip = chip;
  UI.battery = battery;
  UI.pageHead = pageHead;
  UI.empty = empty;
  UI.toast = toast;
  UI.openModal = openModal;
  UI.confirm = confirm;
  UI.parseHash = parseHash;
  UI.go = go;
  UI.closeModal = function () {
    if (activeModal) { activeModal.close(); }
  };
  UI.setPageTitle = setPageTitle;
  UI.pad2 = pad2;

  global.UI = UI;
})(typeof window !== 'undefined' ? window : globalThis);
