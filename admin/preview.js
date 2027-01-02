// admin/preview.js — Sveltia 편집 화면의 미리보기 칸: 본문 HTML을 블로그에 보이는 모습대로 그린다.
//
// 본문 칸(admin/body-editor.js)은 HTML을 적힌 그대로 저장한다. Sveltia의 기본 미리보기는 그 글자만 보여 준다.
// 여기서는 본문을 HTML로 그리고, 블로그 빌드가 하는 일 중 눈에 띄는 것만 흉내 낸다.
//   - [삽화N] → 「삽화」 칸의 N번째 그림 (_plugins/post-illustrations.rb)
//   - ![설명](주소) → 그림 (_plugins/markdown-image-rescue.rb)
//   - 상태창(.bp-risu)이 칸보다 넓으면 비율 그대로 줄이기 (_layouts/post.html)
//   - 본문이 <html>로 시작하는 통째 HTML 작품 → 액자(iframe) (_plugins/standalone-works.rb)
//   - 유튜브 상자 → 블로그 주소의 admin/yt.html 을 거쳐 부르기(youtubeFrames, 아래 설명)
// 맨 위에는 이 글의 상태(초안, 비밀글, 공개)를 한 줄로 보여 준다(stateBar).
// 공개 글이면 그 아래에 공개 전에 한 번 볼 것(성인 표시·챗챈 태그, 빈 설명, 블로그에 없는 글로 가는 링크)을 쪽지로 붙인다(reminders).
// 블로그에 없는 그림(초안·비밀글의 그림, 막 올린 그림)도 보이도록, 그린 뒤에 글 그림 주소를 getAsset으로
// 저장소에서 읽은 주소로 바꾼다(admin/site-images.js: 그림, srcset, style 속성과 <style> 묶음의 바탕 그림, 통째 HTML 작품 안).
// 타이핑할 때마다 다시 그리면 그림이 깜빡여서, 입력이 멈추고 0.4초 뒤에 그린다.

