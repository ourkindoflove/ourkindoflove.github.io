// admin/preview.js — Sveltia 편집 화면의 미리보기 칸: 본문 HTML을 블로그에 보이는 모습대로 그린다.
//
// 본문 칸(admin/body-editor.js)은 HTML을 적힌 그대로 저장한다. Sveltia의 기본 미리보기는 그 글자만 보여 준다.
// 여기서는 본문을 HTML로 그리고, 블로그 빌드가 하는 일 중 눈에 띄는 것만 흉내 낸다.
//   - [삽화N] → 「삽화」 칸의 N번째 그림 (_plugins/post-illustrations.rb)
//   - ![설명](주소) → 그림 (_plugins/markdown-image-rescue.rb)
//   - 상태창(.bp-risu)이 칸보다 넓으면 비율 그대로 줄이기 (_layouts/post.html)
//   - 본문이 <html>로 시작하는 통째 HTML 작품 → 액자(iframe) (_plugins/standalone-works.rb)
// 맨 위에는 이 글의 상태(초안, 비밀글, 공개)를 한 줄로 보여 준다(stateBar).
// 막 올려서 아직 커밋되지 않은 그림도 보이도록 주소는 getAsset으로 바꾼다.
// 타이핑할 때마다 다시 그리면 그림이 깜빡여서, 입력이 멈추고 0.4초 뒤에 그린다.

/* global CMS, createClass, h */
(function () {
  'use strict';

  // 블로그(Chirpy)가 모든 본문 그림에 주는 기본값: 칸 폭까지만, 비율 유지. 이게 없으면 큰 삽화가 원래 크기로 카드 밖까지 나간다.
  var PREVIEW_CSS = '.blog-preview img { max-width: 100%; height: auto; }';
  var MARKER = /\\?\[\s*삽화\s*(\d+)\s*\\?\]/g;
  var STANDALONE = /^\s*(?:<!doctype\s+html|<html[\s>])/i; // 통째 HTML 작품 (_plugins/standalone-works.rb)
  var MD_IMAGE = /!\[([^\]\n]*)\]\(\s*([^\s()]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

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

  function fitWidgets(root) {
    var list = root.querySelectorAll('.bp-risu');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      el.style.zoom = '';
      var have = el.clientWidth, need = el.scrollWidth;
      if (have > 0 && need > have + 1) el.style.zoom = String(have / need);
    }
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
            frame.srcdoc = raw;
            self.body.appendChild(frame);
          }
          return;
        }
        var html = bodyHtml(self.props.entry, self.props.getAsset);
        if (html !== self.shown) {
          self.shown = html;
          self.body.innerHTML = html;
        }
        fitWidgets(self.body);
      }, now ? 0 : 400);
    },
    render: function () {
      var self = this;
      var entry = this.props.entry;
      var cover = entry.getIn(['data', 'image']);
      var description = entry.getIn(['data', 'description']);
      return h('div', { className: 'blog-preview', style: { maxWidth: '860px', margin: '0 auto', fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif", lineHeight: 1.7, color: '#34343c' } },
        h('style', null, PREVIEW_CSS),
        stateBar(entry),
        h('h1', { style: { fontSize: '1.9em', fontWeight: 400, margin: '0.4em 0 0.2em' } }, entry.getIn(['data', 'title']) || ''),
        description ? h('p', { style: { color: '#6c757d', margin: '0 0 1em' } }, description) : null,
        cover ? h('img', { src: assetUrl(this.props.getAsset, cover), alt: '', style: { width: '100%', borderRadius: '6px', margin: '0 0 1.5em' } }) : null,
        h('div', { ref: function (el) { self.body = el; } })
      );
    },
  });

  CMS.registerPreviewTemplate('posts', PostPreview);
})();
