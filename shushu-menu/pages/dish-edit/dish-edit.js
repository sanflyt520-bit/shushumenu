const store = require('../../utils/store');

const DEFAULT_DISH = {
  name: '',
  category: '',
  price: '',
  memberPrice: '',
  specialPrice: '',
  emoji: '🍽',
  image: '',
  desc: '',
  tags: [],
};

const EMOJIS = ['🍽', '🍔', '🍟', '🍕', '🍗', '🍖', '🍜', '🍚', '🥗', '🥪', '🌭', '🍱', '🍣', '🍤', '🥟', '🍘', '🍡', '🍦', '🍰', '🧁', '🍮', '🍩', '🍪', '🍫', '🍬', '🍭', '🍹', '🧋', '🥤', '🍺', '🍷', '🍊', '🍋', '🍇', '🍓'];

Page({
  data: {
    id: '',
    dish: Object.assign({}, DEFAULT_DISH),
    categories: [],
    categoryIndex: 0,
    tagInput: '',
    emojis: EMOJIS,
    showEmojiPicker: false,
  },

  onLoad(options) {
    if (!store.requireAdminUnlock()) return;
    const categories = store.getCategories();
    this.setData({ categories });

    // 新增时默认落在第一个分类，避免存成「未分类」而脱离菜单分类
    if (!options.id && categories.length) {
      this.setData({ 'dish.category': categories[0] });
    }

    if (options.id) {
      const raw = store.getDish(options.id);
      if (raw) {
        this.setData({
          id: raw.id,
          dish: {
            name: raw.name,
            category: raw.category,
            price: raw.price ? String(raw.price) : '',
            memberPrice: raw.memberPrice != null ? String(raw.memberPrice) : '',
            specialPrice: raw.specialPrice != null ? String(raw.specialPrice) : '',
            emoji: raw.emoji || '🍽',
            image: raw.image || '',
            desc: raw.desc || '',
            tags: raw.tags || [],
          },
        });
      }
    }

    this.setCategoryIndex();
  },

  setCategoryIndex() {
    const idx = this.data.categories.indexOf(this.data.dish.category);
    this.setData({ categoryIndex: idx >= 0 ? idx : 0 });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`dish.${field}`]: e.detail.value });
  },

  onCategoryChange(e) {
    const idx = Number(e.detail.value);
    this.setData({
      categoryIndex: idx,
      'dish.category': this.data.categories[idx] || '',
    });
  },

  toggleEmojiPicker() {
    this.setData({ showEmojiPicker: !this.data.showEmojiPicker });
  },

  pickEmoji(e) {
    const emoji = e.currentTarget.dataset.emoji;
    this.setData({ 'dish.emoji': emoji, showEmojiPicker: false });
  },

  /** 拍照或从相册选择菜品图片 */
  chooseImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      success: (res) => {
        const temp = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!temp) return;
        this.persistImage(temp);
      },
      fail: () => {
        // 用户取消，不提示
      },
    });
  },

  /** 把临时图片保存到本地用户目录，避免重启后临时路径失效 */
  persistImage(tempPath) {
    const fs = wx.getFileSystemManager();
    const extMatch = tempPath.match(/\.\w+$/);
    const ext = extMatch ? extMatch[0] : '.jpg';
    const dest = `${wx.env.USER_DATA_PATH}/dish_${Date.now()}${ext}`;
    fs.copyFile({
      srcPath: tempPath,
      destPath: dest,
      success: () => this.setData({ 'dish.image': dest }),
      fail: () => {
        // 保存失败则退用临时路径（至少本次会话内可显示）
        this.setData({ 'dish.image': tempPath });
      },
    });
  },

  removeImage() {
    this.setData({ 'dish.image': '' });
  },

  onTagInput(e) {
    this.setData({ tagInput: e.detail.value });
  },

  addTag() {
    const t = this.data.tagInput.trim();
    if (!t) return;
    const tags = this.data.dish.tags.slice();
    if (!tags.includes(t)) tags.push(t);
    this.setData({ 'dish.tags': tags, tagInput: '' });
  },

  removeTag(e) {
    const tag = e.currentTarget.dataset.tag;
    const tags = this.data.dish.tags.filter((x) => x !== tag);
    this.setData({ 'dish.tags': tags });
  },

  save() {
    const res = store.upsertDish({
      id: this.data.id,
      name: this.data.dish.name,
      category: this.data.dish.category,
      price: this.data.dish.price,
      memberPrice: this.data.dish.memberPrice,
      specialPrice: this.data.dish.specialPrice,
      emoji: this.data.dish.emoji,
      image: this.data.dish.image,
      desc: this.data.dish.desc,
      tags: this.data.dish.tags,
    });

    if (!res.ok) {
      wx.showToast({ title: res.msg, icon: 'none' });
      return;
    }

    wx.showToast({ title: '保存成功', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 800);
  },
});
