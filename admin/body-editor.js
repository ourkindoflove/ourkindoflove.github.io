// admin/body-editor.js — Sveltia 편집 화면의 본문 칸.
//
// 본문은 HTML을 적힌 그대로 저장한다. 이 칸은 그 원문을 세 가지 모습으로 보여 준다.
//   보이는 대로  블로그에 보이는 모습 그대로 띄우고, 글자를 눌러 바로 고친다.
//   HTML         색이 입혀진 코드 편집기(lib/codemirror.js, 처음 열 때 받는다).
//   찾아 바꾸기  본문의 글자에서만 찾아 바꾼다. 태그와 속성은 건드리지 않는다.
// 그리고 「그림 넣기」: 누른 자리에 그림을 올려 넣는다.
// 「보이는 대로」에서 그림을 누르면 아래에 줄이 떠서 그림의 폭(%)을 바꾼다. 그 그림 태그의 폭 값만 바뀐다.
// 누르는 것(선택지, 상태창 대사, 접는 제목) 안의 글자는 누르면 그것이 원래 하던 일을 하고, 아래에 「이 글자 고치기」 줄이 뜬다.
// 한 줄(문단)의 글자를 다 지우면 그 줄의 빈 껍데기(<p></p>)도 함께 빠진다(emptyLine).
//
// 가장 중요한 약속: 고친 글자만 원문의 그 자리에 바꿔 넣고, 나머지는 한 글자도 바꾸지 않는다.
// 브라우저가 그린 화면(DOM)을 다시 HTML로 적어 저장하면 따옴표, 빈칸, 태그 모양이 통째로 바뀌어
// 로그 글이 망가진다. 그래서 그렇게 하지 않고, 원문에서 "태그 밖의 글자 토막"이 어디서 어디까지인지
// 적어 두었다가(scan), 화면의 글자 마디와 차례대로 짝을 짓는다(align). 화면에서 글자를 고치면
// 그 토막의 바뀐 부분만 원문에 반영한다(applyEdit). 짝을 짓지 못한 글자는 화면에서 고칠 수 없고,
// HTML 칸에서 고친다.
//
// 화면은 액자(iframe) 안에 그린다. 글이 가진 <style>이 편집 화면으로 새지 않고, 스크립트는 돌지 않는다.

