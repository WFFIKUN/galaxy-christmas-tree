import {
  MAX_SHARE_PHOTOS, createTreeShare, requestTreeShare, treeShareIdentity, treeShareUrl,
} from '../storage/TreeShare.js';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, className = 'tool-btn') {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export class TreeShareDialog {
  constructor(getTree) {
    this.getTree = getTree;
    this.dialog = document.getElementById('tree-share-dialog');
    this.title = document.getElementById('tree-share-title');
    this.content = document.getElementById('tree-share-content');
    this.status = document.getElementById('tree-share-status');
    this.closeButton = document.getElementById('tree-share-close');
    this.dialog.addEventListener('cancel', (event) => {
      if (this.closeButton.disabled) event.preventDefault();
    });
    document.getElementById('btn-tree-share').addEventListener('click', () => this.selectPhotos());
    document.getElementById('btn-tree-share-manage').addEventListener('click', () => {
      this.open('管理分享');
      this.manage();
    });
  }

  open(title) {
    this.title.textContent = title;
    this.content.replaceChildren();
    this.status.textContent = '';
    if (!this.dialog.open) this.dialog.showModal();
  }

  selectPhotos() {
    this.open('分享圣诞树');
    const tree = this.getTree();
    if (!tree.photos.length) {
      this.status.textContent = '请先上传照片，再生成分享二维码。';
      return;
    }
    const note = element('p', '选中的照片、当前主题和祝福将一起分享。拿到链接或二维码的人都能查看。', 'photo-modal-tip');
    const grid = element('div', '', 'photo-grid tree-share-selection');
    const choices = tree.photos.map((src, index) => {
      const card = element('label', '', 'photo-thumb-card');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.setAttribute('aria-label', '选择第 ' + (index + 1) + ' 张照片');
      checkbox.checked = index < MAX_SHARE_PHOTOS;
      const img = element('img');
      img.src = src;
      img.alt = '';
      img.loading = 'lazy';
      card.append(img, checkbox);
      grid.append(card);
      return checkbox;
    });
    const actions = element('div', '', 'photo-modal-actions');
    const submit = button('上传并生成二维码', async () => {
      const photos = tree.photos.filter((_, index) => choices[index].checked);
      submit.disabled = this.closeButton.disabled = true;
      choices.forEach((choice) => { choice.disabled = true; });
      try {
        const id = await createTreeShare({ ...tree, photos }, {
          onProgress: (message) => { this.status.textContent = message; },
        });
        await this.showLink(id);
      } catch (error) {
        this.status.textContent = error.message;
      } finally {
        this.closeButton.disabled = false;
        choices.forEach((choice) => { choice.disabled = false; });
        submit.disabled = false;
      }
    }, 'tool-btn active');
    const update = () => {
      const count = choices.filter((choice) => choice.checked).length;
      this.status.textContent = '已选 ' + count + ' 张 · 每份最多 ' + MAX_SHARE_PHOTOS + ' 张';
      submit.disabled = !count || count > MAX_SHARE_PHOTOS;
    };
    grid.addEventListener('change', update);
    actions.append(submit);
    this.content.append(note, grid, actions);
    update();
  }

  async showLink(shareId) {
    this.open('圣诞树分享二维码');
    const url = treeShareUrl(shareId);
    const field = element('input', '', 'blessing-input tree-share-link');
    field.readOnly = true;
    field.value = url;
    field.setAttribute('aria-label', '分享链接');
    field.addEventListener('focus', () => field.select());
    const actions = element('div', '', 'photo-modal-actions');
    const open = element('a', '打开分享', 'tool-btn');
    open.href = url;
    open.target = '_blank';
    open.rel = 'noopener';
    actions.append(button('复制链接', async () => {
      try {
        await navigator.clipboard.writeText(url);
        this.status.textContent = '链接已复制';
      } catch {
        field.focus();
        this.status.textContent = '请手动复制选中的链接';
      }
    }), open);
    this.content.append(field, actions);
    this.status.textContent = '链接已生成，好友可以直接打开或扫码查看。';
    try {
      const { default: QRCode } = await import('qrcode');
      const src = await QRCode.toDataURL(url, { width: 512, margin: 3 });
      const image = element('img', '', 'tree-share-qr');
      image.src = src;
      image.alt = '星河圣诞树分享二维码';
      const download = element('a', '保存二维码', 'tool-btn active');
      download.href = src;
      download.download = '圣诞树分享二维码.png';
      field.before(image);
      actions.append(download);
    } catch {
      this.status.textContent = '二维码暂时无法生成，仍可复制链接分享。';
    }
  }

  async manage() {
    const identity = treeShareIdentity();
    if (!identity) {
      this.status.textContent = '此浏览器还没有可管理的分享。';
      return;
    }
    this.status.textContent = '正在读取分享记录…';
    this.closeButton.disabled = true;
    try {
      const result = await requestTreeShare({ action: 'list', ...identity });
      const list = element('div', '', 'tree-share-history');
      const actions = element('div', '', 'photo-modal-actions');
      const update = async (action, shareId) => {
        if (action === 'revoke' && !window.confirm('撤销这份分享或草稿？原二维码将失效。')) return;
        [...list.querySelectorAll('button'), ...actions.querySelectorAll('button')]
          .forEach((node) => { node.disabled = true; });
        this.closeButton.disabled = true;
        try {
          await requestTreeShare({ action, ...identity, shareId });
          await this.manage();
        } catch (error) {
          this.status.textContent = error.message;
          [...list.querySelectorAll('button'), ...actions.querySelectorAll('button')]
            .forEach((node) => { node.disabled = false; });
        } finally {
          this.closeButton.disabled = false;
        }
      };
      for (const share of result.shares) {
        const row = element('section', '', 'tree-share-history-row');
        const rowActions = element('div', '', 'photo-modal-actions');
        const published = share.kind === 'published';
        row.append(element('strong', share.greeting), element('p',
          (published ? '已发布' : '上传草稿') + ' · ' + share.photoCount + ' 张 · ' +
          new Date(share.updatedAt).toLocaleString(), 'photo-modal-tip'));
        if (published) rowActions.append(button('查看二维码', () => this.showLink(share.shareId)));
        rowActions.append(button(published ? '撤销分享' : '删除草稿',
          () => update('revoke', share.shareId)));
        row.append(rowActions);
        list.append(row);
      }
      if (result.cleanupPending) {
        actions.append(button('重试清理', () => update('retry-cleanup')));
      }
      this.content.replaceChildren(list, actions);
      this.status.textContent = result.shares.length ? '' : '此浏览器没有可管理的分享。';
    } catch (error) {
      this.status.textContent = error.message;
    } finally {
      this.closeButton.disabled = false;
    }
  }
}