/* global CMS, createClass, h */
(function () {
  'use strict';

  // 블로그(Chirpy)가 모든 본문 그림에 주는 기본값: 칸 폭까지만, 비율 유지. 이게 없으면 큰 삽화가 원래 크기로 카드 밖까지 나간다.
  var PREVIEW_CSS = '.blog-preview img { max-width: 100%; height: auto; }';
  var MARKER = /\\?\[\s*삽화\s*(\d+)\s*\\?\]/g;
  var STANDALONE = /^\s*(?:<!doctype\s+html|<html[\s>])/i; // 통째 HTML 작품 (_plugins/standalone-works.rb)
  var MD_IMAGE = /!\[([^\]\n]*)\]\(\s*([^\s()]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

  // 유튜브 상자. 미리보기 칸은 blob: 주소의 문서라서, 거기서 바로 부른 유튜브에는 Referer가 붙지 않고
  // 유튜브는 「재생할 수 없음」으로 거절한다(블로그에서는 잘 나온다). 그래서 그린 사본에서만 유튜브 embed 주소를
  // 블로그와 같은 주소에 있는 admin/yt.html 로 바꾼다. 그 페이지가 유튜브를 부르면 블로그 주소가 Referer로 붙는다.
  // 넘기는 것은 영상 번호와 시작 초뿐이고, 상자의 크기·꾸밈 속성(style, width, class 등)은 그대로 둔다. 원문은 건드리지 않는다.
  // 주소는 이 파일의 자리를 기준으로 만든다. 미리보기 문서(blob:)에서는 /admin/yt.html 같은 상대 주소가 풀리지 않는다.
  var YT_EMBED = /(<iframe\b[^>]*?\ssrc\s*=\s*)(["'])(?:https?:)?\/\/(?:www\.)?youtube(-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})([^"'<>]*)\2/gi;
  var YT_HELPER = (function () {
    try {
      return new URL('yt.html', document.currentScript.src).href;
    } catch (e) {
      return location.origin + '/admin/yt.html';
    }
  })();

  function youtubeFrames(html) {
    return html.replace(YT_EMBED, function (all, head, quote, nocookie, id, rest) {
      if (rest && !/^[?&#]/.test(rest)) return all; // 번호가 11자보다 긴 것: 모르는 꼴이라 그대로 둔다
      var start = /[?&](?:amp;)?start=(\d{1,6})(?!\d)/i.exec(rest);
      return head + quote + YT_HELPER + '?v=' + id + (start ? '&amp;start=' + start[1] : '') + (nocookie ? '&amp;nc=1' : '') + quote;
    });
  }

  function escapeAttr(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function assetUrl(getAsset, path) {
    if (!path) return '';
    try {
      var asset = getAsset(path);
      return asset ? String(asset) : path;
    } catch (e) {
      return path;
    }
  }

  function plain(value) {
    return value && typeof value.toJS === 'function' ? value.toJS() : value;
  }

  function illustHtml(item, getAsset) {
    var it = item && typeof item === 'object' ? item : { image: item };
    var width = parseInt(String(it.width == null ? '' : it.width).replace('%', ''), 10);
    var style = width >= 1 && width <= 99 ? ' style="width: ' + width + '%; height: auto;"' : '';
    return '<span class="post-illust" style="display: block; text-align: center; margin: 1.2em 0;">'
      + '<img src="' + escapeAttr(assetUrl(getAsset, it.image)) + '" alt="' + escapeAttr(it.alt) + '"' + style + '></span>';
  }

  function bodyHtml(entry, getAsset) {
    var body = String(entry.getIn(['data', 'body']) || '');
    var items = plain(entry.getIn(['data', 'illust'])) || [];
    return body
      .replace(MARKER, function (all, n) {
        var item = items[parseInt(n, 10) - 1];
        return item ? illustHtml(item, getAsset) : all;
      })
      .replace(MD_IMAGE, function (all, alt, src) {
        return '<img src="' + escapeAttr(assetUrl(getAsset, src)) + '" alt="' + escapeAttr(alt) + '">';
      });
  }

  // 미리보기 맨 위의 상태 줄: 이 글이 초안인지, 비밀글인지, 공개 글인지.
  // 「공개」와 「비밀글」 단추가 글 머리 칸 사이에 있어서, 잘못 눌러도 눈에 띄게 한다.
  // 읽는 법은 블로그 빌드와 같다. published 는 false 일 때만 초안이고 칸이 없으면 공개 글이다(옛 글 대부분이 그렇다).
  // secret 은 _plugins/locked-posts.rb 처럼 true, 또는 글자 true·yes·on·1 이면 비밀글이다.
  var SECRET_WORDS = ['true', 'yes', 'on', '1'];
  var STATES = {
    public: { label: '공개', text: '저장하면 블로그에 그대로 보여요.', chip: '#5f6673', back: '#eceef2' },
    draft: { label: '초안', text: '아직 블로그에 보이지 않아요.', chip: '#8a5a00', back: '#fbeccb' },
    secret: { label: '비밀글', text: '암호로 잠가서 내보내고, 「비밀글」(/locked/)에서 암호를 넣어야 열려요.', chip: '#5b3fa0', back: '#ebe4fa' },
  };

  function isSecret(value) {
    if (value === true) return true;
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    return SECRET_WORDS.indexOf(String(value).trim().toLowerCase()) >= 0;
  }

  function stateBar(entry) {
    var draft = entry.getIn(['data', 'published']) === false;
    var secret = isSecret(entry.getIn(['data', 'secret']));
    var keys = draft || secret ? [draft && 'draft', secret && 'secret'].filter(Boolean) : ['public'];
    // 미리보기 칸의 글자색은 늘 짙은 색이라, 이 줄도 제 바탕색을 가져서 편집 화면이 밤 모드여도 읽힌다.
    return h('div', {
      className: 'soyu-state', 'data-state': keys.join(' '), role: 'status',
      style: { display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'baseline', margin: '0 0 0.6em', padding: '6px 10px', borderRadius: '8px', background: '#f7f7f9', border: '1px solid #e4e5ea', color: '#4a4d57', fontSize: '13px', lineHeight: 1.5 },
    }, keys.map(function (key) {
      var s = STATES[key];
      return h('span', { key: key, className: 'soyu-state-' + key },
        h('b', { style: { display: 'inline-block', marginRight: '6px', padding: '0 8px', borderRadius: '999px', background: s.back, color: s.chip, fontWeight: 700 } }, s.label),
        s.text);
    }));
  }

  // 상태 줄 아래의 「공개 전에 한 번 봐요」 쪽지. 공개 글(초안도 비밀글도 아닌 글)에만 붙는다.
  // 알려 주기만 한다. 저장을 막거나 글의 칸을 바꾸지 않는다. 칸을 고치면 미리보기가 다시 그려지면서 곧바로 사라진다.
  // 2026-12-15에 설명을 빠뜨린 글을 다시 열고, 「성인 표시」 태그가 붙은 채로 공개한 일이 있어서 더했다.
  var ADULT_TAG = '성인 표시';
  var CHATCHAN_TAG = /^챗챈/;
  // 본문 속 다른 글로 가는 링크: href="/posts/<슬러그>/", 블로그 전체 주소, ](/posts/<슬러그>/) 꼴.
  var POST_LINK = /(?:href\s*=\s*["']?|\]\(\s*)(?:https?:\/\/ourkindoflove\.github\.io)?\/posts\/([A-Za-z0-9_-]+)\/?(?=["'\s>)#?])/gi;
  // 편집기와 읽는 주소가 다르면 배포할 때 편집기 head에 읽는 주소만 넣는다.
  // 다른 주소로 보낼 때는 공개 글의 존재만 확인하고 로그인 정보는 보내지 않는다.
  var readerMeta = document.querySelector('meta[name="blog-reader-origin"]');
  var readerOrigin = readerMeta ? readerMeta.content : '';
  // Sveltia 안의 글 목록은 밖에서 읽는 길이 없어서(공개된 함수가 없다) 블로그가 지금 보여 주는 것으로 본다.
  // 그래서 방금 공개해 아직 블로그에 올라가지 않은 글(1~2분)도 「없는 글」로 나온다. 쪽지라 그 정도는 괜찮다.
  // 답은 글마다 기억한다. 없던 글은 1분이 지나면 다시 묻는다(그사이 공개했을 수 있다). 묻지 못하면 아무 말도 하지 않는다.
  var linkCache = {}; // 슬러그 → { ok: true(있음) | false(없음) | null(묻는 중·모름), at: 물은 때 }
  var RECHECK_MS = 60000;

  function tagList(entry) {
    var tags = plain(entry.getIn(['data', 'tags']));
    if (tags == null) return [];
    return (Array.isArray(tags) ? tags : [tags]).map(function (tag) { return String(tag == null ? '' : tag).trim(); });
  }

  function linkedSlugs(entry) {
    var body = String(entry.getIn(['data', 'body']) || '');
    if (readerOrigin) body = body.split(readerOrigin + '/posts/').join('/posts/');
    var self = String(entry.getIn(['data', 'slug']) || '');
    var seen = {}, out = [];
    POST_LINK.lastIndex = 0;
    var m;
    while ((m = POST_LINK.exec(body))) {
      if (m[1] !== self && !seen[m[1]]) { seen[m[1]] = true; out.push(m[1]); }
    }
    return out;
  }

  // 아직 모르는 글을 블로그에 묻는다. 답이 오면 onAnswer 를 부른다(미리보기를 다시 그리게).
  function askLinks(slugs, onAnswer) {
    var now = Date.now();
    slugs.forEach(function (slug) {
      var known = linkCache[slug];
      if (known && (known.ok === true || known.ok === null || now - known.at < RECHECK_MS)) return;
      linkCache[slug] = { ok: null, at: now };
      if (typeof fetch !== 'function') return;
      fetch(readerOrigin + '/posts/' + encodeURIComponent(slug) + '/', { method: 'HEAD', cache: 'no-store', credentials: 'omit' })
        .then(function (res) {
          // 404 만 「없음」이다. 다른 오류는 모르는 것으로 둔다.
          linkCache[slug] = { ok: res.ok ? true : res.status === 404 ? false : null, at: Date.now() };
          if (linkCache[slug].ok !== null) onAnswer();
        }, function () {
          linkCache[slug] = { ok: null, at: Date.now() - RECHECK_MS * 10 };
        });
    });
  }

  // 지금 붙여야 할 쪽지들: [{ key, text }]. 공개 글이 아니면 빈 목록.
  function reminders(entry, onAnswer) {
    if (entry.getIn(['data', 'published']) === false || isSecret(entry.getIn(['data', 'secret']))) return [];
    var out = [];
    var tags = tagList(entry);
    if (tags.indexOf(ADULT_TAG) >= 0) out.push({ key: 'adult', text: '「' + ADULT_TAG + '」 태그가 아직 붙어 있어요.' });
    var description = entry.getIn(['data', 'description']);
    if (description == null || String(description).trim() === '') {
      out.push({ key: 'description', text: '「한 줄 설명」이 비어 있어요. 비워 두면 글 목록에 본문 첫머리가 나와요.' });
    }
    var chat = tags.filter(function (tag) { return CHATCHAN_TAG.test(tag); });
    if (chat.length) {
      out.push({ key: 'chatchan', text: chat.map(function (tag) { return '「' + tag + '」'; }).join(', ') + ' 태그가 아직 있어요. 공개할 때 빼던 태그예요.' });
    }
    var slugs = linkedSlugs(entry);
    askLinks(slugs, onAnswer);
    var missing = slugs.filter(function (slug) { return linkCache[slug] && linkCache[slug].ok === false; });
    if (missing.length) {
      out.push({ key: 'links', text: '아직 블로그에 없는 글로 가는 링크가 있어요(초안이거나 막 공개한 글): ' + missing.join(', ') });
    }
    return out;
  }

  // 노란 쪽지. 미리보기 칸은 편집 화면이 밤 모드여도 밝은 종이라, 상태 줄처럼 제 바탕색과 글자색을 정해 둔다.
  function reminderNote(items) {
    if (!items.length) return null;
    return h('div', {
      className: 'soyu-remind', 'data-remind': items.map(function (it) { return it.key; }).join(' '), role: 'note',
      style: { margin: '0 0 0.6em', padding: '6px 10px', borderRadius: '8px', background: '#fff6dc', border: '1px solid #f0d48a', color: '#5c4300', fontSize: '13px', lineHeight: 1.5, overflowWrap: 'anywhere' },
    },
    h('b', { style: { display: 'block', fontWeight: 700 } }, '공개 전에 한 번 봐요'),
    items.map(function (it) {
      // 줄이 넘치면 둘째 줄을 점 뒤에 맞춰 들여 쓴다(좁은 휴대폰에서 어디서 새 항목이 시작하는지 보이게).
      return h('span', { key: it.key, className: 'soyu-remind-' + it.key, style: { display: 'block', paddingLeft: '0.9em', textIndent: '-0.9em' } }, '· ' + it.text);
    }));
  }

  function fitWidgets(root) {
    var list = root.querySelectorAll('.bp-risu');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      el.style.zoom = '';
      var have = el.clientWidth, need = el.scrollWidth;
      if (have > 0 && need > have + 1) el.style.zoom = String(have / need);
    }
  }

  // 그린 사본의 글 그림 주소를 저장소에서 읽은 주소로 바꾼다. Sveltia가 그림을 다 받아 오면 미리보기를 다시 그리게
  // 하므로(componentDidUpdate → paint) 그때마다 다시 부른다. 원문은 건드리지 않는다.
  function showRepoImages(root, getAsset) {
    if (root && window.SoyuSiteImages) window.SoyuSiteImages.rewrite(root, getAsset);
  }

  var PostPreview = createClass({
    componentDidMount: function () { this.paint(true); },
    componentDidUpdate: function () { this.paint(false); },
    componentWillUnmount: function () { clearTimeout(this.timer); },
    paint: function (now) {
      var self = this;
      clearTimeout(self.timer);
      self.timer = setTimeout(function () {
        if (!self.body) return;
        var raw = String(self.props.entry.getIn(['data', 'body']) || '');
        if (STANDALONE.test(raw)) {
          // 통째 HTML 작품: 블로그처럼 액자 안에 따로 그린다(작품의 CSS가 편집 화면으로 새지 않게).
          if (raw !== self.shown) {
            self.shown = raw;
            self.body.innerHTML = '';
            var frame = document.createElement('iframe');
            frame.setAttribute('title', '작품 미리보기');
            frame.style.cssText = 'display:block;width:100%;height:80vh;border:0;border-radius:12px;';
            frame.addEventListener('load', function () {
              try { showRepoImages(frame.contentDocument, self.props.getAsset); } catch (e) { /* 액자를 못 열면 그대로 둔다 */ }
            });
            frame.srcdoc = raw;
            self.body.appendChild(frame);
          } else {
            var shown = self.body.querySelector('iframe');
            try { showRepoImages(shown && shown.contentDocument, self.props.getAsset); } catch (e) { /* 그대로 둔다 */ }
          }
          return;
        }
        var html = youtubeFrames(bodyHtml(self.props.entry, self.props.getAsset));
        if (html !== self.shown) {
          self.shown = html;
          self.body.innerHTML = html;
        }
        showRepoImages(self.body, self.props.getAsset);
        fitWidgets(self.body);
      }, now ? 0 : 400);
    },
    render: function () {
      var self = this;
      var entry = this.props.entry;
      var cover = entry.getIn(['data', 'image']);
      var description = entry.getIn(['data', 'description']);
      // 글자색을 짙게 정하니 바탕도 밝게 정해 둔다. 편집 화면이 밤 모드여도 미리보기는 블로그의 낮 모습(밝은 종이)이다.
      return h('div', { className: 'blog-preview', style: { maxWidth: '860px', margin: '0 auto', fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif", lineHeight: 1.7, color: '#34343c', background: '#fff', colorScheme: 'light' } },
        h('style', null, PREVIEW_CSS),
        stateBar(entry),
        reminderNote(reminders(entry, function () { if (self.body) self.forceUpdate(); })),
        h('h1', { style: { fontSize: '1.9em', fontWeight: 400, margin: '0.4em 0 0.2em' } }, entry.getIn(['data', 'title']) || ''),
        description ? h('p', { style: { color: '#6c757d', margin: '0 0 1em' } }, description) : null,
        cover ? h('img', { src: assetUrl(this.props.getAsset, cover), alt: '', style: { width: '100%', borderRadius: '6px', margin: '0 0 1.5em' } }) : null,
        h('div', { ref: function (el) { self.body = el; } })
      );
    },
  });

  // 「전체 글」, 「초안 모아 공개」와 작품별 목록(admin/config.yml)은 같은 글을 보여 주니, 미리보기도 같은 것을 써요.
  // 작품별 목록을 더하면 여기에도 이름을 더해요.
  ['posts', 'publish-drafts', 'work-sl', 'work-haniel', 'work-yevgeniy', 'work-mcclelland'].forEach(function (name) {
    CMS.registerPreviewTemplate(name, PostPreview);
  });
})();