/* global CMS, createClass, h */
(function () {
  'use strict';

  var HERE = (document.currentScript && document.currentScript.src) || '';
  var BASE = HERE.replace(/[^/]*$/, '');
  var BLOG_CSS = '/assets/css/jekyll-theme-chirpy.css';
  var FONT_CSS = 'https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&display=swap';
  var STANDALONE = /^\s*(?:<!doctype\s+html|<html[\s>])/i; // 통째 HTML 작품 (_plugins/standalone-works.rb)
  var MARKER = /\\?\[\s*삽화\s*(\d+)\s*\\?\]/g; // (_plugins/post-illustrations.rb)
  var MD_IMAGE = /!\[([^\]\n]*)\]\(\s*([^\s()]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g; // (_plugins/markdown-image-rescue.rb)

  /* ───────── 원문 읽기 ───────── */

  // 안의 내용이 글자가 아닌 태그. 닫는 태그까지 통째로 건너뛴다.
  var RAW_TEXT = { script: 1, style: 1, textarea: 1, title: 1, xmp: 1, iframe: 1, noembed: 1, noframes: 1 };
  var LETTER = /[A-Za-z]/;
  var SPACE = /\s/;

  // 태그 하나의 끝(> 다음 자리)을 찾는다. 따옴표로 싼 속성값 안의 > 는 끝이 아니다.
  function tagEnd(source, at) {
    var n = source.length;
    var i = at;
    while (i < n && !SPACE.test(source.charAt(i)) && source.charAt(i) !== '>' && source.charAt(i) !== '/') i++;
    while (i < n) {
      var c = source.charAt(i);
      if (c === '>') return i + 1;
      if (SPACE.test(c) || c === '/') { i++; continue; }
      while (i < n && !SPACE.test(source.charAt(i)) && '=>/'.indexOf(source.charAt(i)) < 0) i++; // 속성 이름
      while (i < n && SPACE.test(source.charAt(i))) i++;
      if (source.charAt(i) !== '=') continue;
      i++;
      while (i < n && SPACE.test(source.charAt(i))) i++;
      var quote = source.charAt(i);
      if (quote === '"' || quote === "'") {
        var close = source.indexOf(quote, i + 1);
        i = close < 0 ? n : close + 1;
      } else {
        while (i < n && !SPACE.test(source.charAt(i)) && source.charAt(i) !== '>') i++;
      }
    }
    return n;
  }

  // 원문에서 태그 밖의 글자 토막을 차례대로 찾는다: [{ start, end }]
  // tags 를 건네면 여는 태그의 자리도 거기에 모은다: [{ name, start, end }]
  function scan(source, tags) {
    var texts = [];
    var n = source.length;
    var i = 0;
    var textStart = 0;

    function cut(end, next) {
      if (end > textStart) texts.push({ start: textStart, end: end });
      i = next;
      textStart = next;
    }

    while (i < n) {
      var lt = source.indexOf('<', i);
      if (lt < 0) break;
      var next = source.charAt(lt + 1);

      if (source.startsWith('<!--', lt)) {
        var close = source.indexOf('-->', lt + 4);
        cut(lt, close < 0 ? n : close + 3);
      } else if (next === '!' || next === '?') {
        var gt = source.indexOf('>', lt);
        cut(lt, gt < 0 ? n : gt + 1);
      } else {
        var isEnd = next === '/';
        var nameStart = lt + (isEnd ? 2 : 1);
        if (!LETTER.test(source.charAt(nameStart))) {
          i = lt + 1; // 태그가 아닌, 글자로 쓰인 <
        } else {
          var nameEnd = nameStart;
          while (nameEnd < n && !SPACE.test(source.charAt(nameEnd)) && source.charAt(nameEnd) !== '>' && source.charAt(nameEnd) !== '/') nameEnd++;
          var name = source.slice(nameStart, nameEnd).toLowerCase();
          var end = tagEnd(source, nameStart);
          if (tags && !isEnd) tags.push({ name: name, start: lt, end: end });
          if (!isEnd && RAW_TEXT[name]) {
            var closer = new RegExp('</' + name + '(?=[\\s/>])', 'ig');
            closer.lastIndex = end;
            var found = closer.exec(source);
            end = found ? found.index : n;
          }
          cut(lt, end);
        }
      }
    }
    if (n > textStart) texts.push({ start: textStart, end: n });
    return texts;
  }

  /* ───────── 글자 토막 풀기 ─────────
     원문의 &hellip; 같은 이름표는 화면에서 글자 하나(…)다. 화면의 몇 번째 글자가 원문의 어디인지 알아야
     바뀐 부분만 바꿔 넣을 수 있다. from[k] = 화면 글자 k가 시작하는 원문 자리(토막 안에서). */

  var ENTITY = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);?/g;
  var decoder = document.createElement('textarea');

  function decodeEntity(raw) {
    decoder.innerHTML = raw;
    return decoder.value;
  }

  function decode(raw) {
    if (raw.indexOf('&') < 0) return { dec: raw, from: null };
    var dec = '';
    var from = [];
    var last = 0;
    var m;
    var k;
    ENTITY.lastIndex = 0;
    while ((m = ENTITY.exec(raw))) {
      for (k = last; k < m.index; k++) from.push(k);
      dec += raw.slice(last, m.index);
      var plain = decodeEntity(m[0]);
      if (plain === m[0]) {
        for (k = 0; k < m[0].length; k++) from.push(m.index + k);
      } else {
        for (k = 0; k < plain.length; k++) from.push(m.index);
      }
      dec += plain;
      last = m.index + m[0].length;
    }
    for (k = last; k < raw.length; k++) from.push(k);
    dec += raw.slice(last);
    return { dec: dec, from: from };
  }

  function makeToken(source, range) {
    var raw = source.slice(range.start, range.end);
    var d = decode(raw);
    return { start: range.start, end: range.end, raw: raw, dec: d.dec, from: d.from, node: null };
  }

  // 화면 글자 k가 시작하는 원문 자리(토막 안에서).
  function rawPos(token, k) {
    if (k >= token.dec.length) return token.raw.length;
    return token.from ? token.from[k] : k;
  }

  // 이름표 하나가 화면 글자 여러 개로 풀린 경우, 그 한가운데를 자르지 않게 경계를 민다.
  function snapDown(token, k) {
    if (!token.from) return k;
    while (k > 0 && k < token.dec.length && token.from[k] === token.from[k - 1]) k--;
    return k;
  }

  function snapUp(token, k) {
    if (!token.from) return k;
    while (k > 0 && k < token.dec.length && token.from[k] === token.from[k - 1]) k++;
    return k;
  }

  // 화면에서 친 글자를 원문에 넣을 모양으로. 줄바꿈과 끊기지 않는 빈칸(브라우저가 끼워 넣는다)은 보통 빈칸으로.
  function encodeText(text) {
    return text
      .replace(/[\r\n]+/g, ' ')
      .replace(/ /g, ' ')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // 블로그는 글을 지을 때 Liquid를 먼저 돌린다. 원문에 {{ 나 {% 가 있으면 Jekyll이 명령으로 읽어서
  // 「보이는 대로」에서 친 {{char}} 가 블로그에서 사라지거나 빌드가 멈춘다. 그래서 화면에서 친 글자가
  // 원문에 {{ 나 {% 를 새로 만들게 되면, 그 { 를 &#123; 로(앞이 { 인 % 는 &#37; 로) 적는다.
  // 브라우저와 Jekyll 모두 이 이름표를 { 로 보여 주니, 친 그대로 읽힌다. 다시 읽을 때도 화면에는 { 로 보인다(decode).
  // prev, next: 원문에서 넣을 자리 바로 앞과 바로 뒤의 글자. 이미 원문에 있던 글자는 바꾸지 않는다.
  function guardLiquid(text, prev, next) {
    if (text.indexOf('{') < 0 && !(prev === '{' && text.charAt(0) === '%')) return text;
    var out = '';
    var last = prev || '';
    for (var i = 0; i < text.length; i++) {
      var c = text.charAt(i);
      var after = i + 1 < text.length ? text.charAt(i + 1) : (next || '');
      var piece = c;
      if (c === '{' && (after === '{' || after === '%' || last === '{')) piece = '&#123;';
      else if (c === '%' && last === '{') piece = '&#37;';
      out += piece;
      last = piece.charAt(piece.length - 1);
    }
    return out;
  }

  function escapeAttr(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function isHigh(code) { return code >= 0xd800 && code <= 0xdbff; }

  /* ───────── 그림 태그 ─────────
     그림 크기를 바꿀 때도 약속은 같다: 그 그림 태그의 폭 값만 바꾸고 나머지는 그대로 둔다. */

  // BlogPush가 보내는 그림과 같은 꾸밈(폭만 다르다). 꾸밈이 없는 그림에 크기를 줄 때 이 모양으로 맞춘다.
  var IMAGE_STYLE = 'max-width:100%; height:auto; display:block; border-radius:10px; margin:0 auto;';
  var IMAGE_DEFAULT_WIDTH = 90;
  var STYLE_ATTR = /(\sstyle\s*=\s*)(["'])([\s\S]*?)\2/i;
  var WIDTH_RULE = /(^|;)(\s*width\s*:\s*)([^;]*)/i;

  function imageStyle(percent) {
    return 'width:' + percent + '%; ' + IMAGE_STYLE;
  }

  // 원문의 <img> 태그 자리: [{ start, end }]
  function imageTags(source) {
    var tags = [];
    scan(source, tags);
    return tags.filter(function (tag) { return tag.name === 'img'; });
  }

  // 태그 글자에서 속성값(따옴표 안의 원문 그대로)을 꺼낸다. 없으면 null.
  function attrValue(tag, name) {
    var m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
    if (!m) return null;
    return m[1] != null ? m[1] : m[2] != null ? m[2] : m[3];
  }

  // 그림 태그에 적힌 폭(%). 적혀 있지 않거나 %가 아니면 null.
  function imageWidth(tag) {
    var style = STYLE_ATTR.exec(tag);
    var rule = style ? WIDTH_RULE.exec(style[3]) : null;
    var m = rule ? /^\s*([0-9.]+)%/.exec(rule[3]) : null;
    return m ? parseFloat(m[1]) : null;
  }

  // 그림 태그의 폭을 percent(%)로 바꾼 새 태그 글자. 손댈 수 없는 모양이면 null.
  function setImageWidth(tag, percent) {
    var style = STYLE_ATTR.exec(tag);
    if (style) {
      var css = style[3];
      var rule = WIDTH_RULE.exec(css);
      var next = rule
        ? css.slice(0, rule.index) + rule[1] + rule[2] + percent + '%' + css.slice(rule.index + rule[0].length)
        : 'width:' + percent + '%; ' + css;
      return tag.slice(0, style.index) + style[1] + style[2] + next + style[2] + tag.slice(style.index + style[0].length);
    }
    if (/\sstyle\s*=/i.test(tag)) return null; // 따옴표 없는 style
    var close = /\s*\/?>$/.exec(tag);
    if (!close) return null;
    return tag.slice(0, close.index) + ' style="' + imageStyle(percent) + '"' + tag.slice(close.index);
  }

  // 그림을 지울 때 원문에서 빼낼 자리 [start, end). 그 <img> 태그만, 또는 그림만 감싼 삽화 묶음까지.
  // 삽화 묶음: 「그림 넣기」가 넣는 <span class="post-illust" style="display: block; …">나 BlogPush가 보내는
  // <span style="display: block; …"> 처럼, 안에 이 그림 태그 하나만(빈칸도 없이) 든 span. 그림이 빠지면 빈 칸만 남으니 함께 뺀다.
  // 그 밖의 것(앞뒤 빈칸, 줄바꿈, 다른 태그)은 건드리지 않는다. 「그림 넣기」는 빈칸 없이 넣으니, 넣고 지우면 원문이 그대로 돌아온다.
  function imageRemoval(source, start, end) {
    var tags = [];
    scan(source, tags);
    for (var i = 0; i < tags.length; i++) {
      var open = tags[i];
      if (open.end !== start || open.name !== 'span') continue;
      var close = /^<\/span\s*>/i.exec(source.slice(end, end + 16));
      var tag = source.slice(open.start, open.end);
      var cls = attrValue(tag, 'class') || '';
      var style = attrValue(tag, 'style') || '';
      if (close && (/(^|\s)post-illust(\s|$)/.test(cls) || /display\s*:\s*block/i.test(style))) {
        return { start: open.start, end: end + close[0].length };
      }
    }
    return { start: start, end: end };
  }

  /* ───────── 글자를 다 지운 줄 ─────────
     「보이는 대로」에서 한 줄(문단)의 글자를 다 지우면 글자만 빠지고 <p style="text-align:center"></p> 같은 빈 껍데기가
     원문에 남았다. 챗챈에서 옮긴 글의 잡담 줄을 지울 때마다 그랬다(2026-12-15에 고친 여덟 편 가운데 여섯 편).
     그래서 고친 글자를 반영할 때(commitEdit) 이번에 글자를 다 지운 줄이면 그 껍데기까지 뺀다. 묻지 않고 「되돌리기」로 되살린다.
     원래부터 비어 있던 줄(<p><br></p>, &nbsp; 같은 여백)은 누를 글자가 없어 고칠 수 없으니 건드릴 일이 없다. */

  // 한 줄로 치는 태그. 이 태그까지 뺀다.
  var LINE_TAG = { p: 1, li: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1 };
  // 줄 안에서 글자를 감싸는 꾸밈 태그. 그 안이 비었으면 함께 빠진다.
  var WRAP_TAG = { span: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, strike: 1, del: 1, ins: 1, font: 1, small: 1, big: 1, sub: 1, sup: 1, mark: 1, a: 1, code: 1 };
  var GAP = /[ \t\r\n\f]/; // 태그 사이에 있어도 되는 빈칸(&nbsp;는 여백으로 쓰는 글자라 넣지 않는다)

  // 글자를 다 지운 글자 토막(원문의 [start, end))을 감싼 줄을 찾는다. 뺄 자리 { start, end, names } 또는 null.
  // names: 화면에서 글자 마디부터 올라가며 만날 태그 이름(안쪽부터, 마지막이 줄).
  // 줄 안에 이 토막과 꾸밈 태그와 빈칸 말고 다른 것(그림, 영상, <br>, 주석, 다른 글자)이 있으면 null이다.
  // 줄이 원문에서 한 줄을 다 차지하면(앞뒤에 빈칸뿐이면) 그 줄의 들여쓰기와 줄바꿈까지 뺀다. 손으로 지울 때처럼 줄이 통째로 없어진다.
  function emptyLine(source, start, end) {
    if (/\S/.test(decode(source.slice(start, end)).dec)) return null;
    var tags = [];
    scan(source, tags);
    var opens = {};
    tags.forEach(function (tag) { opens[tag.end] = tag; });
    var n = source.length;
    var a = start;
    var b = end;
    var names = [];
    for (var depth = 0; depth < 8; depth++) {
      var before = a;
      while (before > 0 && GAP.test(source.charAt(before - 1))) before--;
      var after = b;
      while (after < n && GAP.test(source.charAt(after))) after++;
      var open = opens[before];
      if (!open || !(LINE_TAG[open.name] || WRAP_TAG[open.name])) return null;
      var close = /^<\/([A-Za-z][A-Za-z0-9]*)\s*>/.exec(source.slice(after, after + 24));
      if (!close || close[1].toLowerCase() !== open.name) return null;
      // 두 말로 읽는 글(.yv)의 문단(p.yv-en, p.yv-ko, p.yv-ru, p.yv-gloss, 권 머리)은 빼지 않는다. 짝(div.yv-pair)의 한쪽이 없어지면
      // 「한국어만」·「원문만」에서 그 문단이 통째로 사라지고 이어 읽기·검색의 짝도 어긋난다(02-blog.md 9번). 글자만 빠진다.
      if (/(^|\s)yv-/.test(attrValue(source.slice(open.start, open.end), 'class') || '')) return null;
      names.push(open.name);
      a = open.start;
      b = after + close[0].length;
      if (LINE_TAG[open.name]) return wholeLine(source, a, b, names);
    }
    return null;
  }

  // 줄 [a, b)가 원문의 한 줄을 다 차지하면 그 줄의 들여쓰기와 줄바꿈까지 넓힌다. 마지막 줄이면 앞의 줄바꿈을 뺀다.
  function wholeLine(source, a, b, names) {
    var n = source.length;
    var s = a;
    while (s > 0 && /[ \t]/.test(source.charAt(s - 1))) s--;
    var e = b;
    while (e < n && /[ \t]/.test(source.charAt(e))) e++;
    var out = { start: a, end: b, names: names };
    if (s === 0 || source.charAt(s - 1) === '\n') {
      if (source.startsWith('\r\n', e)) out = { start: s, end: e + 2, names: names };
      else if (source.charAt(e) === '\n') out = { start: s, end: e + 1, names: names };
      else if (e === n) {
        var c = s;
        if (c > 0) c--;
        if (c > 0 && source.charAt(c - 1) === '\r') c--;
        out = { start: c, end: n, names: names };
      }
    }
    // 빼고 나면 앞뒤 글자가 붙어 {{ 나 {% 가 되는 곳(블로그의 Liquid가 명령으로 읽는다)은 빼지 않는다.
    var joined = source.charAt(out.start - 1) + source.charAt(out.end);
    if (joined === '{{' || joined === '{%') return null;
    return out;
  }

  // 두 글에서 앞뒤로 같은 부분을 빼고, 달라진 가운데만 찾는다.
  function changedSpan(before, after) {
    var max = Math.min(before.length, after.length);
    var head = 0;
    while (head < max && before.charCodeAt(head) === after.charCodeAt(head)) head++;
    if (head > 0 && isHigh(before.charCodeAt(head - 1))) head--;
    var tail = 0;
    while (tail < max - head && before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)) tail++;
    if (tail > 0 && isHigh(before.charCodeAt(before.length - tail - 1))) tail--;
    return { from: head, to: before.length - tail, tail: tail };
  }

  /* ───────── 원문 한 벌 ─────────
     source(원문)와 tokens(글자 토막)를 함께 들고, 고칠 때마다 둘을 같이 맞춘다. */

  function Model(source) {
    this.load(source);
  }

  Model.prototype.load = function (source) {
    this.source = String(source == null ? '' : source);
    this.standalone = STANDALONE.test(this.source);
    var self = this;
    this.tokens = scan(this.source).map(function (range) { return makeToken(self.source, range); });
  };

  // 원문의 [from, to)를 text로 바꾼다. index번째 토막 안의 변화라고 알려 주면 뒤 토막들의 자리만 민다.
  Model.prototype.splice = function (from, to, text, index) {
    this.source = this.source.slice(0, from) + text + this.source.slice(to);
    var delta = text.length - (to - from);
    var token = this.tokens[index];
    token.end += delta;
    token.raw = this.source.slice(token.start, token.end);
    var d = decode(token.raw);
    token.dec = d.dec;
    token.from = d.from;
    for (var i = index + 1; i < this.tokens.length; i++) {
      this.tokens[i].start += delta;
      this.tokens[i].end += delta;
    }
  };

  // 태그 하나(글자 토막 밖)의 원문 [from, to)를 text로 바꾼다. 뒤 토막들의 자리만 민다.
  Model.prototype.retag = function (from, to, text) {
    this.source = this.source.slice(0, from) + text + this.source.slice(to);
    var delta = text.length - (to - from);
    for (var i = 0; i < this.tokens.length; i++) {
      if (this.tokens[i].start >= to) {
        this.tokens[i].start += delta;
        this.tokens[i].end += delta;
      }
    }
  };

  // 원문의 [from, to)를 뺀다(글자를 다 지운 줄). 토막의 번호는 그대로 두고 자리만 맞춘다.
  // 화면의 글자 마디와 토막의 짝(pairing)이 번호로 되어 있어서, 다시 그리지 않고 고치려면 번호가 그대로여야 한다.
  // 그 안에 있던 토막은 from 자리의 빈 토막이 되고, 걸친 토막(줄 앞의 들여쓰기, 줄바꿈)은 남은 글자만 가진다.
  Model.prototype.cut = function (from, to) {
    this.source = this.source.slice(0, from) + this.source.slice(to);
    var gone = to - from;
    var move = function (x) { return x <= from ? x : x >= to ? x - gone : from; };
    for (var i = 0; i < this.tokens.length; i++) {
      var token = this.tokens[i];
      var start = move(token.start);
      var end = move(token.end);
      var resized = end - start !== token.end - token.start;
      token.start = start;
      token.end = end;
      if (resized) {
        token.raw = this.source.slice(start, end);
        var d = decode(token.raw);
        token.dec = d.dec;
        token.from = d.from;
      }
    }
  };

  // index번째 토막의 화면 글자를 after로 바꾼다. 달라진 가운데만 원문에 반영한다. 바뀌었으면 true.
  Model.prototype.applyEdit = function (index, after) {
    var token = this.tokens[index];
    var before = token.dec;
    if (after === before) return false;
    var span = changedSpan(before, after);
    var a = snapDown(token, span.from);
    var b = snapUp(token, span.to);
    var middle = after.slice(a, after.length - (before.length - b));
    this.put(index, a, b, middle);
    return true;
  };

  // index번째 토막의 화면 글자 [a, b)를 text로 바꾼다(찾아 바꾸기).
  Model.prototype.replaceIn = function (index, a, b, text) {
    var token = this.tokens[index];
    this.put(index, snapDown(token, a), snapUp(token, b), text);
  };

  // 화면 글자 [a, b)(이름표 경계에 맞춘 것)를 친 글자 text로 바꿔 원문에 적는다.
  Model.prototype.put = function (index, a, b, text) {
    var token = this.tokens[index];
    var from = token.start + rawPos(token, a);
    var to = token.start + rawPos(token, b);
    var raw = guardLiquid(encodeText(text), this.source.charAt(from - 1), this.source.charAt(to));
    this.splice(from, to, raw, index);
  };

  // 화면 글자 자리 → 원문 자리.
  Model.prototype.sourceOffset = function (index, k) {
    var token = this.tokens[index];
    return token.start + rawPos(token, snapDown(token, Math.max(0, Math.min(k, token.dec.length))));
  };

  // 원문 자리가 든(또는 바로 뒤의) 토막 번호.
  Model.prototype.tokenAt = function (offset) {
    for (var i = 0; i < this.tokens.length; i++) {
      if (this.tokens[i].end >= offset && /\S/.test(this.tokens[i].dec)) return i;
    }
    return -1;
  };

  /* ───────── 액자에 그리기 ───────── */

  var FRAME_CSS = [
    'html[data-soyu-frame] { scroll-behavior: auto; }',
    'body.soyu-frame { margin: 0; padding: 14px 18px 48px; animation: none; }',
    'body.soyu-frame .content img { max-width: 100%; height: auto; }',
    'body.soyu-frame .content:empty::before { content: "본문이 비어 있어요"; color: #9aa1b3; font: 14px/1.6 sans-serif; }',
    '.soyu-edit { outline: 2px solid #365d90; outline-offset: 2px; border-radius: 2px; background: rgba(54, 93, 144, 0.08); cursor: text; }',
    '.soyu-decor { display: block; margin: 0.6em 0; padding: 0.5em; border: 1px dashed #c3c9d8; border-radius: 8px; text-align: center; font: 12px/1.5 sans-serif; color: #6c7183; -webkit-user-select: none; user-select: none; }',
    '.soyu-decor img { display: block; max-width: 100%; height: auto; margin: 0 auto 0.3em; }',
    '.soyu-picked { outline: 3px solid #365d90; outline-offset: 3px; }',
    // 그림 크기 줄과 「이 글자 고치기」 줄. 좌우 6px 안에서 글자만큼만 넓어지고 가운데에 놓인다.
    // 좁은 휴대폰(320~390px)에서 단추가 다 들어가지 않으면 줄을 바꿔 쌓고, 그래도 넘치면 줄 안에서 넘겨 본다.
    // 그래서 액자 밖으로 나가거나 잘리지 않는다.
    '.soyu-imgbar { position: fixed; left: 6px; right: 6px; bottom: 10px; width: fit-content; max-width: none; margin: 0 auto; z-index: 9999; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 2px; box-sizing: border-box; max-height: 40vh; overflow-y: auto; padding: 5px 8px; border-radius: 18px; background: #1f2a3d; color: #fff; font: 13px/1 sans-serif; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3); -webkit-user-select: none; user-select: none; }',
    '.soyu-imgbar .soyu-num { display: inline-flex; align-items: center; white-space: nowrap; }',
    '.soyu-imgbar button { all: unset; box-sizing: border-box; min-width: 42px; height: 36px; padding: 0 6px; border-radius: 999px; text-align: center; cursor: pointer; color: #fff; font: 13px/36px sans-serif; }',
    '.soyu-imgbar button[aria-pressed="true"] { background: #fff; color: #1f2a3d; }',
    '.soyu-imgbar button[data-remove] { color: #ffb8ac; }',
    '.soyu-imgbar button:focus-visible, .soyu-imgbar input:focus-visible { outline: 2px solid #9ec1ff; }',
    '.soyu-imgbar input { all: unset; box-sizing: border-box; width: 3.4em; height: 32px; margin-left: 4px; padding: 0 6px; border-radius: 8px; background: rgba(255, 255, 255, 0.16); color: #fff; font: 16px/32px sans-serif; text-align: right; -moz-appearance: textfield; }',
    '.soyu-imgbar input::-webkit-outer-spin-button, .soyu-imgbar input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }',
    '.soyu-imgbar .soyu-num span { padding: 0 4px 0 2px; }',
    // 줄이 뜬 동안 글 끝에 줄 높이만큼 빈자리를 둔다. 맨 끝의 그림이나 글자도 줄 위로 올려 볼 수 있게(placeBar).
    'html[data-soyu-bar] body.soyu-frame { padding-bottom: calc(var(--soyu-bar-room, 0px) + 24px); }',
    // 「이 글자 고치기」 줄은 그림 크기 줄과 같은 모양이다. 대사가 긴 단추는 말줄임표로 줄인다.
    '.soyu-textbar button { max-width: 100%; padding: 0 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.soyu-textbar button[data-pick] { margin: 2px; background: rgba(255, 255, 255, 0.14); }',
    '.soyu-textbar span { padding: 0 6px; opacity: 0.8; }',
    // 단추 안의 글자를 줄에서 골라 고치는 동안, 그 글자를 감싼 것들이 흐려지거나 숨지 않게 한다
    // (선택지는 상태창 위에 마우스가 있을 때만 보인다). 편집 화면의 액자에서만 쓰고 원문은 그대로다.
    '[data-soyu-reveal] { opacity: 1 !important; visibility: visible !important; pointer-events: auto !important; }',
    '@keyframes soyu-flash { from { background: #ffe08a; } to { background: transparent; } }',
    '.soyu-flash { animation: soyu-flash 1.6s ease-out; border-radius: 3px; }',
  ].join('\n');

  // 원문을 액자 문서로 감싼다. 원문 자체에는 손대지 않는다(통째 HTML 작품은 <head> 뒤에 몇 줄 끼울 뿐).
  function frameDocument(model) {
    // 편집 화면(admin/index.html)은 Sveltia가 Referer를 같은 곳에만 보내게(same-origin) 해 두어서, 액자 속 유튜브 상자에
    // Referer가 붙지 않고 유튜브가 재생을 거절했다(referrerpolicy 속성이 없는 상자, 예: 「羽化」). 액자 문서에서만
    // 브라우저 기본값(다른 곳에는 주소의 origin만)으로 돌린다. 블로그와 같은 셈이다. 원문은 그대로다.
    var guard = '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'">'
      + '<meta name="referrer" content="strict-origin-when-cross-origin">';
    var style = '<style data-soyu>' + FRAME_CSS + '</style>';
    if (model.standalone) {
      var extra = guard + '<base target="_blank">' + style;
      if (/<head[^>]*>/i.test(model.source)) return model.source.replace(/<head[^>]*>/i, function (head) { return head + extra; });
      if (/^\s*<!doctype[^>]*>/i.test(model.source)) return model.source.replace(/^\s*<!doctype[^>]*>/i, function (doctype) { return doctype + extra; });
      return extra + model.source;
    }
    return '<!doctype html><html lang="ko" data-mode="light" data-soyu-frame><head><meta charset="utf-8">' + guard
      + '<base target="_blank"><link rel="stylesheet" href="' + FONT_CSS + '"><link rel="stylesheet" href="' + BLOG_CSS + '">' + style
      + '</head><body class="soyu-frame"><main><article class="px-1"><div class="content">' + model.source
      + '</div></article></main></body></html>';
  }

  var SKIP_PARENT = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, TITLE: 1, XMP: 1, IFRAME: 1, NOEMBED: 1, NOFRAMES: 1, TEMPLATE: 1 };

  function textNodes(doc) {
    var root = doc.documentElement;
    var out = [];
    if (!root) return out;
    var walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, null);
    var node;
    while ((node = walker.nextNode())) {
      if (!/\S/.test(node.data)) continue;
      if (node.parentNode && SKIP_PARENT[node.parentNode.nodeName]) continue;
      out.push(node);
    }
    return out;
  }

  // 원문의 글자 토막과 화면의 글자 마디를 차례대로 짝짓는다. 내용이 똑같은 것끼리만 짝이 된다.
  // 브라우저가 글자를 옮기거나(표 안의 글자) 합친 곳에서는 몇 칸 앞을 내다보고 다시 맞춘다.
  function align(model, doc) {
    var nodes = textNodes(doc);
    var tokens = model.tokens;
    var visible = [];
    var i;
    for (i = 0; i < tokens.length; i++) {
      tokens[i].node = null;
      if (/\S/.test(tokens[i].dec)) visible.push(i);
    }

    var map = new Map(); // 글자 마디 → 토막 번호
    var LOOK = 8;
    var t = 0;
    var d = 0;
    while (t < visible.length && d < nodes.length) {
      var token = tokens[visible[t]];
      var node = nodes[d];
      if (token.dec === node.data) {
        token.node = node;
        map.set(node, visible[t]);
        t++; d++;
        continue;
      }
      var moved = false;
      var k;
      for (k = 1; k <= LOOK && !moved; k++) {
        if (t + k < visible.length && tokens[visible[t + k]].dec === node.data) { t += k; moved = true; }
        else if (d + k < nodes.length && nodes[d + k].data === token.dec) { d += k; moved = true; }
      }
      if (!moved) { t++; d++; }
    }
    return { map: map, total: visible.length, paired: map.size, nodes: nodes.length };
  }

  function caretAt(doc, x, y) {
    if (doc.caretPositionFromPoint) {
      var pos = doc.caretPositionFromPoint(x, y);
      return pos ? { node: pos.offsetNode, offset: pos.offset } : null;
    }
    if (doc.caretRangeFromPoint) {
      var range = doc.caretRangeFromPoint(x, y);
      return range ? { node: range.startContainer, offset: range.startOffset } : null;
    }
    return null;
  }

  // 누른 자리가 정말 그 글자 위인지(빈 곳을 눌러도 가장 가까운 글자가 잡히므로 확인한다).
  function pointOnNode(doc, node, x, y) {
    var range = doc.createRange();
    range.selectNodeContents(node);
    var rects = range.getClientRects();
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 4 && y <= r.bottom + 4) return true;
    }
    return false;
  }

  function assetUrl(getAsset, path) {
    if (!path || !getAsset) return path || '';
    try {
      var asset = getAsset(path);
      if (!asset) return path;
      return asset.url || String(asset);
    } catch (e) {
      return path;
    }
  }

  function plain(value) {
    return value && typeof value.toJS === 'function' ? value.toJS() : value;
  }

  /* ───────── 편집기 ───────── */

  var STYLE_ID = 'soyu-body-style';
  var UI_CSS = [
    // --soyu-sheet: 글을 펼치는 종이. 「보이는 대로」 액자처럼 편집 화면이 밤 모드여도 밝은 종이에 짙은 글자로 쓴다
    // (HTML 칸 코드 편집기의 색 입히기가 밝은 바탕에 맞춘 색이라서). 글자색은 아래 .soyu-code 에서 따로 준다.
    '.soyu-body { --soyu-accent: #365d90; --soyu-sheet: #fffbfb; --soyu-ink: #2f3138; --soyu-line: color-mix(in srgb, currentColor 22%, transparent); --soyu-tint: color-mix(in srgb, currentColor 6%, transparent); display: flex; flex-direction: column; gap: 8px; min-width: 0; }',
    '.soyu-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
    '.soyu-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-right: auto; }',
    '.soyu-body button { flex: none; font: inherit; font-size: 14px; min-height: 36px; padding: 0 14px; border: 1px solid var(--soyu-line); border-radius: 999px; background: transparent; color: inherit; cursor: pointer; white-space: nowrap; }',
    '.soyu-body button[aria-selected="true"] { background: var(--soyu-accent); border-color: var(--soyu-accent); color: #fff; }',
    '.soyu-body button:disabled { opacity: 0.45; cursor: default; }',
    '.soyu-body button:focus-visible, .soyu-body input:focus-visible { outline: 2px solid var(--soyu-accent); outline-offset: 2px; }',
    '.soyu-note { margin: 0; font-size: 13px; line-height: 1.5; opacity: 0.8; min-height: 1.5em; }',
    '.soyu-note[data-kind="warn"] { opacity: 1; color: #a8552a; }',
    '.soyu-panel[hidden] { display: none; }',
    '.soyu-frame-box { border: 1px solid var(--soyu-line); border-radius: 8px; overflow: hidden; background: #fffbfb; }',
    '.soyu-frame-box iframe { display: block; width: 100%; height: min(72vh, 900px); border: 0; }',
    '.soyu-code .cm-editor { height: min(72vh, 900px); color: var(--soyu-ink); color-scheme: light; }',
    '.soyu-code textarea { box-sizing: border-box; width: 100%; height: min(72vh, 900px); font: 13px/1.6 ui-monospace, Menlo, Consolas, monospace; padding: 8px; border: 1px solid var(--soyu-line); border-radius: 8px; background: var(--soyu-sheet); color: var(--soyu-ink); color-scheme: light; }',
    '.soyu-find { display: flex; flex-direction: column; gap: 8px; }',
    '.soyu-find-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }',
    '.soyu-find input { font: inherit; font-size: 16px; min-height: 36px; padding: 0 10px; flex: 1 1 10rem; min-width: 0; border: 1px solid var(--soyu-line); border-radius: 8px; background: transparent; color: inherit; }',
    '.soyu-hits { list-style: none; margin: 0; padding: 0; max-height: min(52vh, 640px); overflow: auto; border: 1px solid var(--soyu-line); border-radius: 8px; }',
    '.soyu-hits:empty { display: none; }',
    '.soyu-hits li { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--soyu-line); font-size: 14px; line-height: 1.5; }',
    '.soyu-hits li:last-child { border-bottom: 0; }',
    '.soyu-hits .soyu-hit-text { flex: 1 1 auto; min-width: 0; text-align: left; border: 0; border-radius: 6px; min-height: 0; padding: 4px 6px; white-space: normal; word-break: keep-all; overflow-wrap: anywhere; }',
    '.soyu-hits mark { background: #ffe08a; color: #222; border-radius: 3px; padding: 0 2px; }',
    '.soyu-alt { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }',
    '.soyu-alt[hidden] { display: none; }',
    '.soyu-alt input { font: inherit; font-size: 16px; min-height: 36px; padding: 0 10px; flex: 1 1 12rem; min-width: 0; border: 1px solid var(--soyu-line); border-radius: 8px; background: transparent; color: inherit; }',
    // 아이폰은 16px보다 작은 글자 칸을 누르면 화면을 키운다(그러고 줄이지 않는다). 손가락으로 쓰는 기기에서는
    // HTML 칸과 그 안의 찾기 칸도 16px로 둔다. 큰 화면에서는 코드를 한눈에 보도록 13px 그대로다.
    '@media (pointer: coarse) { .soyu-code .cm-editor, .soyu-code textarea, .soyu-code .cm-panel .cm-textfield { font-size: 16px; } }',
    // 코드 편집기의 찾기 칸(「찾기」, Ctrl+F). 편집기 바닥에 붙어(sticky) 코드 위에 겹쳐 뜨기도 해서, 바탕을 비치지 않는 종이색으로 칠한다
    // (꾸러미의 바탕은 반투명이라 뒤의 코드가 비쳤다). 꾸러미가 나중에 붙이는 규칙보다 앞서도록 .soyu-body부터 적는다.
    '.soyu-body .soyu-code .cm-panels { background-color: var(--soyu-sheet); background-image: linear-gradient(var(--soyu-tint), var(--soyu-tint)); }',
    // 손가락으로 쓰는 기기: 고르는 칸과 닫기(×)가 작아 누르기 어려웠다. 누르는 자리를 36~40px로 넓힌다.
    '@media (pointer: coarse) { .soyu-body .soyu-code .cm-panel.cm-search { padding: 4px 44px 6px 6px; }'
      + ' .soyu-body .soyu-code .cm-panel.cm-search label { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; font-size: 14px; }'
      + ' .soyu-body .soyu-code .cm-panel.cm-search input[type=checkbox] { width: 20px; height: 20px; margin: 0; }'
      + ' .soyu-body .soyu-code .cm-panel.cm-search .cm-textfield { width: 10em; max-width: 100%; min-height: 36px; box-sizing: border-box; }'
      + ' .soyu-body .soyu-code .cm-panel.cm-search .cm-button { font-size: 14px; }'
      + ' .soyu-body .soyu-code .cm-panel.cm-search [name=close] { min-width: 40px; min-height: 40px; font-size: 24px; line-height: 40px; text-align: center; } }',
  ].join('\n');

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === 'text') node.textContent = attrs[key];
      else if (key === 'class') node.className = attrs[key];
      else if (attrs[key] === true) node.setAttribute(key, '');
      else if (attrs[key] !== false && attrs[key] != null) node.setAttribute(key, attrs[key]);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }

  var codeEditorLoading = null;
  function loadCodeEditor() {
    if (window.SoyuCodeEditor) return Promise.resolve(window.SoyuCodeEditor);
    if (!codeEditorLoading) {
      codeEditorLoading = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = BASE + 'lib/codemirror.js';
        script.onload = function () { window.SoyuCodeEditor ? resolve(window.SoyuCodeEditor) : reject(new Error('no editor')); };
        script.onerror = function () { codeEditorLoading = null; reject(new Error('load failed')); };
        document.head.appendChild(script);
      });
    }
    return codeEditorLoading;
  }

  /* ───────── 값을 읽어 가기 전에 모아 둔 것 보내기 ───────── */

  // 본문 칸은 글자를 칠 때마다 Sveltia에 값을 보내지 않고 잠깐(0.25~0.3초) 모았다가 보낸다. 긴 글에서도 가볍게 치려고.
  // 그 사이에 저장하면 마지막 글자가 빠진 채로 저장된다. 그래서 저장, 닫기, 다른 곳 누르기, 창 떠나기처럼
  // 값을 읽어 갈 수 있는 일 바로 앞에서 모아 둔 것을 먼저 보낸다(편집기마다 onPageEvent).
  // Sveltia는 저장 단축키(Ctrl+S, ⌘S)를 window의 keydown(캡처)에서 받는다. 같은 자리에 붙은 것은 붙인 차례대로 불리니,
  // Sveltia보다 먼저 불리도록 편집기를 만들 때가 아니라 이 파일을 읽을 때 한 번만 붙인다.
  var openEditors = [];
  function tellEditors(event) {
    openEditors.slice().forEach(function (one) { one(event); });
  }
  ['keydown', 'pointerdown', 'mousedown', 'click', 'focusout'].forEach(function (type) {
    window.addEventListener(type, tellEditors, true);
  });
  window.addEventListener('blur', tellEditors);
  window.addEventListener('pagehide', tellEditors);
  document.addEventListener('visibilitychange', tellEditors);

  function isSaveKey(event) {
    return (event.ctrlKey || event.metaKey) && !event.altKey && (String(event.key).toLowerCase() === 's' || event.code === 'KeyS');
  }

  // 한글을 조합하는 중에 눌린 키. Safari는 조합이 끝난 바로 뒤의 keydown에도 isComposing 없이 229를 준다.
  function isImeKey(event) {
    return event.isComposing || event.keyCode === 229;
  }

  // 편집 화면의 저장 단추. Sveltia가 단축키를 적어 둔 표시(aria-keyshortcuts)로 찾는다.
  function saveButton() {
    var buttons = document.querySelectorAll('button[aria-keyshortcuts]');
    for (var i = 0; i < buttons.length; i++) {
      if (/^(control|meta|accel)\+s$/i.test(buttons[i].getAttribute('aria-keyshortcuts'))) return buttons[i];
    }
    return null;
  }

  var UNDO_LIMIT = 20; // 「되돌리기」로 돌아갈 수 있는 걸음 수
  var HIT_LIMIT = 300; // 「찾아 바꾸기」 목록에 보여 주는 곳 수

  // 키보드가 있을 법한 기기(마우스나 트랙패드로 가리킨다). 휴대폰에는 Esc, Ctrl 같은 키가 없어서 안내에 적지 않는다.
  function hasKeys() {
    try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return true; }
  }

  // 열린 글을 가리키는 이름(Sveltia가 주는 글의 슬러그나 경로). 모르면 ''.
  function entryId(entry) {
    if (!entry || typeof entry.get !== 'function') return '';
    try { return String(entry.get('path') || entry.get('slug') || ''); } catch (e) { return ''; }
  }

  function createEditor(root, options) {
    if (!document.getElementById(STYLE_ID)) {
      document.head.appendChild(el('style', { id: STYLE_ID, text: UI_CSS }));
    }

    var props = options; // { value, onChange, getAsset, pickFile, entry }
    var model = new Model(props.value);
    var view = 'visual';
    var renderedSource = null; // 액자에 지금 그려져 있는 원문
    var pairing = null; // align() 결과
    var edit = null; // 지금 고치는 중인 글자 { index, span, before, caret }
    var textbar = null; // 단추 안의 글자를 고르는 줄 { control, bar }
    var flipping = false; // 줄에서 고른 글자를 보이게 하려고 편집기가 라벨의 체크 상자를 누르는 중
    var lastSpot = null; // 마지막으로 누른 자리 { index, offset } (그림 넣기, HTML 칸으로 넘어갈 때 쓴다)
    var picked = null; // 크기를 바꾸려고 고른 그림 { el, bar }
    var code = null; // 코드 편집기
    var codeApi = null; // 코드 편집기를 만드는 것(lib/codemirror.js)
    var codeArea = null; // 코드 편집기를 받지 못했을 때의 글상자
    var codeTimer = null; // HTML 칸에서 친 것을 모으는 중
    var emitTimer = null; // 보이는 대로에서 고친 것을 모으는 중
    var sent = model.source; // Sveltia가 가진 본문(처음 받은 값이거나 우리가 마지막으로 보낸 값)
    var openedId = entryId(props.entry); // 지금 열린 글
    var composing = false; // 한글 같은 글자를 조합하는 중(HTML 칸이나 고치는 글자 안)
    var heldSave = null; // 조합하는 중에 누른 저장 단축키. 조합이 끝나면 저장한다
    var destroyed = false;
    // 되돌리기: 고친 것 하나(끝낸 글자 고치기, 그림 넣기·크기·지우기, 바꾸기, HTML 칸에 한 번 다녀온 것)마다
    // 고치기 전의 원문을 통째로 둔다. 되돌리면 그 글자열을 그대로 다시 쓴다(한 글자도 다르지 않다).
    var past = []; // 되돌릴 수 있는 원문들(오래된 것부터)
    var future = []; // 되돌린 뒤 다시 할 수 있는 원문들
    var lastKey = null; // 이어서 하나로 칠 고침(숫자 칸에 폭을 적는 동안)
    var codeEntry = null; // HTML 칸에 들어왔을 때의 원문. 그 칸에서 고친 것은 떠날 때 한 걸음이 된다
    var codeRedo = 0; // HTML 칸에서 「되돌리기」로 되돌린 수(「다시 하기」로 되살릴 수 있다)
    var codeByButton = false; // 코드 편집기의 되돌리기를 단추가 부르는 중

    /* ── 뼈대 ── */
    var tabVisual = el('button', { type: 'button', role: 'tab', 'aria-selected': 'true', text: '보이는 대로' });
    var tabCode = el('button', { type: 'button', role: 'tab', 'aria-selected': 'false', text: 'HTML' });
    var tabFind = el('button', { type: 'button', role: 'tab', 'aria-selected': 'false', text: '찾아 바꾸기' });
    var imageButton = el('button', { type: 'button', text: '그림 넣기' });
    var undoButton = el('button', { type: 'button', text: '되돌리기', disabled: true });
    var redoButton = el('button', { type: 'button', text: '다시 하기', disabled: true });
    // HTML 칸에서만 보이는 「찾기」: 코드 편집기의 찾기 칸을 연다. 휴대폰에는 Ctrl+F가 없다.
    // 「찾아 바꾸기」 칸은 화면에 보이는 글자에서만 찾고, 이 찾기는 태그와 속성까지 원문 그대로에서 찾는다.
    var findButton = el('button', { type: 'button', text: '찾기', title: 'HTML 원문에서 찾기(태그까지)', hidden: true });
    var note = el('p', { class: 'soyu-note', 'aria-live': 'polite' });

    var altInput = el('input', { type: 'text', placeholder: '그림 설명 (그림을 못 볼 때 읽히는 글, 비워도 돼요)', 'aria-label': '그림 설명' });
    var altOk = el('button', { type: 'button', text: '넣기' });
    var altCancel = el('button', { type: 'button', text: '그만두기' });
    var altRow = el('div', { class: 'soyu-alt', hidden: true }, [altInput, altOk, altCancel]);

    var frame = el('iframe', { title: '본문을 보이는 대로 고치기' });
    var panelVisual = el('div', { class: 'soyu-panel soyu-frame-box', role: 'tabpanel' }, [frame]);
    var panelCode = el('div', { class: 'soyu-panel soyu-code', role: 'tabpanel', hidden: true });

    var findInput = el('input', { type: 'text', placeholder: '찾을 말', 'aria-label': '찾을 말' });
    var replaceInput = el('input', { type: 'text', placeholder: '바꿀 말', 'aria-label': '바꿀 말' });
    var replaceAll = el('button', { type: 'button', text: '모두 바꾸기', disabled: true });
    var hitList = el('ul', { class: 'soyu-hits' });
    var panelFind = el('div', { class: 'soyu-panel soyu-find', role: 'tabpanel', hidden: true }, [
      el('div', { class: 'soyu-find-row' }, [findInput, replaceInput, replaceAll]),
      hitList,
    ]);

    root.appendChild(el('div', { class: 'soyu-bar' }, [
      el('div', { class: 'soyu-tabs', role: 'tablist' }, [tabVisual, tabCode, tabFind]),
      undoButton,
      redoButton,
      findButton,
      imageButton,
    ]));
    root.appendChild(note);
    root.appendChild(altRow);
    root.appendChild(panelVisual);
    root.appendChild(panelCode);
    root.appendChild(panelFind);

    function say(text, kind) {
      note.textContent = text || '';
      if (kind) note.setAttribute('data-kind', kind); else note.removeAttribute('data-kind');
    }

    function emit() {
      clearTimeout(emitTimer);
      emitTimer = null;
      sent = model.source;
      props.onChange(model.source);
    }

    // 모아 두고 아직 보내지 않은 것을 지금 보낸다. 보낸 것이 있으면 true.
    // 값만 보내고 화면(고치는 글자, 코드 편집기)은 건드리지 않으니, 한글을 조합하는 중에 불려도 조합이 끊기지 않는다.
    function flushPending() {
      if (destroyed) return false;
      var before = sent;
      if (view === 'code' && codeTimer !== null) flushCode();
      if (emitTimer !== null) emit();
      return sent !== before;
    }

    /* ── 되돌리기, 다시 하기 ── */

    // 고친 것 하나를 기록한다. before: 고치기 전의 원문. key가 바로 앞 기록과 같으면 그 기록에 묶는다
    // (숫자 칸에 40을 적는 동안 4%, 40%가 따로 기록되지 않게).
    function record(before, key) {
      if (before === model.source) return;
      future = [];
      if (key && key === lastKey && past.length) return refreshUndo();
      past.push(before);
      if (past.length > UNDO_LIMIT) past.shift();
      lastKey = key || null;
      refreshUndo();
    }

    // 밖에서 본문이 바뀌었을 때(다른 글을 열었거나, 다시 받았을 때). 그 앞의 기록은 이 본문의 것이 아니다.
    function forgetHistory() {
      past = [];
      future = [];
      lastKey = null;
      codeRedo = 0;
      codeEntry = view === 'code' ? model.source : null;
      refreshUndo();
    }

    function canUndo() {
      if (view === 'code') return codeEntry !== null && model.source !== codeEntry ? !!(code || codeArea) : past.length > 0;
      return past.length > 0 || !!(edit && edit.dirty);
    }

    function canRedo() {
      if (view === 'code') return codeRedo > 0 || (model.source === codeEntry && future.length > 0);
      return future.length > 0 && !(edit && edit.dirty);
    }

    function refreshUndo() {
      undoButton.disabled = !canUndo();
      redoButton.disabled = !canRedo();
    }

    // HTML 칸의 코드 편집기에게 되돌리기(historyUndo)나 다시 하기(historyRedo)를 시킨다.
    // 편집기는 브라우저 메뉴의 되돌리기를 이 신호로 받는다. 그 칸에서 친 것을 한 덩이씩 되돌린다. 바뀌었으면 true.
    function codeHistory(type) {
      var dom = code && code.view && code.view.contentDOM;
      if (!dom) return false;
      var before = code.getValue();
      codeByButton = true;
      try {
        dom.dispatchEvent(new InputEvent('beforeinput', { inputType: type, bubbles: true, cancelable: true }));
      } finally {
        codeByButton = false;
      }
      if (code.getValue() === before) return false;
      flushCode();
      return true;
    }

    function undo() {
      if (destroyed) return;
      if (edit) commitEdit();
      if (view === 'code') {
        flushCode();
        if (model.source !== codeEntry) {
          if (code) {
            if (codeHistory('historyUndo')) codeRedo++;
            return refreshUndo();
          }
          // 색 입히는 편집기가 없을 때(기본 글상자): 이 칸에서 고친 것을 한 걸음으로 친다
          record(codeEntry);
          codeEntry = model.source;
        }
      }
      if (!past.length) return refreshUndo();
      var now = model.source;
      future.push(now);
      restore(past.pop(), now, '하나 되돌렸어요. 「다시 하기」로 되살릴 수 있어요.');
    }

    function redo() {
      if (destroyed) return;
      if (edit) commitEdit();
      if (view === 'code') {
        flushCode();
        if (codeRedo > 0) {
          codeRedo--;
          codeHistory('historyRedo');
          return refreshUndo();
        }
        if (model.source !== codeEntry) return refreshUndo();
      }
      if (!future.length) return refreshUndo();
      var now = model.source;
      past.push(now);
      restore(future.pop(), now, '다시 했어요.');
    }

    // 기록해 둔 원문으로 바꾼다. 그 글자열을 그대로 쓰고, Sveltia에도 보통처럼 알린다(저장 단추가 따라 바뀐다).
    function restore(source, was, message) {
      lastKey = null;
      model.load(source);
      lastSpot = null;
      emit();
      if (view === 'visual') {
        paint(function () {
          var spot = model.tokenAt(changedSpan(was, source).from);
          if (spot >= 0) scrollToToken(spot, true, true);
          say(message);
        });
      } else if (view === 'code') {
        freshCode();
        codeEntry = model.source;
        codeRedo = 0;
        say(message);
      } else {
        showHits();
        say(message);
      }
      refreshUndo();
    }

    function pressSave() {
      if (destroyed) return;
      var button = saveButton();
      if (button) {
        if (!button.disabled) button.click();
        return;
      }
      say('고친 글자를 반영했어요. 저장은 위의 저장 단추를 눌러 주세요.');
    }

    // 조합하는 중에 누른 저장 단축키는 Sveltia가 받지 않는다(입력기의 키로 본다).
    // 지금 보이는 글자까지는 바로 보내 두고, 조합이 끝나면(compositionend) 마지막 글자까지 보낸 뒤 저장한다.
    // 조합이 끝났다는 소식이 끝내 없으면 1초 뒤에 보이는 그대로 저장한다.
    function holdSave(event) {
      event.preventDefault(); // 브라우저의 "페이지 저장"이 뜨지 않게
      flushPending();
      if (heldSave) return;
      heldSave = setTimeout(releaseSave, composing ? 1000 : 0);
    }

    function releaseSave() {
      clearTimeout(heldSave);
      heldSave = null;
      if (destroyed) return;
      if (edit && !composing) commitEdit();
      flushPending();
      setTimeout(pressSave, 200); // 처음 고친 것이면 저장 단추가 켜지기를 잠깐 기다린다
    }

    function onCompositionStart() {
      composing = true;
    }

    function onCompositionEnd() {
      composing = false;
      // 마지막 글자가 원문에 들어간 다음(곧 이어지는 input) 저장하도록 한 박자 뒤로 미룬다.
      if (heldSave) {
        clearTimeout(heldSave);
        heldSave = setTimeout(releaseSave, 0);
      }
    }

    // 편집 화면(액자 밖)에서 일어난 일. 값을 읽어 갈 수 있는 일이면 모아 둔 것을 먼저 보낸다.
    function onPageEvent(event) {
      if (event.type !== 'keydown') {
        flushPending();
        return;
      }
      var saving = isSaveKey(event);
      // Sveltia가 받지 않는 키(조합 중의 키)일 때만 붙잡는다. 그렇지 않으면 Sveltia가 곧바로 저장한다.
      if (saving && root.contains(event.target) && isImeKey(event)) {
        holdSave(event);
        return;
      }
      // 보통 글자 치기는 그대로 모은다. Sveltia의 단축키(Ctrl·⌘·Alt와 함께 누른 키, Esc로 닫기)만 앞서 보낸다.
      if (!(event.ctrlKey || event.metaKey || event.altKey || event.key === 'Escape')) return;
      var button = saving ? saveButton() : null;
      var wasOff = !!(button && button.disabled);
      // 처음 고친 것이면 저장 단추가 아직 꺼져 있어서 Sveltia가 누르지 못한다. 켜진 뒤에 대신 누른다.
      if (flushPending() && wasOff) setTimeout(pressSave, 200);
    }

    /* ── 보이는 대로 ── */

    function frameDoc() {
      try { return frame.contentDocument; } catch (e) { return null; }
    }

    // 휴대폰에는 Esc, Ctrl 같은 키가 없다. 키 안내는 키보드가 있을 법한 기기(마우스·트랙패드)에서만 한다.
    function defaultNote() {
      if (view === 'code') return say(hasKeys() ? '원문을 그대로 고쳐요. 찾기는 「찾기」나 Ctrl+F(맥은 ⌘F)예요.' : '원문을 그대로 고쳐요. 태그까지 찾으려면 「찾기」를, 잘못 고쳤으면 「되돌리기」를 눌러요.');
      if (view === 'find') return say('본문의 글자에서만 찾아요. 태그와 속성은 건드리지 않아요.');
      if (!pairing) return say('');
      // 여기는 이미 있는 글자를 고치는 칸이다. 누를 글자가 없으면 그렇다고 알려 준다.
      if (!model.source.trim()) return say('본문이 비어 있어요. 여기는 이미 있는 글자를 고치는 칸이라, 새로 쓸 때는 HTML 칸에서 써 주세요.');
      if (!pairing.total) return say('이 글에는 고칠 글자가 없어요(그림이나 꾸밈만 있어요). 다른 것은 HTML 칸에서 고쳐요.');
      var missed = pairing.total - pairing.paired;
      if (missed > 0) {
        say('글자를 눌러 바로 고쳐요. 이 글에는 화면에서 고칠 수 없는 곳이 ' + missed + '군데 있어요. 그곳은 HTML 칸에서 고쳐요.', 'warn');
      } else {
        say(hasKeys()
          ? '글자를 눌러 바로 고쳐요. Enter를 누르거나 다른 곳을 누르면 반영돼요. 잘못 고쳤으면 「되돌리기」를 눌러요.'
          : '글자를 눌러 바로 고쳐요. 다른 곳을 누르면 반영돼요. 잘못 고쳤으면 「되돌리기」를 눌러요.');
      }
    }

    function decorate(doc) {
      // 블로그 빌드가 그림으로 바꿔 주는 자리([삽화N], ![설명](주소))에 그림을 작게 보여 준다. 원문은 그대로다.
      var items = plain(props.entry && props.entry.getIn && props.entry.getIn(['data', 'illust'])) || [];
      pairing.map.forEach(function (index, node) {
        var text = node.data;
        var found = [];
        var m;
        MARKER.lastIndex = 0;
        while ((m = MARKER.exec(text))) {
          var item = items[parseInt(m[1], 10) - 1];
          var it = item && typeof item === 'object' ? item : { image: item };
          if (it && it.image) found.push({ src: it.image, label: '삽화 ' + m[1] + (it.alt ? ' · ' + it.alt : ''), marker: m[0] });
        }
        MD_IMAGE.lastIndex = 0;
        while ((m = MD_IMAGE.exec(text))) found.push({ src: m[2], label: m[1] || '그림', marker: m[0] });
        if (!found.length || !node.parentNode) return;
        var after = node.nextSibling;
        found.forEach(function (one) {
          var box = doc.createElement('span');
          box.className = 'soyu-decor';
          box.setAttribute('contenteditable', 'false');
          box.setAttribute('data-soyu-marker', one.marker);
          var img = doc.createElement('img');
          img.src = assetUrl(props.getAsset, one.src);
          img.alt = '';
          box.appendChild(img);
          box.appendChild(doc.createTextNode(one.label));
          node.parentNode.insertBefore(box, after);
        });
      });

      showRepoImages(doc);
    }

    // 블로그에 없는 그림(초안·비밀글의 그림, 막 올린 그림)도 보이게, 글 그림 주소를 Sveltia가 저장소에서 읽은 주소로 바꾼다
    // (admin/site-images.js). 그림, srcset, style 속성과 <style> 묶음의 바탕 그림까지. 액자에 그린 사본만 바뀌고 원문은 그대로다.
    // 원래 주소는 data-soyu-src 따위에 남는다(그림 크기를 바꿀 때 원문의 태그와 맞춰 본다).
    // Sveltia는 그림을 다 받아 오면 칸을 다시 그리게 한다(update). 그때 다시 불러 아직 못 바꾼 주소를 마저 바꾼다.
    function showRepoImages(doc) {
      return !!(doc && window.SoyuSiteImages && window.SoyuSiteImages.rewrite(doc, props.getAsset));
    }

    // Sveltia는 값을 보낼 때마다(저장 단추를 누르는 바로 그 순간에도) 칸을 다시 그리게 한다. 그 누름 안에서 할 일을
    // 늘리지 않도록, 잠깐 뒤에 몰아서 한 번만 한다. 보이는 대로 칸이 보일 때만(숨어 있으면 돌아올 때) 한다.
    var imageTimer = null;
    function refreshRepoImages() {
      if (imageTimer !== null || destroyed) return;
      imageTimer = setTimeout(function () {
        imageTimer = null;
        var doc = frameDoc();
        if (destroyed || view !== 'visual' || !doc || !pairing || renderedSource === null || !doc.querySelector('style[data-soyu]')) return;
        if (showRepoImages(doc)) fitWidgets(doc); // 그림이 들어오면 상태창의 폭이 달라질 수 있다
      }, 60);
    }

    function fitWidgets(doc) {
      Array.prototype.forEach.call(doc.querySelectorAll('.bp-risu'), function (box) {
        box.style.zoom = '';
        var have = box.clientWidth;
        var need = box.scrollWidth;
        if (have > 0 && need > have + 1) box.style.zoom = String(have / need);
      });
    }

    // onlyIfHidden: 그 글자가 이미 화면에 보이면 옮기지 않고 반짝이기만 한다(되돌린 자리를 보여 줄 때).
    function scrollToToken(index, flash, onlyIfHidden) {
      var doc = frameDoc();
      var token = model.tokens[index];
      if (!doc || !token || !token.node || !token.node.parentNode) return;
      var range = doc.createRange();
      range.selectNodeContents(token.node);
      var rect = range.getBoundingClientRect();
      var win = doc.defaultView;
      if (!(onlyIfHidden && rect.top >= 0 && rect.bottom <= win.innerHeight)) {
        win.scrollTo(0, Math.max(0, win.scrollY + rect.top - win.innerHeight / 3));
      }
      var host = token.node.parentNode;
      if (flash && host.classList) {
        host.classList.remove('soyu-flash');
        void host.offsetWidth;
        host.classList.add('soyu-flash');
      }
    }

    /* ── 아래에 뜨는 줄(그림 크기 줄, 「이 글자 고치기」 줄)을 보이는 곳에 두기 ── */

    // 두 줄은 액자 바닥에 붙어 뜬다(액자 안의 position: fixed). 액자는 화면 높이의 72%라서 휴대폰에서는
    // 액자 바닥이 화면 아래에 있을 때가 많고, 그러면 줄이 잘리거나 아예 보이지 않았다.
    // 그래서 줄이 뜰 때 액자 바닥이 보이는 곳(아이폰 키보드를 뺀 곳, visualViewport) 안에 들도록 편집 화면을 올린다.
    // 더 올릴 수 없으면(본문 칸이 맨 아래라서) 줄을 보이는 곳의 바닥까지 들어 올린다.
    // 그다음 고른 그림이나 누른 단추가 줄에 가리면 액자 안을 굴려 줄 위로 보이게 한다.
    // 화면을 굴릴 때마다 따라 움직이지는 않는다. 줄이 뜰 때와 보이는 곳의 크기가 바뀔 때(키보드가 뜨고 질 때)만 맞춘다.
    var BAR_GAP = 10; // 줄과 액자 바닥 사이(FRAME_CSS의 .soyu-imgbar bottom과 같다)
    var BAR_MARGIN = 8; // 고른 것과 줄, 고른 것과 보이는 곳 위 끝 사이에 남길 틈

    // 편집 화면에서 from(기본은 액자)이 보일 수 있는 곳(창 좌표의 위·아래).
    // 키보드에 가린 곳과, from을 감싼 것 밖으로 잘린 곳(편집 화면의 머리 줄 아래)을 뺀다.
    function seenBox(from) {
      var vv = window.visualViewport;
      var top = vv ? vv.offsetTop : 0;
      var bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      for (var at = (from || frame).parentElement; at && at !== document.body && at !== document.documentElement; at = at.parentElement) {
        if (!/auto|scroll|hidden|clip/.test(getComputedStyle(at).overflowY)) continue;
        var r = at.getBoundingClientRect();
        top = Math.max(top, r.top);
        bottom = Math.min(bottom, r.bottom);
      }
      return { top: top, bottom: bottom };
    }

    // 편집 화면을 d만큼 올린다(d가 음수면 내린다). from(기본은 액자)을 감싼 것 가운데 굴러가는 것을 안쪽부터 굴리고, 남으면 창을 굴린다.
    function scrollPage(d, from) {
      for (var at = (from || frame).parentElement; at && Math.abs(d) > 0.5; at = at.parentElement) {
        if (at === document.body || at === document.documentElement) break;
        if (!/auto|scroll/.test(getComputedStyle(at).overflowY)) continue;
        var was = at.scrollTop;
        at.scrollTop = was + d;
        d -= at.scrollTop - was;
      }
      if (Math.abs(d) > 0.5) window.scrollBy(0, d);
    }

    // 줄이 보이는 곳 안에 다 들어 있는지(창 좌표로 본다).
    function barSeen(bar) {
      var box = seenBox();
      var fr = frame.getBoundingClientRect();
      var r = bar.getBoundingClientRect();
      return fr.top + r.top >= box.top - 0.5 && fr.top + r.bottom <= box.bottom + 0.5;
    }

    // bar: 뜬 줄, target: 고른 그림이나 누른 단추, follow: 줄을 보이려고 편집 화면을 굴려도 되는지.
    function placeBar(bar, target, follow) {
      var doc = bar.ownerDocument;
      var win = doc.defaultView;
      if (!win || !bar.parentNode || view !== 'visual') return;
      var box = seenBox();
      var fr = frame.getBoundingClientRect();
      if (follow && fr.bottom - box.bottom > 0.5) {
        scrollPage(fr.bottom - box.bottom);
        box = seenBox();
        fr = frame.getBoundingClientRect();
      }
      // 더 올릴 수 없었으면 줄을 보이는 곳의 바닥까지 들어 올린다(액자 위 끝은 넘지 않게).
      var lift = Math.max(0, Math.min(fr.bottom - box.bottom, fr.height - bar.offsetHeight - 2 * BAR_GAP));
      bar.style.bottom = lift > 0.5 ? Math.round(BAR_GAP + lift) + 'px' : '';
      // 글 끝에 줄 높이만큼 빈자리를 둔다. 한 번 넓힌 자리는 줄이 닫혀도 그대로 둬서 화면이 튀지 않게 한다.
      var root = doc.documentElement;
      var room = Math.ceil(bar.offsetHeight + lift + BAR_GAP);
      if (!(parseFloat(root.style.getPropertyValue('--soyu-bar-room')) >= room)) root.style.setProperty('--soyu-bar-room', room + 'px');
      root.setAttribute('data-soyu-bar', '');
      if (!target || !target.isConnected) return;
      // 고른 것이 줄에 가렸거나 보이는 곳 위로 숨어 있으면 액자 안을 굴린다. 줄보다 크면 위 끝부터 보이게 한다.
      var top = Math.max(0, box.top - fr.top) + BAR_MARGIN;
      var bottom = bar.getBoundingClientRect().top - BAR_MARGIN;
      var r = target.getBoundingClientRect();
      var d = 0;
      if (r.bottom > bottom) d = Math.min(r.bottom - bottom, r.top - top);
      else if (r.top < top) d = r.top - top;
      if (Math.abs(d) > 0.5) win.scrollBy(0, d);
    }

    // 보이는 곳의 크기가 바뀌었다(아이폰 키보드가 뜨거나 졌다, 화면을 돌렸다). 줄이 떠 있으면 다시 맞춘다.
    // 줄이 다 보이고 들어 올린 것도 없으면 그대로 둔다(화면을 굴릴 때 주소창이 접히며 오는 소식에도 줄이 튀지 않게).
    // HTML 칸에서는 코드 편집기의 찾기 칸이 열려 있고 보이는 곳을 벗어났을 때만 보이게 한다(revealSearch).
    var viewportFrame = 0;
    function onViewport() {
      if (viewportFrame || destroyed) return;
      viewportFrame = requestAnimationFrame(function () {
        viewportFrame = 0;
        if (!destroyed && view === 'code') return revealSearch();
        var bar = picked ? picked.bar : textbar ? textbar.bar : null;
        if (destroyed || !bar || !bar.parentNode) return;
        var seen = barSeen(bar);
        if (seen && !bar.style.bottom) return;
        placeBar(bar, picked ? picked.el : textbar.control, !seen);
      });
    }
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onViewport);
    window.addEventListener('resize', onViewport);

    function paint(then) {
      var keepScroll = 0;
      var oldDoc = frameDoc();
      if (renderedSource !== null && oldDoc && oldDoc.defaultView) keepScroll = oldDoc.defaultView.scrollY;
      edit = null;
      picked = null;
      textbar = null;
      composing = false;
      renderedSource = model.source;
      var painted = model.source;
      frame.onload = function () {
        if (destroyed || painted !== renderedSource) return;
        var doc = frameDoc();
        if (!doc || !doc.querySelector('style[data-soyu]')) return; // 아직 빈 문서다
        pairing = align(model, doc);
        decorate(doc);
        fitWidgets(doc);
        doc.addEventListener('click', onFrameClick, true);
        doc.addEventListener('selectionchange', onFrameSelection);
        doc.addEventListener('keydown', onFrameKey);
        doc.addEventListener('compositionstart', onCompositionStart, true);
        doc.addEventListener('compositionend', onCompositionEnd, true);
        if (doc.defaultView) {
          doc.defaultView.addEventListener('resize', function () { fitWidgets(doc); });
          if (keepScroll) doc.defaultView.scrollTo(0, keepScroll);
        }
        defaultNote();
        if (then) then();
      };
      frame.srcdoc = frameDocument(model);
    }

    function caretOffsetIn(span, node, offset) {
      // span 안에서 (node, offset)까지의 글자 수
      var doc = span.ownerDocument;
      var range = doc.createRange();
      range.selectNodeContents(span);
      try { range.setEnd(node, offset); } catch (e) { return span.textContent.length; }
      return range.toString().length;
    }

    function onFrameSelection() {
      if (!edit) return;
      var doc = frameDoc();
      var selection = doc && doc.getSelection();
      if (selection && selection.rangeCount && edit.span.contains(selection.anchorNode)) {
        edit.caret = caretOffsetIn(edit.span, selection.anchorNode, selection.anchorOffset);
      }
    }

    // 액자 안에서 저장 단축키(Ctrl+S, ⌘S)를 누르면 브라우저의 "페이지 저장"이 뜬다.
    // 그걸 막고, 고치던 글자를 반영한 다음 편집 화면의 저장 단추를 대신 눌러 준다(pressSave). 못 찾으면 반영만 한다.
    // 한글을 조합하는 중이면 고치던 글자를 바로 닫지 않고, 조합이 끝나기를 기다렸다가 저장한다(holdSave).
    function onFrameKey(event) {
      if (event.key === 'Escape' && picked && !edit) { unpickImage(); defaultNote(); return; }
      if (event.key === 'Escape' && textbar && !edit) { hideTextBar(); defaultNote(); return; }
      if (!isSaveKey(event)) return;
      if (composing || isImeKey(event)) { holdSave(event); return; }
      event.preventDefault();
      if (edit) commitEdit();
      setTimeout(pressSave, 200);
    }

    function onFrameClick(event) {
      var doc = frameDoc();
      if (!doc || flipping) return;
      var target = event.target;
      if (edit && edit.span.contains(target)) {
        // 고치는 글자 안에서의 누름(글자 사이로 옮기기, 끌어서 고르기)은 브라우저에 맡긴다.
        // 다만 그 글자가 누르는 것(선택지·상태창 대사의 label, 접는 제목, 단추) 안에 있으면 그것은 움직이지 않게 한다.
        // 그대로 두면 상태창의 대사가 다른 글로 바뀌거나 접는 제목이 접혀서, 고치던 글자가 눈앞에서 사라진다.
        // 글자 사이로 옮기는 일은 누름(click)보다 먼저(mousedown) 일어나서 막아도 그대로 된다.
        if (target.closest && target.closest('label, summary, button')) event.preventDefault();
        return;
      }
      // 그림 크기 줄과 「이 글자 고치기」 줄(둘 다 .soyu-imgbar)은 제 단추가 알아서 한다
      if (target.closest && target.closest('.soyu-imgbar')) return;

      var link = target.closest ? target.closest('a') : null;
      if (link) event.preventDefault(); // 편집 중에 링크를 따라가지 않는다

      // 그림을 누르면 크기를 고르는 줄이 뜬다.
      if (target.nodeName === 'IMG') {
        event.preventDefault();
        if (edit) commitEdit();
        var decor = target.closest('.soyu-decor');
        if (decor) {
          // [삽화N]과 ![설명](주소)는 원문에서는 글자다. 그 글자를 지우면 그림도 빠진다(글자는 눌러서 고칠 수 있다).
          unpickImage();
          hideTextBar();
          var marker = decor.getAttribute('data-soyu-marker') || '';
          say(/^!\[/.test(marker)
            ? '이 그림은 「' + marker.slice(0, 40) + (marker.length > 40 ? '…' : '') + '」 글자로 들어간 그림이에요. 글에서 빼려면 그 글자를 지우고, 크기는 HTML 칸에서 고쳐 주세요.'
            : '이 삽화의 크기는 글 머리의 「삽화」 칸에서 정해요. 글에서 빼려면 「' + marker + '」 글자를 지워요.', 'warn');
        } else {
          pickImageElement(target);
        }
        return;
      }
      if (picked) { unpickImage(); defaultNote(); }

      // 누르면 무언가 일어나는 것(선택지·상태창 대사의 label, 접는 제목, 단추) 안을 누르면, 누름은 막지 않고
      // 그것이 원래 하던 일(선택지 고르기, 대사 바꾸기, 펼치고 접기)을 하게 둔다. 그래야 다른 갈래의 글을 볼 수 있다.
      // 그 안의 글자를 고치려면 아래에 뜨는 줄에서 고를 글자를 누른다. 예전에는 "곧바로 한 번 더 누르면 고치기"였는데,
      // 대사를 두 번 넘겨 보려다 고치는 상태가 되거나, 고친 대사가 숨은 쪽 대사였다.
      // 라벨을 누르면 브라우저가 그 안의 체크 상자에도 누름을 한 번 더 보낸다. 같은 줄을 다시 띄우지 않는다.
      var active = target.closest ? target.closest('label, summary, button') : null;
      if (active && !(textbar && textbar.control === active)) {
        if (edit) commitEdit();
        var inside = controlTexts(active);
        if (inside.length) { showTextBar(active, inside); return; }
      } else if (active) {
        return;
      }
      if (hideTextBar()) defaultNote();

      var hit = caretAt(doc, event.clientX, event.clientY);
      if (!hit || !hit.node || hit.node.nodeType !== 3) return;
      if (!pairing || !pairing.map.has(hit.node)) {
        if (/\S/.test(hit.node.data) && pointOnNode(doc, hit.node, event.clientX, event.clientY) && !(hit.node.parentNode.closest && hit.node.parentNode.closest('.soyu-decor'))) {
          say('여기는 화면에서 바로 고칠 수 없어요. HTML 칸에서 고쳐 주세요.', 'warn');
        }
        return;
      }
      if (!pointOnNode(doc, hit.node, event.clientX, event.clientY)) return;
      startEdit(hit.node, hit.offset);
    }

    /* ── 단추 안의 글자 고치기 ── */

    // 누르는 것 안에서 고칠 수 있는(원문과 짝지어진) 글자 마디들, 화면에 놓인 차례대로.
    // 빈칸뿐인 마디는 짝짓기에서 이미 빠져 있어서 단추가 생기지 않는다.
    function controlTexts(control) {
      var doc = control.ownerDocument;
      var out = [];
      if (!pairing) return out;
      var walker = doc.createTreeWalker(control, 4 /* NodeFilter.SHOW_TEXT */, null);
      var node;
      while ((node = walker.nextNode())) {
        if (pairing.map.has(node) && !(node.parentNode.closest && node.parentNode.closest('.soyu-decor'))) out.push(node);
      }
      return out;
    }

    // 단추에 붙일 짧은 글: 앞에서 12자, 더 길면 11자와 말줄임표.
    function snippet(text) {
      var chars = Array.from(text.replace(/\s+/g, ' ').trim());
      return chars.length > 12 ? chars.slice(0, 11).join('') + '…' : chars.join('');
    }

    function hideTextBar() {
      if (!textbar) return false;
      if (textbar.bar.parentNode) textbar.bar.parentNode.removeChild(textbar.bar);
      textbar = null;
      return true;
    }

    function showTextBar(control, nodes) {
      unpickImage();
      hideTextBar();
      var doc = control.ownerDocument;
      var bar = doc.createElement('div');
      bar.className = 'soyu-imgbar soyu-textbar';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', '단추 안의 글자 고치기');
      bar.setAttribute('contenteditable', 'false');
      function add(text, node) {
        var button = doc.createElement('button');
        button.type = 'button';
        button.setAttribute('data-pick', '');
        button.textContent = text;
        if (nodes.length > 1) {
          button.title = node.data.replace(/\s+/g, ' ').trim().slice(0, 120);
          button.setAttribute('aria-label', '「' + button.title + '」 고치기');
        }
        button.addEventListener('click', function () { editFromBar(control, node); });
        bar.appendChild(button);
      }
      if (nodes.length === 1) {
        add('이 글자 고치기', nodes[0]);
      } else {
        var lead = doc.createElement('span');
        lead.textContent = '고칠 글자';
        bar.appendChild(lead);
        nodes.forEach(function (node) { add(snippet(node.data), node); });
      }
      var close = doc.createElement('button');
      close.type = 'button';
      close.setAttribute('aria-label', '글자 고치기 줄 닫기');
      close.textContent = '닫기';
      close.addEventListener('click', function () { hideTextBar(); defaultNote(); });
      bar.appendChild(close);
      doc.body.appendChild(bar);
      textbar = { control: control, bar: bar };
      placeBar(bar, control, true);
      say(nodes.length === 1
        ? '누르는 단추 안의 글자예요. 고치려면 아래 줄의 「이 글자 고치기」를 눌러 주세요.'
        : '누르는 단추 안의 글자예요. 고치려면 아래 줄에서 고칠 글자를 골라 주세요.');
    }

    // 글자가 지금 얼마나 보이는지. 'gone': 자리가 없다(display: none 등), 'faint': 투명하거나 숨김, '': 보인다.
    function visibility(node) {
      var range = node.ownerDocument.createRange();
      range.selectNodeContents(node);
      if (!range.getClientRects().length) return 'gone';
      var win = node.ownerDocument.defaultView;
      var opacity = 1;
      for (var at = node.parentNode; at && at.nodeType === 1; at = at.parentNode) {
        var style = win.getComputedStyle(at);
        if (style.display === 'none') return 'gone';
        opacity *= parseFloat(style.opacity);
      }
      if (win.getComputedStyle(node.parentNode).visibility !== 'visible') return 'faint';
      return opacity < 0.5 ? 'faint' : '';
    }

    // 줄에서 고른 글자를 고친다. 그 글자가 단추의 지금 상태 때문에 숨어 있으면(상태창의 다른 쪽 대사),
    // 먼저 단추 제 방법(라벨의 체크 상자)으로 바꿔 그 글자가 보이게 한 다음 고친다. 숨은 글자를 고치게 두지 않는다.
    function editFromBar(control, node) {
      hideTextBar();
      var doc = frameDoc();
      if (!doc || node.ownerDocument !== doc || !node.parentNode || !pairing.map.has(node)) return;
      var input = control.nodeName === 'LABEL' ? control.control : null;
      if (visibility(node) && input && input.type === 'checkbox') {
        flipping = true; // 이 누름은 편집기가 보낸 것이다. onFrameClick 이 줄을 다시 띄우지 않게 한다
        try { input.click(); } finally { flipping = false; }
        // 대사는 서서히 바뀐다(transition). 보일 때까지 잠깐 기다린다. 바꿔도 안 보이면 단추를 되돌린다.
        var waited = 0;
        var tick = function () {
          if (destroyed || frameDoc() !== doc || !node.parentNode) return;
          if (!visibility(node)) return revealAndEdit(node);
          waited += 40;
          if (waited < 800) return setTimeout(tick, 40);
          flipping = true;
          try { input.click(); } finally { flipping = false; }
          revealAndEdit(node);
        };
        return setTimeout(tick, 40);
      }
      revealAndEdit(node);
    }

    function revealAndEdit(node) {
      if (visibility(node) === 'gone') {
        return say('이 글자는 지금 화면에 보이지 않아서 여기서 고칠 수 없어요. HTML 칸에서 고쳐 주세요.', 'warn');
      }
      startEdit(node, node.data.length, true);
    }

    // reveal: 줄에서 고른 글자다. 고치는 동안 그 글자를 감싼 것들을 흐려지거나 숨지 않게 둔다(FRAME_CSS의 data-soyu-reveal).
    function startEdit(node, offset, reveal) {
      if (edit) commitEdit();
      hideTextBar();
      var doc = node.ownerDocument;
      var index = pairing.map.get(node);
      if (index == null || !node.parentNode) return;

      var span = doc.createElement('span');
      span.className = 'soyu-edit';
      span.setAttribute('contenteditable', 'plaintext-only');
      if (span.contentEditable !== 'plaintext-only') span.setAttribute('contenteditable', 'true');
      span.setAttribute('spellcheck', 'false');
      node.parentNode.insertBefore(span, node);
      span.appendChild(node);

      // shown: 화면에 지금 보이는 글자. 원문 쪽 글자(token.dec)와 길이가 늘 같다(브라우저가 끼워 넣는
      // 끊기지 않는 빈칸만 보통 빈칸으로 다르다). rawBefore: Esc로 되돌릴 때 쓸 원문 그대로.
      var revealed = [];
      if (reveal) {
        for (var up = span.parentNode; up && up !== doc.body && up.nodeType === 1; up = up.parentNode) {
          up.setAttribute('data-soyu-reveal', '');
          revealed.push(up);
        }
      }
      // sourceBefore: 고치기 전의 원문 전체. 다 고치면 이것이 「되돌리기」 한 걸음이 된다.
      edit = {
        index: index, span: span, shown: node.data, rawBefore: model.tokens[index].raw, sourceBefore: model.source,
        caret: Math.min(offset, node.data.length), dirty: false, revealed: revealed,
      };
      lastSpot = { index: index, offset: edit.caret };

      span.addEventListener('keydown', function (event) {
        if (event.isComposing || event.keyCode === 229) return; // 한글을 조합하는 중
        if (event.key === 'Enter') { event.preventDefault(); span.blur(); }
        else if (event.key === 'Escape') { event.preventDefault(); cancelEdit(); }
      });
      span.addEventListener('beforeinput', function (event) {
        var type = event.inputType || '';
        if (type === 'insertParagraph' || type === 'insertLineBreak' || type.indexOf('format') === 0) event.preventDefault();
      });
      span.addEventListener('paste', function (event) {
        // 붙여 넣는 것은 글자만, 줄바꿈은 빈칸으로.
        event.preventDefault();
        var text = (event.clipboardData && event.clipboardData.getData('text/plain')) || '';
        doc.execCommand('insertText', false, text.replace(/[\r\n]+/g, ' '));
      });
      span.addEventListener('drop', function (event) { event.preventDefault(); });
      span.addEventListener('input', function () { if (edit && edit.span === span) syncEdit(); });
      span.addEventListener('blur', function () { if (edit && edit.span === span) commitEdit(); });

      span.focus();
      try {
        var selection = doc.getSelection();
        var range = doc.createRange();
        range.setStart(node, edit.caret);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      } catch (e) { /* 자리를 못 잡아도 고칠 수는 있다 */ }
      say(hasKeys()
        ? '고치는 중이에요. Enter를 누르거나 다른 곳을 누르면 반영돼요. Esc나 「되돌리기」를 누르면 고치기 전으로 돌아가요.'
        : '고치는 중이에요. 다른 곳을 누르면 반영돼요. 「되돌리기」를 누르면 고치기 전으로 돌아가요.');
    }

    function finishEdit(text) {
      // 고치던 span을 걷어 내고 글자 마디 하나로 되돌린다.
      var current = edit;
      edit = null;
      composing = false; // 고치던 span이 없어지면 그 안의 조합도 끝난 것이다
      current.revealed.forEach(function (up) { up.removeAttribute('data-soyu-reveal'); });
      var span = current.span;
      var doc = span.ownerDocument;
      var token = model.tokens[current.index];
      var node = doc.createTextNode(text);
      if (span.parentNode) span.parentNode.replaceChild(node, span);
      if (token.node) pairing.map.delete(token.node);
      pairing.map.forEach(function (index, key) { if (index === current.index) pairing.map.delete(key); });
      token.node = node;
      pairing.map.set(node, current.index);
      return current;
    }

    // 글자를 칠 때마다 불린다. 방금 달라진 한 군데만 원문에 반영한다.
    // 한꺼번에 모아서 반영하면, 두 군데를 고쳤을 때 그 사이의 원문(이름표, 줄바꿈)까지 새로 적게 된다.
    function syncEdit() {
      var now = edit.span.textContent;
      if (now === edit.shown) return;
      var span = changedSpan(edit.shown, now);
      model.replaceIn(edit.index, span.from, span.to, now.slice(span.from, now.length - span.tail));
      edit.shown = now;
      if (!edit.dirty) {
        edit.dirty = true;
        refreshUndo(); // 고치는 중에도 「되돌리기」로 고치기 전으로 돌아갈 수 있다
      }
      renderedSource = model.source;
      clearTimeout(emitTimer);
      emitTimer = setTimeout(emit, 300);
    }

    function commitEdit() {
      if (!edit) return;
      syncEdit();
      var index = edit.index;
      var caret = edit.caret;
      var dirty = edit.dirty;
      var sourceBefore = edit.sourceBefore;
      var token = model.tokens[index];
      finishEdit(token.dec);
      var dropped = dirty && dropEmptyLine(index);
      lastSpot = { index: index, offset: Math.min(caret, token.dec.length) };
      if (dirty) {
        clearTimeout(emitTimer);
        emit();
        record(sourceBefore); // 글자를 지운 것과 빈 줄을 뺀 것이 함께 한 걸음이다
      }
      refreshUndo();
      defaultNote();
      if (dropped) say('글자를 다 지운 줄을 글에서 뺐어요. 잘못 지웠으면 「되돌리기」를 눌러요.');
    }

    // 방금 고친 글자 토막이 비었으면, 그 글자를 감싼 줄(emptyLine)을 원문에서 뺀다. 뺐으면 true.
    // 화면도 그 줄만 빼고 다시 그리지 않는다. 다른 글자를 눌러 이 고침이 끝난 것이면 곧바로 그 글자를 고쳐야 해서다
    // (다시 그리면 화면의 글자 마디가 모두 새것이 된다). 그래서 토막의 번호도 그대로 둔다(Model.cut).
    function dropEmptyLine(index) {
      var token = model.tokens[index];
      if (/\S/.test(token.dec)) return false;
      var line = emptyLine(model.source, token.start, token.end);
      if (!line) return false;
      // 화면의 그 줄: 글자 마디에서 감싼 태그를 차례로 올라간다. 태그 이름이 원문과 모두 맞을 때만 화면에서 뺀다.
      // 맞지 않으면 화면에는 빈 줄이 남는다. 글자가 없어 보이지 않고, 다음에 그릴 때는 원문대로 없다.
      var host = token.node;
      for (var i = 0; host && i < line.names.length; i++) {
        host = host.parentNode;
        if (!host || host.nodeType !== 1 || host.nodeName.toLowerCase() !== line.names[i]) host = null;
      }
      model.cut(line.start, line.end);
      renderedSource = model.source;
      if (token.node) pairing.map.delete(token.node);
      token.node = null;
      if (host && host.parentNode && !/\S/.test(host.textContent)) host.parentNode.removeChild(host);
      return true;
    }

    function cancelEdit() {
      if (!edit) return;
      var token = model.tokens[edit.index];
      if (edit.dirty) {
        model.splice(token.start, token.end, edit.rawBefore, edit.index); // 원문을 고치기 전 그대로
        renderedSource = model.source;
        clearTimeout(emitTimer);
        emit();
      }
      finishEdit(token.dec);
      refreshUndo();
      defaultNote();
    }

    /* ── HTML ── */

    function codeValue() {
      if (code) return code.getValue();
      if (codeArea) return codeArea.value;
      return model.source;
    }

    function onCodeChange() {
      // 단추가 아니라 손으로 고쳤으면, 단추로 되돌린 것은 이제 다시 할 수 없다(편집기도 그렇게 잊는다).
      if (!codeByButton) codeRedo = 0;
      clearTimeout(codeTimer);
      codeTimer = setTimeout(function () {
        codeTimer = null;
        var text = codeValue();
        if (text === model.source) return refreshUndo();
        model.load(text);
        lastSpot = null;
        emit();
        refreshUndo();
      }, 250);
    }

    function flushCode() {
      clearTimeout(codeTimer);
      codeTimer = null;
      if (!code && !codeArea) return;
      var text = codeValue();
      if (text !== model.source) {
        model.load(text);
        lastSpot = null;
        emit();
      }
    }

    // 코드 편집기를 지금 원문으로 새로 만든다. 편집기의 되돌리기 기록이 이 원문에서 시작한다.
    // 그래서 HTML 칸의 「되돌리기」(편집기의 되돌리기)가 이 칸에 들어오기 전의 글로 넘어가지 않는다.
    function freshCode() {
      if (code && codeApi) {
        code.destroy();
        code = codeApi.create({ parent: panelCode, doc: model.source, onChange: onCodeChange });
      } else if (codeArea) {
        codeArea.value = model.source;
      }
    }

    function openCode(selectFrom, selectTo) {
      function ready() {
        if (code) {
          code.setValue(model.source);
          code.focus();
          // 막 보이기 시작한 편집기는 아직 크기를 재지 못했다. 한 박자 뒤에 골라야 그 자리로 화면이 간다.
          if (selectFrom != null) setTimeout(function () { if (code && view === 'code') code.select(selectFrom, selectTo); }, 80);
        } else if (codeArea) {
          codeArea.value = model.source;
          if (selectFrom != null) { codeArea.focus(); codeArea.setSelectionRange(selectFrom, selectTo); }
        }
      }
      if (code || codeArea) return ready();
      say('코드 편집기를 불러오는 중…');
      loadCodeEditor().then(function (api) {
        if (destroyed || code || codeArea) return;
        codeApi = api;
        code = api.create({ parent: panelCode, doc: model.source, onChange: onCodeChange });
        ready();
        if (view === 'code') defaultNote();
      }).catch(function () {
        if (destroyed || code || codeArea) return;
        // 코드 편집기를 받지 못했을 때: 색은 없지만 고칠 수는 있는 글상자.
        findButton.hidden = true; // 기본 글상자에는 찾기 칸이 없다
        codeArea = el('textarea', { spellcheck: 'false', 'aria-label': '본문 HTML' });
        codeArea.addEventListener('input', onCodeChange);
        panelCode.appendChild(codeArea);
        ready();
        if (view === 'code') say('색 입히는 편집기를 불러오지 못해서 기본 글상자로 열었어요. 고치고 저장하는 데는 문제없어요.', 'warn');
      });
    }

    // 「찾기」: 코드 편집기의 찾기 칸을 열고(찾을 말 칸에 글쇠가 간다) 그 칸이 보이는 곳에 들게 한다.
    function openCodeSearch() {
      if (!code) return say('코드 편집기를 불러오는 중…');
      code.openSearch();
      say('HTML 원문에서 태그까지 그대로 찾아요. 「다음」, 「이전」으로 옮겨 가요. 본문 글자만 찾아 바꿀 때는 「찾아 바꾸기」 칸이 편해요.');
      requestAnimationFrame(revealSearch);
    }

    // 코드 편집기의 찾기 칸은 편집기 바닥에 붙어 있다(sticky). 편집기 바닥이 화면 아래에 있으면 칸이 잘리거나,
    // 아이폰에서는 키보드 뒤에 숨을 수 있다. 보이는 곳(seenBox)을 벗어났을 때만 편집 화면을 굴려 보이게 한다.
    function searchPanel() {
      return view === 'code' ? panelCode.querySelector('.cm-panel.cm-search') : null;
    }
    function searchSeen(panel) {
      var box = seenBox(panel);
      var r = panel.getBoundingClientRect();
      return r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    }
    function revealSearch() {
      var panel = searchPanel();
      if (!panel || searchSeen(panel)) return;
      var box = seenBox(panel);
      var r = panel.getBoundingClientRect();
      if (r.top < box.top) return scrollPage(r.top - box.top, panel);
      scrollPage(r.bottom - box.bottom, panel);
      // 칸이 편집 화면 바닥에 붙은 채로(키보드 뒤) 움직이지 않았으면, 편집기 바닥이 보이는 곳 바닥에 올 때까지 굴린다.
      if (!searchSeen(panel)) scrollPage(panelCode.getBoundingClientRect().bottom - seenBox(panel).bottom, panel);
    }

    /* ── 찾아 바꾸기 ── */

    function findAll(query) {
      var hits = [];
      if (!query) return hits;
      model.tokens.forEach(function (token, index) {
        var from = 0;
        var at;
        while ((at = token.dec.indexOf(query, from)) >= 0) {
          hits.push({ index: index, at: at });
          from = at + query.length;
        }
      });
      return hits;
    }

    function showHits() {
      var query = findInput.value;
      var hits = findAll(query);
      hitList.textContent = '';
      replaceAll.disabled = !hits.length;
      if (!query) return say('본문의 글자에서만 찾아요. 태그와 속성은 건드리지 않아요.');
      say(hits.length ? hits.length + '곳을 찾았어요.' + (hits.length > HIT_LIMIT ? ' 처음 ' + HIT_LIMIT + '곳만 보여 줘요.' : '') : '찾는 말이 없어요. 태그 사이에 걸친 말은 HTML 칸에서 찾아 주세요.');

      hits.slice(0, HIT_LIMIT).forEach(function (hit) {
        var text = model.tokens[hit.index].dec;
        var start = Math.max(0, hit.at - 24);
        var end = Math.min(text.length, hit.at + query.length + 40);
        var show = el('button', { type: 'button', class: 'soyu-hit-text', title: '화면에서 보기' });
        show.appendChild(document.createTextNode((start > 0 ? '…' : '') + text.slice(start, hit.at)));
        show.appendChild(el('mark', { text: text.slice(hit.at, hit.at + query.length) }));
        show.appendChild(document.createTextNode(text.slice(hit.at + query.length, end) + (end < text.length ? '…' : '')));
        show.addEventListener('click', function () {
          lastSpot = { index: hit.index, offset: hit.at };
          setView('visual', function () { scrollToToken(hit.index, true); });
        });
        var one = el('button', { type: 'button', text: '바꾸기' });
        one.addEventListener('click', function () {
          var before = model.source;
          model.replaceIn(hit.index, hit.at, hit.at + query.length, replaceInput.value);
          emit();
          record(before);
          showHits();
        });
        hitList.appendChild(el('li', {}, [show, one]));
      });
    }

    function replaceEvery() {
      var query = findInput.value;
      var hits = findAll(query);
      if (!hits.length) return;
      // 목록에 다 보이지 않는 곳까지 바꾸게 되면 먼저 묻는다(바꾼 뒤에도 「되돌리기」로 돌릴 수 있다).
      if (hits.length > HIT_LIMIT && !window.confirm('찾은 곳이 ' + hits.length + '곳이에요. 목록에는 처음 ' + HIT_LIMIT + '곳만 보여요.\n「' + query + '」 → 「' + replaceInput.value + '」, 모두 바꿀까요?')) {
        return say('바꾸지 않았어요.');
      }
      var before = model.source;
      // 뒤에서부터 바꿔야 앞쪽 자리가 밀리지 않는다.
      for (var i = hits.length - 1; i >= 0; i--) {
        model.replaceIn(hits[i].index, hits[i].at, hits[i].at + query.length, replaceInput.value);
      }
      emit();
      record(before); // 모두 바꾼 것이 한 걸음이다
      showHits();
      say(hits.length + '곳을 바꿨어요. 잘못 바꿨으면 「되돌리기」를 눌러요.');
    }

    /* ── 그림 크기 ── */

    var SIZES = [40, 60, 90, 100];

    function frameImages(doc) {
      return Array.prototype.filter.call(doc.querySelectorAll('img'), function (img) {
        return !img.closest('.soyu-decor') && !img.closest('.soyu-imgbar');
      });
    }

    // 화면의 그림이 원문의 어느 <img> 태그인지 찾는다. 차례와 주소가 모두 맞을 때만 돌려준다.
    function locateImage(img) {
      var doc = frameDoc();
      if (!doc) return null;
      var shown = frameImages(doc);
      var tags = imageTags(model.source);
      var i = shown.indexOf(img);
      if (i < 0 || shown.length !== tags.length) return null;
      var tag = model.source.slice(tags[i].start, tags[i].end);
      var src = attrValue(tag, 'src');
      var seen = img.getAttribute('data-soyu-src') || img.getAttribute('src') || '';
      if (src == null || decodeEntity(src) !== seen) return null;
      return { start: tags[i].start, end: tags[i].end, tag: tag };
    }

    function showWidth(percent) {
      if (!picked) return;
      Array.prototype.forEach.call(picked.bar.querySelectorAll('button[data-size]'), function (button) {
        button.setAttribute('aria-pressed', String(parseFloat(button.getAttribute('data-size')) === percent));
      });
      var input = picked.bar.querySelector('input');
      if (input.ownerDocument.activeElement !== input) input.value = percent == null ? '' : String(percent);
    }

    function unpickImage() {
      if (!picked) return;
      picked.el.classList.remove('soyu-picked');
      if (picked.bar.parentNode) picked.bar.parentNode.removeChild(picked.bar);
      picked = null;
    }

    function pickImageElement(img) {
      unpickImage();
      hideTextBar(); // 두 줄이 함께 뜨지 않게
      var at = locateImage(img);
      if (!at) return say('이 그림은 여기서 크기를 바꿀 수 없어요. HTML 칸에서 고쳐 주세요.', 'warn');
      var doc = img.ownerDocument;
      lastKey = null; // 줄을 새로 열고 적는 폭은 앞서 적던 것과 따로 한 걸음이다
      var bar = doc.createElement('div');
      bar.className = 'soyu-imgbar';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', '그림 크기');
      bar.setAttribute('contenteditable', 'false');
      SIZES.forEach(function (size) {
        var button = doc.createElement('button');
        button.type = 'button';
        button.setAttribute('data-size', String(size));
        button.textContent = size + '%';
        button.addEventListener('click', function () { resizeImage(size); });
        bar.appendChild(button);
      });
      var input = doc.createElement('input');
      input.type = 'number';
      input.min = '5';
      input.max = '100';
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('aria-label', '그림 폭(%)');
      // 아이폰의 숫자 자판에는 Enter가 없다. 다 적었다(change: 칸을 떠나거나 Enter)를 기다리지 않고,
      // 적다가 0.8초 멈추면 그 숫자로 바꾼다. 다만 한 자리 숫자는 두 자리를 적는 중일 때가 많아서(40을 적다 만 4)
      // 멈춰도 바꾸지 않고, 다 적었을 때만 바꾼다. 적는 동안 바뀐 것은 「되돌리기」 한 걸음으로 묶인다.
      var typing = null;
      var applyTyped = function (done) {
        clearTimeout(typing);
        typing = null;
        if (!picked || picked.bar !== bar) return; // 그사이 다른 그림을 골랐거나 줄을 닫았다
        var value = Math.round(parseFloat(input.value));
        if (!(value >= 5 && value <= 100)) return;
        if (!done && value < 10) return;
        resizeImage(value, true);
      };
      input.addEventListener('input', function () {
        clearTimeout(typing);
        typing = setTimeout(function () { applyTyped(false); }, 800);
      });
      input.addEventListener('change', function () { applyTyped(true); });
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      });
      var unit = doc.createElement('span');
      unit.textContent = '%';
      var number = doc.createElement('span');
      number.className = 'soyu-num'; // 숫자 칸과 %가 다른 줄로 갈라지지 않게
      number.appendChild(input);
      number.appendChild(unit);
      bar.appendChild(number);
      // 지우기: 크기 단추 바로 옆이라 잘못 누르기 쉽다. 묻는 창을 띄우는 대신 「되돌리기」로 되돌릴 수 있게 한다.
      var remove = doc.createElement('button');
      remove.type = 'button';
      remove.setAttribute('data-remove', '');
      remove.setAttribute('aria-label', '이 그림 지우기');
      remove.textContent = '지우기';
      remove.addEventListener('click', removeImage);
      bar.appendChild(remove);
      var close = doc.createElement('button');
      close.type = 'button';
      close.setAttribute('aria-label', '그림 크기 줄 닫기');
      close.textContent = '닫기';
      close.addEventListener('click', function () { unpickImage(); defaultNote(); });
      bar.appendChild(close);
      doc.body.appendChild(bar);

      img.classList.add('soyu-picked');
      picked = { el: img, bar: bar };
      showWidth(imageWidth(at.tag));
      placeBar(bar, img, true);
      say('그림을 골랐어요. 아래 줄에서 폭을 골라 주세요. 숫자를 직접 적어도 돼요(글 폭에 대한 %).');
    }

    // typed: 숫자 칸에 적은 폭. 적는 동안 몇 번 바뀌어도 「되돌리기」 한 걸음으로 묶는다.
    function resizeImage(percent, typed) {
      if (!picked) return;
      var at = locateImage(picked.el);
      var next = at ? setImageWidth(at.tag, percent) : null;
      if (next == null) return say('이 그림은 여기서 크기를 바꿀 수 없어요. HTML 칸에서 고쳐 주세요.', 'warn');
      if (next !== at.tag) {
        var before = model.source;
        model.retag(at.start, at.end, next);
        record(before, typed ? 'width@' + at.start : null);
        renderedSource = model.source; // 화면의 그림도 아래에서 똑같이 고치므로 다시 그리지 않는다
        picked.el.setAttribute('style', decodeEntity(attrValue(next, 'style') || ''));
        picked.el.removeAttribute('data-soyu-style'); // 새 style이 원래 값이다. 바탕 그림 주소가 있으면 아래에서 다시 바꾼다
        refreshRepoImages();
        emit();
      }
      showWidth(percent);
      say('그림 폭을 ' + percent + '%로 바꿨어요.');
    }

    // 고른 그림을 글에서 뺀다(imageRemoval). 저장소의 그림 파일은 지우지 않는다.
    function removeImage() {
      if (!picked) return;
      var at = locateImage(picked.el);
      if (!at) return say('이 그림은 여기서 지울 수 없어요. HTML 칸에서 지워 주세요.', 'warn');
      var range = imageRemoval(model.source, at.start, at.end);
      var before = model.source;
      model.load(before.slice(0, range.start) + before.slice(range.end));
      lastSpot = null;
      emit();
      record(before);
      paint(function () {
        say('그림을 글에서 뺐어요. 그림 파일은 지우지 않아요. 잘못 지웠으면 「되돌리기」를 눌러요.');
      });
    }

    /* ── 그림 넣기 ── */

    var pendingImage = null; // { value, offset }

    function insertionOffset() {
      if (view === 'code') {
        if (code) return code.getSelection().from;
        if (codeArea) return codeArea.selectionStart;
      }
      if (lastSpot && model.tokens[lastSpot.index]) return model.sourceOffset(lastSpot.index, lastSpot.offset);
      return null;
    }

    function pickImage() {
      if (edit) commitEdit();
      if (hideTextBar()) defaultNote();
      // HTML 칸에서 친 것만 먼저 반영한다. 다른 칸에 있을 때 HTML 칸에 남은 글은 그 칸을 떠날 때의 옛 글이라,
      // 반영하면 보이는 대로에서 방금 고친 글자가 그 옛 글로 덮여 사라진다.
      if (view === 'code') flushCode();
      var offset = insertionOffset();
      if (offset == null) return say('그림을 넣을 자리의 글자를 먼저 눌러 주세요.', 'warn');
      if (!props.pickFile) return say('여기서는 그림을 고를 수 없어요.', 'warn');
      props.pickFile({ kind: 'image', accept: 'image/*' }).then(function (picked) {
        var file = Array.isArray(picked) ? picked[0] : picked;
        if (!file || !file.value) return;
        pendingImage = { value: file.value, offset: offset, source: model.source };
        altInput.value = '';
        altRow.hidden = false;
        altInput.focus();
        say('그림 설명을 적고 「넣기」를 눌러 주세요.');
      }).catch(function () {
        say('그림을 가져오지 못했어요. 다시 해 보세요.', 'warn');
      });
    }

    function placeImage() {
      var image = pendingImage;
      pendingImage = null;
      altRow.hidden = true;
      if (!image) return;
      if (image.source !== model.source) return say('그사이에 본문이 바뀌어서 넣지 않았어요. 자리를 다시 눌러 주세요.', 'warn');
      // 본문 삽화와 같은 모양(_plugins/post-illustrations.rb): 문단 안에서도 올바른 태그가 되도록 span을 블록처럼 쓴다.
      // 그림의 꾸밈은 BlogPush가 보내는 그림과 같게 한다(폭 90%, 둥근 모서리, 가운데).
      var html = '<span class="post-illust" style="display: block; text-align: center; margin: 1.2em 0;">'
        + '<img src="' + escapeAttr(image.value) + '" alt="' + guardLiquid(escapeAttr(altInput.value.trim()), '"', '"') + '"'
        + ' style="' + imageStyle(IMAGE_DEFAULT_WIDTH) + '"></span>';
      var before = model.source;
      model.load(model.source.slice(0, image.offset) + html + model.source.slice(image.offset));
      lastSpot = null;
      emit();
      // HTML 칸에서 넣은 것은 그 칸의 편집기가 되돌린다(그 칸을 떠날 때 칸에서 고친 것과 함께 한 걸음이 된다).
      if (view !== 'code') record(before);
      refreshUndo();
      if (view === 'code') {
        openCode(image.offset, image.offset + html.length);
        say('그림을 넣었어요. 저장하면 그림도 함께 올라가요.');
      } else if (view === 'visual') {
        paint(function () {
          // 방금 넣은 그림을 골라 둬서 바로 크기를 바꿀 수 있게 한다.
          var doc = frameDoc();
          var tags = imageTags(model.source);
          var shown = doc ? frameImages(doc) : [];
          for (var i = 0; i < tags.length; i++) {
            if (tags[i].start >= image.offset) {
              if (shown.length === tags.length && shown[i]) pickImageElement(shown[i]);
              break;
            }
          }
          say('그림을 넣었어요. 아래 줄에서 폭을 바꿀 수 있어요. 저장하면 그림도 함께 올라가요.');
        });
      }
    }

    /* ── 칸 바꾸기 ── */

    function setView(next, then) {
      if (edit) commitEdit();
      unpickImage();
      hideTextBar();
      if (view === 'code' && next !== 'code') {
        flushCode();
        // HTML 칸에서 고친 것은 칸 밖에서 보면 한 걸음이다. 「되돌리기」를 누르면 그 칸에 들어가기 전으로 돌아간다.
        if (codeEntry !== null) record(codeEntry);
        codeEntry = null;
        codeRedo = 0;
      } else if (next === 'code' && view !== 'code') {
        codeEntry = model.source;
        codeRedo = 0;
        if (code && code.getValue() !== model.source) freshCode();
      }
      view = next;
      tabVisual.setAttribute('aria-selected', String(next === 'visual'));
      tabCode.setAttribute('aria-selected', String(next === 'code'));
      tabFind.setAttribute('aria-selected', String(next === 'find'));
      panelVisual.hidden = next !== 'visual';
      panelCode.hidden = next !== 'code';
      panelFind.hidden = next !== 'find';
      imageButton.disabled = next === 'find';
      findButton.hidden = next !== 'code' || !!codeArea;
      refreshUndo();

      if (next === 'visual') {
        if (renderedSource !== model.source) paint(then);
        else {
          var shown = frameDoc();
          if (shown) fitWidgets(shown); // 숨겨져 있던 동안에는 폭을 잴 수 없었다
          refreshRepoImages(); // 숨어 있던 동안 Sveltia가 받아 온 그림
          defaultNote();
          if (then) then();
        }
      } else if (next === 'code') {
        var from = null;
        var to = null;
        if (lastSpot && model.tokens[lastSpot.index]) {
          from = model.tokens[lastSpot.index].start;
          to = model.tokens[lastSpot.index].end;
        }
        defaultNote();
        openCode(from, to);
      } else {
        showHits();
        findInput.focus();
      }
    }

    tabVisual.addEventListener('click', function () {
      var spot = null;
      if (view === 'code') {
        flushCode();
        if (code) spot = model.tokenAt(code.getSelection().from);
      }
      setView('visual', function () { if (spot != null && spot >= 0) scrollToToken(spot, true); });
    });
    tabCode.addEventListener('click', function () { setView('code'); });
    tabFind.addEventListener('click', function () { setView('find'); });
    imageButton.addEventListener('click', pickImage);
    findButton.addEventListener('click', openCodeSearch);
    undoButton.addEventListener('click', undo);
    redoButton.addEventListener('click', redo);
    altOk.addEventListener('click', placeImage);
    altCancel.addEventListener('click', function () { pendingImage = null; altRow.hidden = true; defaultNote(); });
    altInput.addEventListener('keydown', function (event) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); placeImage(); }
    });
    findInput.addEventListener('input', showHits);
    replaceAll.addEventListener('click', replaceEvery);
    panelCode.addEventListener('compositionstart', onCompositionStart, true);
    panelCode.addEventListener('compositionend', onCompositionEnd, true);
    openEditors.push(onPageEvent);

    paint();

    // 시험할 때 들여다보는 창(편집 화면은 쓰지 않는다).
    root.__soyu = {
      source: function () { return model.source; },
      pairing: function () { return pairing ? { total: pairing.total, paired: pairing.paired } : null; },
      view: function () { return view; },
      codeSelection: function () { return code ? code.getSelection() : null; },
      history: function () { return { past: past.length, future: future.length, undo: !undoButton.disabled, redo: !redoButton.disabled }; },
    };

    return {
      // Sveltia가 새 값을 건넬 때마다 불린다. 우리가 방금 내보낸 값이면 아무 일도 하지 않는다.
      update: function (nextProps) {
        props = nextProps;
        // 같은 칸에 다른 글이 열렸으면(본문이 똑같더라도) 「되돌리기」 기록은 그 글의 것이 아니다.
        var id = entryId(nextProps.entry);
        var otherEntry = !!(id && openedId && id !== openedId);
        if (id) openedId = id;
        var value = String(nextProps.value == null ? '' : nextProps.value);
        if (value === model.source) { sent = value; if (otherEntry) forgetHistory(); refreshRepoImages(); return; }
        // Sveltia가 이미 가진 값 그대로 다시 그린 것이다. 우리가 보낸 값을 몇 ms 늦게 되돌려 주거나,
        // 편집 화면의 다른 곳을 눌러서 다시 그릴 때 이렇게 온다. 그 뒤에 친 글자는 아직 보내기 전일 뿐이니
        // 고치던 것을 되돌리거나 다시 그리지 않는다(되돌리면 치던 글자와 조합 중인 한글이 사라진다). 곧 보낸다.
        if (value === sent && !otherEntry) { refreshRepoImages(); return; }
        // 여기부터는 밖에서 바뀐 본문이다(다른 글을 열었거나, Sveltia가 다른 값을 건넸다).
        // 「되돌리기」 기록은 그 앞 본문의 것이라 버린다. 되돌리면 밖에서 온 것을 지우게 된다.
        if (edit) cancelEdit();
        model.load(value);
        sent = value;
        lastSpot = null;
        if (view === 'visual') paint();
        else if (view === 'code') { clearTimeout(codeTimer); codeTimer = null; freshCode(); }
        else showHits();
        forgetHistory();
      },
      destroy: function () {
        destroyed = true;
        var at = openEditors.indexOf(onPageEvent);
        if (at >= 0) openEditors.splice(at, 1);
        clearTimeout(codeTimer);
        clearTimeout(emitTimer);
        clearTimeout(heldSave);
        clearTimeout(imageTimer);
        cancelAnimationFrame(viewportFrame);
        if (window.visualViewport) window.visualViewport.removeEventListener('resize', onViewport);
        window.removeEventListener('resize', onViewport);
        if (code) code.destroy();
      },
    };
  }

  /* ───────── Sveltia에 알리기 ───────── */

  function controlProps(p) {
    return { value: p.value, onChange: p.onChange, getAsset: p.getAsset, pickFile: p.pickFile, entry: p.entry };
  }

  var BodyControl = createClass({
    componentDidMount: function () { this.editor = createEditor(this.root, controlProps(this.props)); },
    componentDidUpdate: function () { if (this.editor) this.editor.update(controlProps(this.props)); },
    componentWillUnmount: function () { if (this.editor) this.editor.destroy(); },
    render: function () {
      var self = this;
      return h('div', { className: 'soyu-body', id: this.props.forID, ref: function (node) { if (node) self.root = node; } });
    },
  });

  CMS.registerFieldType('bloghtml', BodyControl);

  // 시험할 때 쓰려고 속을 내놓는다(편집 화면은 쓰지 않는다).
  window.SoyuBodyEditor = {
    scan: scan, decode: decode, Model: Model, align: align, frameDocument: frameDocument,
    imageTags: imageTags, imageWidth: imageWidth, setImageWidth: setImageWidth, imageRemoval: imageRemoval,
    guardLiquid: guardLiquid, emptyLine: emptyLine,
  };
})();
