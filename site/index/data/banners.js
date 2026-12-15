/**
 * 首页轮播静态兜底数据（正常运行时由后端 GET /api/banners 提供；
 * 仅在接口不可用时回退本文件；管理员保存写入 server/runtime_data/banners.json，
 * 不再改写本文件）。
 * 字段契约：organizer(选填)/title(必填)/description(选填)/link(选填)
 */
window.SMSK = window.SMSK || {};

window.SMSK.DATA_BANNERS = [
  {
    "organizer": "清华大学水木书院学生科学技术协会",
    "title": "水木科创 · 智启未来",
    "description": "以技术连接水木学子，用代码书写书院科创的崭新篇章。（横幅标语占位）",
    "link": {
      "label": "了解科协",
      "href": "../about/index.html"
    }
  }
];
