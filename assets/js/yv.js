/*
 * 두 말로 읽는 글(.yv): 읽을 말 고르기 (2026-12-19)
 *
 * 원문(영어)과 번역(한국어)을 문단마다 짝지어 실은 글에서, 글 머리의 세 단추로 읽을 말을 고른다.
 *   번갈아(both, 처음 값) / 한국어만(ko) / 원문만(en)
 * - 고른 말은 이 기기에만 기억한다(localStorage 의 soyu-yv-lang, 번갈아는 지운다). 모든 글에 같이 쓴다.
 * - 고른 말을 <html data-yv-lang>에 적으면 스타일(_sass/bilingual/_modes.scss)이 다른 말을 숨긴다.
 *   글을 열 때는 _layouts/post.html 의 짧은 스크립트가 본문을 그리기 전에 먼저 적는다(한 번 다 보였다가 숨는 일이 없게).
 *   이 파일은 단추의 눌림 표시, 누를 때 바꾸기, 바꿔도 읽던 문단이 제자리에 있게 하는 일만 한다.
 * - 스크립트가 없으면 두 말이 다 보이고 단추 줄은 숨어 있다.
 * - 원문만 볼 때 검색 결과를 눌러 오면: 찾은 글자는 숨긴 한국어에 있어서 브라우저가 찾아가지 못한다.
 *   그래서 같은 문단의 원문으로 데려가고 잠깐 형광펜을 칠한다. 고른 말은 바꾸지 않는다.
 *   어느 글자를 찾았는지는 검색창(_includes/search-loader.html)이 sessionStorage 의 soyu-search-find 에 남긴다.
 *
 * 문단 번호와 표시는 CSS 가 그리고, 본문의 글자는 하나도 고치지 않는다. 그래서 이어 읽기(assets/js/reading.js)의
 * 글자 닻은 말을 바꿔도 그대로이고, 숨긴 말에 닻이 있으면 reading.js 가 같은 문단의 보이는 말로 간다.
 * 서버로 보내는 것은 없다.
 */
(function () {
  'use strict';

  var root = document.documentElement;
  var content = document.querySelector('article .content');
  if (!content || !content.querySelector('.yv')) return;

  var KEY = 'soyu-yv-lang';
  var FIND = 'soyu-search-find';
  var HIT = 'soyu-search-hit'; /* 검색창이 쓰는 형광펜과 같은 이름(assets/css 의 ::highlight) */
  var MODES = { both: true, ko: true, en: true };
  var buttons = Array.prototype.slice.call(content.querySelectorAll('.yv-switch button[data-yv-lang]'));

  function current() {
    var mode = root.getAttribute('data-yv-lang');
    return MODES[mode] ? mode : 'both';
  }

  function mark() {
    var now = current();
    buttons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-yv-lang') === now));
    });
  }

  function scrollNow(y) {
    try {
      window.scrollTo({ top: y, behavior: 'instant' });
    } catch (e) {
      window.scrollTo(0, y);
    }
  }

  /* 화면의 위쪽 끝. 휴대폰에서는 맨 위 줄이 화면에 붙어 있을 때가 있어 그 아래부터 본다. */
  function topLine() {
    var bar = document.getElementById('topbar-wrapper');
    if (!bar) return 0;
    var style = getComputedStyle(bar);
    if (style.position !== 'sticky' && style.position !== 'fixed') return 0;
    return Math.max(0, bar.getBoundingClientRect().bottom);
  }

  /* 화면 위쪽 끝에 걸린 문단(또는 그 아래 첫 문단)과 그 위치 */
  function topPair() {
    var line = topLine();
    var pairs = content.querySelectorAll('.yv-pair');
    for (var i = 0; i < pairs.length; i++) {
      var box = pairs[i].getBoundingClientRect();
      if (box.height && box.bottom > line + 1) return { el: pairs[i], top: box.top, line: line };
    }
    return null;
  }

  function setMode(mode) {
    if (!MODES[mode] || mode === current()) return;
    var keep = topPair();

    root.setAttribute('data-yv-lang', mode);
    try {
      if (mode === 'both') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch (e) {}
    mark();

    /* 바꾸기 전에 화면 위쪽에 있던 문단을 같은 높이에 다시 놓는다.
       그 문단이 위로 반쯤 지나가 있었는데 짧아져서 화면 밖으로 사라지면, 문단의 첫머리를 화면 위쪽 끝에 놓는다. */
    if (keep) {
      var box = keep.el.getBoundingClientRect();
      var want = keep.top;
      if (keep.top < keep.line && keep.top + box.height < keep.line + 24) want = keep.line;
      if (Math.abs(box.top - want) >= 1) scrollNow(Math.round(window.scrollY + box.top - want));
    }
    /* 글 길이가 바뀌었으니 진행 막대와 「가」 판의 자리(reading.js)를 다시 재게 한다. */
    window.dispatchEvent(new Event('resize'));
  }

  buttons.forEach(function (button) {
    button.addEventListener('click', function () {
      setMode(button.getAttribute('data-yv-lang'));
    });
  });
  mark();

  /* ── 원문만 볼 때 검색 결과로 온 경우 ── */
  function flat(text) {
    return text.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /* 색인의 본문(한국어, 러시아어, 풀이)에서 찾은 글자가 처음 나오는 곳. 숨긴 한국어면 그 문단의 원문을 돌려준다. */
  function hiddenHit(text) {
    var needle = flat(text);
    if (!needle) return null;
    var parts = content.querySelectorAll('.yv .yv-ko, .yv .yv-ru, .yv .yv-gloss');
    for (var i = 0; i < parts.length; i++) {
      if (flat(parts[i].textContent).indexOf(needle) < 0) continue;
      if (parts[i].getClientRects().length) return null; /* 보이는 글자다. 브라우저가 찾아간다. */
      var pair = parts[i].closest('.yv-pair');
      var twin = pair && pair.querySelector('.yv-en');
      return twin && twin.getClientRects().length ? twin : null;
    }
    return null;
  }

  function showTwin(twin) {
    var y = Math.max(0, Math.round(window.scrollY + twin.getBoundingClientRect().top - window.innerHeight * 0.3));
    scrollNow(y);
  }

  function fromSearch() {
    var note = null;
    try {
      note = JSON.parse(sessionStorage.getItem(FIND) || 'null');
      sessionStorage.removeItem(FIND);
    } catch (e) {}
    /* 이 글로 막(30초 안에) 온 것만 본다. */
    if (!note || note[0] !== location.pathname || !note[1] || !(Date.now() - Number(note[2]) < 30000)) return;
    if (current() !== 'en') return; /* 번갈아·한국어만: 한국어가 보이니 브라우저의 글자 찾아가기에 맡긴다. */

    var twin = hiddenHit(String(note[1]));
    if (!twin) return;
    showTwin(twin);

    if (window.CSS && CSS.highlights && typeof Highlight === 'function') {
      var range = document.createRange();
      range.selectNodeContents(twin);
      CSS.highlights.set(HIT, new Highlight(range));
      setTimeout(function () { CSS.highlights.delete(HIT); }, 2600);
    }

    /* 글꼴이나 브라우저의 자리 되살리기로 자리가 밀리면, 다 실린 뒤 한 번 더 맞춘다. 읽는 이가 손대면 그만둔다. */
    var touched = false;
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (name) {
      window.addEventListener(name, function () { touched = true; }, { passive: true, once: true });
    });
    var again = function () { if (!touched) showTwin(twin); };
    if (document.readyState === 'complete') setTimeout(again, 0);
    else window.addEventListener('load', function () { setTimeout(again, 0); });
  }

  fromSearch();
})();
