/*
 * 작품 페이지(_layouts/category.html, _includes/work-toc.html)의 도우미.
 *
 * 이어 읽기: 이 브라우저에 남은 읽던 자리(assets/js/reading.js 가 적는 localStorage 의 soyu-reading) 가운데
 * 이 작품의 글(차례에 있는 글)에서 가장 최근 것을 머리 아래에 「이어 읽기 42%」로 보여 준다.
 * 남은 자리가 없으면 아무것도 보이지 않는다. 서버로 보내는 것은 없다.
 *
 * 차례 순서: 머리의 「처음 올린 글부터」를 단추로 바꿔, 누를 때마다 아래 ORDERS 의 차례로 순서를 바꾼다.
 * 종류(이야기·조각·여백) 묶음마다 제 차례만 뒤집고, 묶음의 차례와 맨 위의 묶음 링크는 그대로다.
 * 번호는 글에 붙어 다닌다(최근 올린 글부터면 <ol reversed> 처럼 큰 번호부터 거꾸로 센다).
 * 고른 순서는 이 기기에 하나만 기억한다(localStorage 의 soyu-work-order, 모든 작품에 같이 쓴다. 기본 순서면 지운다).
 * 스크립트가 없으면 차례는 지은 그대로(처음 올린 글부터)이고 글자도 단추가 아니다.
 */
(function () {
  'use strict';
  var root = document.getElementById('page-work');
  if (!root) return;

  /* ── 차례 순서 ──
     순서 하나에 한 줄. 이름(name)은 기기에 적는 값이자 _data/locales 의 shelf.orders 에서 글자를 찾는 열쇠다.
     맨 처음 것이 기본 순서(빌드가 그린 차례, 처음 올린 글부터)다.
       reversed: 기본 순서를 거꾸로(번호도 큰 것부터).
       sort: (나중에) 두 줄을 견주는 함수. 예: 이야기 속 날짜 순서라면 work-toc.html 의 <li> 에 날짜를 data- 로 적고
             여기에 { name: 'story', sort: function (a, b) { ... } } 한 줄과 shelf.orders 에 글자 한 줄을 더한다. */
  var ORDERS = [
    { name: 'oldest' },
    { name: 'newest', reversed: true }
  ];
  var ORDER_KEY = 'soyu-work-order';

  (function () {
    var html = document.documentElement;
    var button = root.querySelector('.work-order');
    var text = root.querySelector('.work-order-text');
    var status = root.querySelector('.work-order-status');
    var label = button && button.querySelector('.work-order-label');
    var lists = Array.prototype.map.call(root.querySelectorAll('ol.work-toc'), function (ol) {
      return { ol: ol, base: Array.prototype.slice.call(ol.children) };
    });
    var labels = {};
    try {
      labels = JSON.parse((button && button.getAttribute('data-orders')) || '{}') || {};
    } catch (e) {}
    var orders = ORDERS.filter(function (order) { return labels[order.name]; });
    if (!button || !label || !lists.length || orders.length < 2) {
      /* 단추를 세울 수 없으면 맨 위 스크립트가 적어 둔 순서도 거둬서, 차례를 지은 그대로 둔다. */
      html.removeAttribute('data-work-order');
      return;
    }

    function find(name) {
      for (var i = 0; i < orders.length; i++) if (orders[i].name === name) return orders[i];
      return null;
    }

    var current = orders[0];

    function apply(order) {
      lists.forEach(function (list) {
        var items = list.base.slice();
        if (order.sort) items.sort(order.sort);
        if (order.reversed) items.reverse();
        items.forEach(function (li) { list.ol.appendChild(li); });
        if (order.reversed) {
          /* 번호는 스타일의 셈(counter)으로 단다. 거꾸로 셀 때는 글 수 + 1 에서 시작해 하나씩 뺀다. */
          list.ol.setAttribute('reversed', '');
          list.ol.style.counterReset = 'work ' + (items.length + 1);
        } else {
          list.ol.removeAttribute('reversed');
          list.ol.style.counterReset = '';
        }
        list.ol.classList.add('is-ordered');
      });
      current = order;
      label.textContent = labels[order.name];
      if (order === orders[0]) html.removeAttribute('data-work-order');
      else html.setAttribute('data-work-order', order.name);
    }

    function save(order) {
      try {
        if (order === orders[0]) localStorage.removeItem(ORDER_KEY);
        else localStorage.setItem(ORDER_KEY, order.name);
      } catch (e) {}
    }

    var stored = null;
    try {
      stored = find(localStorage.getItem(ORDER_KEY));
    } catch (e) {}
    if (stored && stored !== orders[0]) apply(stored);
    else html.removeAttribute('data-work-order');

    button.addEventListener('click', function () {
      var next = orders[(orders.indexOf(current) + 1) % orders.length];
      apply(next);
      save(next);
      /* 단추의 글자가 지금 순서다. 소리로 듣는 독자에게 바뀐 순서를 한 번 알린다. */
      if (status) status.textContent = labels[next.name];
    });

    if (text) text.hidden = true;
    button.hidden = false;
  })();

  /* ── 이어 읽기 ── */
  (function () {
    var box = root.querySelector('.work-resume');
    var link = box && box.querySelector('.work-resume-link');
    if (!link) return;

    var saved;
    try {
      saved = JSON.parse(localStorage.getItem('soyu-reading') || '{}');
    } catch (e) {
      return;
    }
    if (!saved || typeof saved !== 'object') return;

    var best = null;
    Array.prototype.forEach.call(root.querySelectorAll('.work-toc a[href]'), function (a) {
      var url = a.getAttribute('href');
      var entry = saved[url];
      if (!entry || !(entry[0] > 0)) return;
      if (!best || (entry[1] || 0) > (best.time || 0)) {
        var title = a.querySelector('.work-toc-title');
        best = { url: url, ratio: entry[0], time: entry[1], title: (title || a).textContent.trim() };
      }
    });
    if (!best) return;

    var pct = link.querySelector('.work-resume-pct');
    if (pct) pct.textContent = Math.round(best.ratio * 100) + '%';
    link.href = best.url;
    /* 보이는 글자는 「이어 읽기 42%」, 마우스를 올리거나 소리로 들으면 글 제목까지 */
    link.title = best.title;
    link.setAttribute('aria-label', link.textContent.replace(/\s+/g, ' ').trim() + ', ' + best.title);
    box.hidden = false;
  })();
})();
