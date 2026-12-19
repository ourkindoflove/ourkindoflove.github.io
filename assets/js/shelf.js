/*
 * 첫 화면 서가의 읽던 글 (_includes/shelf.html 과 한 쌍).
 * 글 읽기 도우미(assets/js/reading.js)가 이 브라우저에 적어 둔 읽던 자리로
 *   1. 서가 아래의 "읽던 글" 한 줄: 모든 작품을 통틀어 가장 최근에 읽던 글.
 *   2. 책마다 「이어 읽기 N%」: 그 작품에서 가장 최근에 읽던 글(#shelf-works 의 주소 가운데서).
 * 서버로 보내는 것은 없다. 남은 자리가 없으면 아무것도 보이지 않는다(서가는 예전 그대로).
 * 비밀글은 #shelf-titles 에 없어서(글 모음에서 빠진다) 어느 쪽에도 나오지 않는다.
 */
(function () {
  'use strict';
  var line = document.getElementById('shelf-resume');
  var titles = document.getElementById('shelf-titles');
  if (!line || !titles) return;

  var saved;
  var names;
  try {
    saved = JSON.parse(localStorage.getItem('soyu-reading') || '{}');
    names = JSON.parse(titles.textContent);
  } catch (e) {
    return;
  }

  /* urls 가운데(없으면 모든 글에서) 가장 최근에 읽던 글. 공개 글(names 에 있는 글)만 본다. */
  function latest(urls) {
    var best = null;
    (urls || Object.keys(saved || {})).forEach(function (url) {
      var entry = saved && saved[url];
      if (!names[url] || !entry || !(entry[0] > 0)) return;
      if (!best || (entry[1] || 0) > (best.time || 0)) best = { url: url, ratio: entry[0], time: entry[1] };
    });
    return best;
  }

  function percent(ratio) {
    return Math.round(ratio * 100) + '%';
  }

  var best = latest();
  if (!best) return;

  var link = line.querySelector('.shelf-resume-link');
  link.href = best.url;
  link.textContent = names[best.url];
  line.querySelector('.shelf-resume-pct').textContent = percent(best.ratio);
  line.hidden = false;

  /* 책마다 */
  var works = {};
  try {
    works = JSON.parse((document.getElementById('shelf-works') || {}).textContent || '{}');
  } catch (e) {}

  Array.prototype.forEach.call(document.querySelectorAll('#shelf .shelf-item[data-work]'), function (item) {
    var resume = item.querySelector('.shelf-book-resume');
    var urls = works[item.getAttribute('data-work')];
    if (!resume || !Array.isArray(urls)) return;
    var here = latest(urls);
    if (!here) return;

    var pct = resume.querySelector('.shelf-book-resume-pct');
    if (pct) pct.textContent = percent(here.ratio);
    resume.href = here.url;
    /* 보이는 글자는 「이어 읽기 42%」, 마우스를 올리거나 소리로 들으면 글 제목까지 */
    resume.title = names[here.url];
    resume.setAttribute('aria-label', resume.textContent.replace(/\s+/g, ' ').trim() + ', ' + names[here.url]);
    resume.hidden = false;
  });
})();
