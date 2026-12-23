/*
 * 비밀글의 문 (_layouts/locked.html, _plugins/locked-posts.rb 와 한 쌍).
 *
 * 암호로 열쇠를 만들고(PBKDF2), 잠긴 덩어리(assets/locked/*.bin)를 풀어(AES-GCM)
 * 이 화면을 푼 글로 통째로 바꿔 그린다. 푼 글은 보통 글과 똑같은 화면이라
 * 이어 읽기, 글자 크기, 그림 크게 보기가 그대로 움직인다.
 *
 * 그림도 잠겨 있다. 글 속 "locked-asset:<이름>" 자리에, 풀어서 만든 임시 주소(blob:)를 넣는다.
 *
 * 열쇠는 이 탭이 열려 있는 동안 기억한다(sessionStorage). "이 기기에서 기억하기"를
 * 켜면 localStorage 에도 둔다. 암호 자체는 어디에도 적지 않는다. 서버로 보내는 것은 없다.
 * "다시 잠그기"는 기억해 둔 열쇠를 지운다.
 */
(function () {
  'use strict';

  var STORE = 'soyu-locked-key';
  var TOKEN = /locked-asset:([0-9a-f]{20})/g;
  var ORIGIN = 'locked-origin:';

  function read(store) {
    try { return store.getItem(STORE); } catch (e) { return null; }
  }
  function write(store, value) {
    try { store.setItem(STORE, value); } catch (e) {}
  }
  function forget() {
    try { sessionStorage.removeItem(STORE); } catch (e) {}
    try { localStorage.removeItem(STORE); } catch (e) {}
  }

  /* 푼 화면의 "다시 잠그기" 단추 */
  document.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[data-locked-forget]') : null;
    if (!button) return;
    forget();
    location.href = button.getAttribute('data-locked-forget') || location.href;
  });

  var door = document.getElementById('locked-door');
  if (!door) return;

  var form = door.querySelector('.locked-form');
  var status = door.querySelector('.locked-status');
  var input = form.querySelector('input[name="passphrase"]');
  var remember = form.querySelector('input[name="remember"]');
  var submit = form.querySelector('button[type="submit"]');
  var base = door.getAttribute('data-src').replace(/[^/]+$/, '');

  function say(text) { status.textContent = text || ''; }
  function ask(message) {
    form.hidden = false;
    submit.disabled = false;
    say(message);
    try { input.focus(); } catch (e) {}
  }

  if (!window.crypto || !crypto.subtle || !window.TextEncoder) {
    say(door.getAttribute('data-unsupported'));
    return;
  }

  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return out;
  }
  function fromHex(text) {
    var bytes = new Uint8Array(text.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.substr(i * 2, 2), 16);
    return bytes;
  }

  function deriveKey(passphrase) {
    var text = passphrase.normalize ? passphrase.normalize('NFC') : passphrase;
    return crypto.subtle.importKey('raw', new TextEncoder().encode(text.trim()), 'PBKDF2', false, ['deriveBits'])
      .then(function (material) {
        return crypto.subtle.deriveBits({
          name: 'PBKDF2',
          hash: 'SHA-256',
          salt: fromHex(door.getAttribute('data-salt')),
          iterations: parseInt(door.getAttribute('data-iter'), 10)
        }, material, 256);
      })
      .then(function (bits) { return toHex(new Uint8Array(bits)); });
  }

  function importKey(hex) {
    return crypto.subtle.importKey('raw', fromHex(hex), 'AES-GCM', false, ['decrypt']);
  }

  /* 덩어리를 받아 푼다. 받지 못하면 'network', 열쇠가 틀리면 'key' 로 알린다. */
  function open(key, url) {
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('network');
      return response.arrayBuffer();
    }, function () {
      throw new Error('network');
    }).then(function (sealed) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12) }, key, sealed.slice(12))
        .catch(function () { throw new Error('key'); });
    });
  }

  function fill(text, urls) {
    return text.replace(TOKEN, function (whole, name) { return urls[name] || whole; })
      .split(ORIGIN).join(location.origin);
  }

  /* 한 번에 네 개씩 푼다. */
  function each(names, worker) {
    var next = 0;
    function run() {
      if (next >= names.length) return Promise.resolve();
      var name = names[next++];
      return worker(name).then(run);
    }
    var lanes = [];
    for (var i = 0; i < 4; i++) lanes.push(run());
    return Promise.all(lanes);
  }

  function unlock(hex) {
    var urls = {};
    return importKey(hex).then(function (key) {
      return open(key, door.getAttribute('data-src')).then(function (plain) {
        var bundle = JSON.parse(new TextDecoder().decode(plain));
        var assets = bundle.assets || {};
        var names = Object.keys(assets);
        var plainNames = names.filter(function (name) { return !assets[name].h; });
        var htmlNames = names.filter(function (name) { return assets[name].h; });
        var done = 0;

        function progress() {
          if (names.length) say(door.getAttribute('data-assets') + ' (' + done + '/' + names.length + ')');
        }
        progress();

        return each(plainNames, function (name) {
          return open(key, base + name + '.bin').then(function (data) {
            urls[name] = URL.createObjectURL(new Blob([data], { type: assets[name].t }));
            done++;
            progress();
          });
        }).then(function () {
          /* 통째 HTML 작품: 그 안의 그림 자리부터 채운 뒤 임시 주소를 만든다. */
          return each(htmlNames, function (name) {
            return open(key, base + name + '.bin').then(function (data) {
              var html = fill(new TextDecoder().decode(data), urls);
              urls[name] = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
              done++;
              progress();
            });
          });
        }).then(function () {
          return fill(bundle.html, urls);
        });
      });
    });
  }

  function show(html) {
    document.open();
    document.write(html);
    document.close();
  }

  function attempt(hex, fromStore) {
    say(door.getAttribute('data-working'));
    return unlock(hex).then(function (html) {
      write(sessionStorage, hex);
      if (remember.checked) write(localStorage, hex);
      show(html);
    }, function (error) {
      if (error && error.message === 'key') {
        if (fromStore) { forget(); ask(''); } else { ask(door.getAttribute('data-wrong')); input.select(); }
      } else {
        ask(door.getAttribute('data-failed'));
      }
    });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!input.value.trim()) return;
    submit.disabled = true;
    say(door.getAttribute('data-working'));
    deriveKey(input.value).then(function (hex) { return attempt(hex, false); }, function () {
      ask(door.getAttribute('data-unsupported'));
    });
  });

  var saved = read(sessionStorage) || read(localStorage);
  if (saved && /^[0-9a-f]{64}$/.test(saved)) {
    attempt(saved, true);
  } else {
    ask('');
  }
})();
