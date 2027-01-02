// admin/site-images.js — 편집 화면에서 글 그림을 블로그가 아니라 원고 저장소에서 읽어 보여 준다.
//
// 블로그에는 공개 글에 쓰인 그림만 나간다(_plugins/prune-unused-images.rb). 비밀글의 그림은 잠겨서 나간다.
// 그래서 초안·비밀글의 그림, 막 올려서 아직 블로그에 없는 그림은 /assets/img/posts/… 주소로 불러도 없다.
// 편집 화면은 Sveltia의 getAsset으로 그 그림을 찾는다. Sveltia는 로그인한 GitHub 계정으로 원고 저장소에서
// 그림을 받아 임시 주소(blob:)를 준다. 블로그에서 받아 오지 않으니 비밀글의 그림도 밖으로 나가지 않는다.
//
// 바꾸는 것은 화면에 그린 사본(액자, 미리보기 칸)의 주소뿐이다. 원문은 건드리지 않는다.
// 원래 주소는 data-soyu-<속성>에 두고(<style> 묶음의 원래 글자는 이 파일이 기억한다), 다시 부를 때마다 거기서 새로 찾는다.
// Sveltia는 그림을 받아 오는 데 시간이 걸린다. 처음에는 원래 주소를 주고, 다 받으면 화면을 다시 그리게 한다.
// 그때 다시 부르면 임시 주소로 바뀐다. 임시 주소는 Sveltia가 만들고 치우므로 여기서 만들거나 지우지 않는다.
//
// 바꾸는 곳: src(그림, 영상), srcset, poster, style 속성의 url(…), <style> 묶음 안의 url(…).

(function () {
  'use strict';

  // 예전 주소가 절대 경로로 남은 그림도 편집할 때는 원고 저장소에서 읽는다.
  var OLD_ASSETS = 'https://ourkindoflove.github.io/assets/';
  var SITE_PATH = /^\/(?!\/)/; // 블로그 안의 주소(/로 시작). //로 시작하는 바깥 주소는 아니다
  var CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^'"()\s]+))\s*\)/gi;
  var ATTRS = [
    { name: 'src', find: '[src^="/"], [src^="' + OLD_ASSETS + '"]' },
    { name: 'srcset', find: '[srcset]' },
    { name: 'poster', find: '[poster^="/"]' },
    { name: 'style', find: '[style*="url(" i]' },
  ];
  var styleSource = new WeakMap(); // <style> → 원래 글자
  var written = {}; // 속성 이름 → (요소 → 이 파일이 마지막으로 넣은 값)
  ATTRS.forEach(function (attr) { written[attr.name] = new WeakMap(); });

  // 블로그 안의 주소 하나 → 보여 줄 주소. 저장소에 없거나 아직 받는 중이면 원래 주소 그대로.
  function resolve(getAsset, path) {
    if (path && path.indexOf(OLD_ASSETS) === 0) path = '/assets/' + path.slice(OLD_ASSETS.length);
    if (!getAsset || !path || !SITE_PATH.test(path)) return path;
    try {
      var asset = getAsset(path);
      if (!asset) return path;
      return asset.url || String(asset) || path;
    } catch (e) {
      return path;
    }
  }

  function cssText(text, getAsset) {
    CSS_URL.lastIndex = 0;
    return text.replace(CSS_URL, function (all, double, single, bare) {
      var path = double != null ? double : single != null ? single : bare;
      var url = resolve(getAsset, path);
      if (url === path) return all;
      var quote = single != null ? "'" : '"';
      return 'url(' + quote + url + quote + ')';
    });
  }

  // srcset: "주소 설명, 주소 설명". 주소 안에 쉼표가 있는 것은 다루지 않는다(블로그 글에는 srcset이 없다).
  function srcsetText(value, getAsset) {
    return value.replace(/(^|,)(\s*)([^\s,]+)/g, function (all, comma, space, url) {
      return comma + space + resolve(getAsset, url);
    });
  }

  function valueFor(name, value, getAsset) {
    if (name === 'style') return cssText(value, getAsset);
    if (name === 'srcset') return srcsetText(value, getAsset);
    return resolve(getAsset, value);
  }

  // root(문서나 요소) 안에서 그린 사본의 글 그림 주소를 바꾼다. 몇 번 불러도 된다. 무엇이든 바꿨으면 true.
  // 원래 주소가 그대로인 곳(저장소에 없는 그림, 블로그 밖 주소)은 건드리지 않는다.
  // 찾은 주소가 지난번과 같으면 속성을 다시 쓰지 않는다. 그사이 편집 화면이 그 속성에 더한 것
  // (상태창을 칸 폭에 맞추는 style의 zoom)을 지우지 않으려고.
  function rewrite(root, getAsset) {
    if (!root || !root.querySelectorAll || !getAsset) return false;
    var changed = false;
    ATTRS.forEach(function (attr) {
      var keep = 'data-soyu-' + attr.name;
      var list = root.querySelectorAll(attr.find + ', [' + keep + ']');
      for (var i = 0; i < list.length; i++) {
        var node = list[i];
        var kept = node.hasAttribute(keep);
        var original = kept ? node.getAttribute(keep) : node.getAttribute(attr.name);
        if (original == null) continue;
        var next = valueFor(attr.name, original, getAsset);
        if (!kept) {
          if (next === original) continue;
          node.setAttribute(keep, original);
        } else if (written[attr.name].get(node) === next) {
          continue;
        }
        written[attr.name].set(node, next);
        node.setAttribute(attr.name, next);
        changed = true;
      }
    });
    var styles = root.querySelectorAll('style:not([data-soyu])');
    for (var j = 0; j < styles.length; j++) {
      var style = styles[j];
      var source = styleSource.has(style) ? styleSource.get(style) : style.textContent;
      if (source.indexOf('url(') < 0 && source.indexOf('URL(') < 0) continue;
      var css = cssText(source, getAsset);
      if (css === source && !styleSource.has(style)) continue;
      styleSource.set(style, source);
      if (style.textContent !== css) { style.textContent = css; changed = true; }
    }
    return changed;
  }

  window.SoyuSiteImages = { rewrite: rewrite };
})();
