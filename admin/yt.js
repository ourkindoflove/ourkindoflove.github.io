// admin/yt.js — admin/yt.html 의 스크립트: 영상 번호(v)와 시작 초(start)만 받아 유튜브 상자를 만든다.
// 번호가 영문·숫자·-·_ 11자가 아니거나 시작 초가 숫자가 아니면 아무것도 부르지 않는다.
(function () {
  'use strict';
  var query = new URLSearchParams(location.search);
  var id = query.get('v') || '';
  var start = query.get('start') || '';
  if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !/^[0-9]{0,6}$/.test(start)) {
    var note = document.createElement('p');
    note.textContent = '영상 번호를 읽지 못했어요.';
    document.body.appendChild(note);
    return;
  }
  var host = query.get('nc') === '1' ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
  var frame = document.createElement('iframe');
  frame.src = host + '/embed/' + id + (start ? '?start=' + Number(start) : '');
  frame.title = 'YouTube';
  frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  document.body.appendChild(frame);
})();
