// 초안 모아 공개의 일괄 편집에만 붙는 마지막 확인.
// Sveltia 0.262.1의 일괄 저장은 개별 편집 화면의 미리보기와 저장 이벤트를 거치지 않는다.
// 선택한 줄은 이 창에만 보여 준다. 파일을 쓰는 일은 확인 뒤에도 Sveltia가 맡는다.
(function () {
  'use strict';

  let approved;
  const drafts = () => /^#\/collections\/publish-drafts(?:[?]|$)/.test(location.hash);

  function selection(save) {
    const table = document.querySelector('[role=table][aria-rowcount]');
    const status = save.parentElement.querySelector('[role=status]');
    if (!table || !status || table.querySelectorAll('[role=columnheader]').length !== 2) return;
    const count = Number(status.textContent.replace(/[^\d]/g, ''));
    const lines = [];
    for (const control of table.querySelectorAll('[role=switch][aria-checked=true]')) {
      const header = control.closest('[role=row]')?.querySelector('[role=rowheader]');
      if (!header?.textContent.trim()) return;
      lines.push(header.textContent.trim());
    }
    // 화면 밖의 선택이 누락되거나 편집기 판이 달라져도 일부만 확인하고 저장하지 않는다.
    if (count && count === lines.length) return lines;
  }

  function ask(save, lines) {
    const box = document.createElement('dialog');
    box.setAttribute('aria-labelledby', 'draft-heading');
    box.style.cssText = 'box-sizing:border-box;width:min(36rem,92vw);max-height:85dvh;border:1px solid #8888;border-radius:1rem;padding:1.5rem;line-height:1.65;word-break:keep-all;overflow-wrap:anywhere;background:Canvas;color:CanvasText;color-scheme:light dark';
    const add = (name, text, parent = box) => {
      const node = document.createElement(name);
      node.textContent = text;
      parent.append(node);
      return node;
    };
    const n = lines?.length;
    const heading = add('h2', n ? '선택한 초안 ' + n + '편을 공개할까요?' : '공개할 글을 다시 확인해 주세요');
    heading.id = 'draft-heading';
    heading.style.cssText = 'margin:0;font-size:1.18rem;color:inherit';
    if (n) {
      add('p', '저장하면 바로 발행이 시작돼요. 비밀글은 잠긴 채로 올라가고, 태그와 설명은 그대로 남아요.');
      const list = add('ol', '');
      list.style.cssText = 'max-height:40dvh;overflow:auto;padding-inline-start:1.75rem;margin-block:1em';
      list.tabIndex = 0;
      for (const title of lines) {
        const item = add('li', title, list);
        item.style.paddingBlock = '.38rem';
        if (/\[비밀글\]|\[설명 없음\]|성인 표시|챗챈/.test(title)) item.style.fontWeight = 'bold';
      }
    } else {
      add('p', '선택한 글 수와 화면의 목록이 맞지 않아 저장하지 않았어요. 목록을 확인하거나 글을 한 편씩 열어 주세요.');
    }
    const bar = add('div', '');
    bar.style.cssText = 'display:flex;gap:.6rem;justify-content:end;flex-wrap:wrap';
    const button = label => {
      const el = add('button', label, bar);
      el.type = 'button';
      el.style.cssText = 'font:inherit;border:1px solid currentColor;border-radius:.5rem;min-height:44px;padding:.5em .85em;cursor:pointer;color:inherit;background:transparent';
      return el;
    };
    const cancel = button('돌아가기');
    cancel.autofocus = true;
    cancel.onclick = () => box.close();
    if (n) {
      const publish = button(n + '편 공개하기');
      publish.style.background = '#235745';
      publish.style.color = 'white';
      publish.onclick = () => {
        box.close();
        if (!drafts() || !save.isConnected || save.disabled) return;
        // 확인 창이 떠 있는 동안 목록이 바뀌면 새 목록으로 다시 묻는다.
        if (JSON.stringify(selection(save)) === JSON.stringify(lines)) approved = save;
        try { save.click(); } finally { approved = null; }
      };
    }
    const leave = () => box.close();
    window.addEventListener('hashchange', leave);
    box.addEventListener('close', () => {
      window.removeEventListener('hashchange', leave);
      box.remove();
    }, { once: true });
    document.body.append(box);
    box.showModal();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button === approved || !drafts()) return;
    // 키보드와 마우스가 누르는 같은 저장 단추. 일반 글 편집과 ‘취소’에는 개입하지 않는다.
    if (button.getAttribute('aria-label') !== 'Save Bulk Edits' &&
        !(button.matches('.primary') && button.parentElement.querySelector('[role=status].count'))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    ask(button, selection(button));
  }, true);
})();
